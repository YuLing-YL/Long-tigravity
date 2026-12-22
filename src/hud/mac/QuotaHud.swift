import Cocoa
import WebKit

struct HudConfig {
  var htmlPath: String = ""
  var fetcherPath: String = ""
  var nodePath: String = "/usr/local/bin/node"
  var pidFilePath: String = ""
  var activityFilePath: String = ""
  var stateFilePath: String = ""
  var refreshSec: TimeInterval = 300
  var workingRefreshSec: TimeInterval = 30
  var bgRefreshSec: TimeInterval = 900
  var targetBundleId: String = "com.google.antigravity"

  static func parse(args: [String]) -> HudConfig {
    var cfg = HudConfig()
    let defaultDataDir = "\(NSHomeDirectory())/.gemini/antigravity/plugin_data/long-tigravity"
    cfg.activityFilePath = "\(defaultDataDir)/activity.json"
    cfg.stateFilePath = "\(defaultDataDir)/hud-state.json"

    var i = 1
    while i < args.count {
      let arg = args[i]
      let next: String? = (i + 1 < args.count) ? args[i + 1] : nil
      switch arg {
      case "--html":
        if let v = next { cfg.htmlPath = v; i += 1 }
      case "--fetcher":
        if let v = next { cfg.fetcherPath = v; i += 1 }
      case "--node":
        if let v = next { cfg.nodePath = v; i += 1 }
      case "--pid-file":
        if let v = next { cfg.pidFilePath = v; i += 1 }
      case "--activity-file":
        if let v = next { cfg.activityFilePath = v; i += 1 }
      case "--state-file":
        if let v = next { cfg.stateFilePath = v; i += 1 }
      case "--refresh-sec":
        if let v = next, let sec = TimeInterval(v), sec >= 30 { cfg.refreshSec = sec; i += 1 }
      case "--working-refresh-sec":
        if let v = next, let sec = TimeInterval(v), sec >= 10 { cfg.workingRefreshSec = sec; i += 1 }
      case "--bg-refresh-sec":
        if let v = next, let sec = TimeInterval(v), sec >= 60 { cfg.bgRefreshSec = sec; i += 1 }
      case "--target-bundle-id":
        if let v = next { cfg.targetBundleId = v; i += 1 }
      default:
        break
      }
      i += 1
    }
    return cfg
  }
}

final class FloatingPanel: NSPanel {
  override var canBecomeKey: Bool { false }
  override var canBecomeMain: Bool { false }
}

final class HudWebView: WKWebView {
  private var trackingArea: NSTrackingArea?

  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    if let existing = trackingArea {
      removeTrackingArea(existing)
    }
    let area = NSTrackingArea(
      rect: bounds,
      options: [.mouseEnteredAndExited, .mouseMoved, .activeAlways, .inVisibleRect],
      owner: self,
      userInfo: nil
    )
    addTrackingArea(area)
    trackingArea = area
  }
}

@MainActor
final class HudController: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSMenuDelegate {
  private let config: HudConfig
  private var panel: FloatingPanel!
  private var webView: HudWebView!
  private var statusItem: NSStatusItem?
  private var statusMenu: NSMenu?

  private var refreshTimer: Timer?
  private var activityTimer: Timer?
  private var doneRevertTimer: Timer?
  private var sigTermSource: DispatchSourceSignal?
  private var sigIntSource: DispatchSourceSignal?

  private var isPinned = false
  private var isDemoWorking = false
  private var isDemoOverdrive = false
  private var isDemoWeak = false
  private var isDemoDead = false
  private var isPaused = false
  private var notificationsEnabled = true
  private var hudScale: Double = 1.0
  private var lowThreshold: Int = 15
  private var displayMode: String = "pet"
  private var localePref: String = "auto"
  private var petSkin: String = "yellow"
  private var gaugeSlotsJson: String = "null"
  private var lastStateFileMtime: Date?

  private var alertedLowBuckets = Set<String>()
  private var alertedBurnBuckets = Set<String>()
  private var lastBucketPercents = [String: Double]()
  private var lastQuotaStatus: String = "init"
  private var lastQuotaSummary: String = "N/A"
  private var lastCompactStatusText: String = "LT"
  private var screenObserver: NSObjectProtocol?

  private var isFetching = false
  private var isPollingActivity = false
  private var pendingTaskEndRefresh = false
  private var lastFetchDate: Date?
  private let minCooldownSec: TimeInterval = 10
  private let taskEndDebounceSec: TimeInterval = 4.0

  private var petState: String = "idle"
  private var activeRunCount: Int = 0
  private var activeRunSource: String = "init"

  private var dragMonitor: Any?
  private var contextMenuMonitor: Any?
  private var hoverLocalMonitor: Any?
  private var hoverGlobalMonitor: Any?
  private var wasPointerInside = false
  private var lastPointerCheckTime: TimeInterval = 0
  private var lastSentPointerX: Int = -999
  private var lastSentPointerY: Int = -999
  private var pendingDrag = false
  private var isDragging = false
  private var dragInitialMouse: NSPoint = .zero
  private var dragInitialOrigin: NSPoint = .zero
  private var dragLastMouseX: CGFloat = 0
  private var lastDragVelocityTime: TimeInterval = 0

  init(config: HudConfig) {
    self.config = config
    super.init()
    loadLocalPrefsAndSyncStateFile(initialMigration: true)
  }

  private var effectiveLocale: String {
    if localePref == "zh" || localePref == "en" {
      return localePref
    }
    let env = ProcessInfo.processInfo.environment
    let envLocale = (env["LC_ALL"] ?? env["LC_MESSAGES"] ?? env["LANG"] ?? "").lowercased()
    if envLocale.hasPrefix("zh") { return "zh" }
    if envLocale.hasPrefix("en") { return "en" }
    let preferred = (Locale.preferredLanguages.first ?? "").lowercased()
    return preferred.hasPrefix("zh") ? "zh" : "en"
  }

  private func L(_ zh: String, _ en: String) -> String {
    return effectiveLocale == "en" ? en : zh
  }

  private func readHudStateDict() -> [String: Any] {
    guard !config.stateFilePath.isEmpty,
          let data = try? Data(contentsOf: URL(fileURLWithPath: config.stateFilePath)),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return [:]
    }
    return obj
  }

  private func mergeHudState(_ patch: [String: Any]) {
    guard !config.stateFilePath.isEmpty else { return }
    let url = URL(fileURLWithPath: config.stateFilePath)
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)

    var merged = readHudStateDict()
    for (k, v) in patch {
      merged[k] = v
    }
    merged["updatedAt"] = ISO8601DateFormatter().string(from: Date())
    if let data = try? JSONSerialization.data(withJSONObject: merged, options: [.prettyPrinted, .sortedKeys]) {
      try? data.write(to: url, options: .atomic)
      if let attrs = try? FileManager.default.attributesOfItem(atPath: config.stateFilePath),
         let mtime = attrs[.modificationDate] as? Date {
        lastStateFileMtime = mtime
      }
    }
  }

  private func loadLocalPrefsAndSyncStateFile(initialMigration: Bool) {
    let defaults = UserDefaults.standard
    let savedScale = defaults.object(forKey: "LongTigravityHudScale") != nil
      ? defaults.double(forKey: "LongTigravityHudScale")
      : 1.0
    if [0.8, 1.0, 1.25].contains(savedScale) {
      hudScale = savedScale
    }
    isPaused = defaults.bool(forKey: "LongTigravityHudPaused")
    if defaults.object(forKey: "LongTigravityHudAlerts") != nil {
      notificationsEnabled = defaults.bool(forKey: "LongTigravityHudAlerts")
    }

    let stateDict = readHudStateDict()
    var migrationPatch = [String: Any]()

    if let t = stateDict["lowThreshold"] as? Int, [10, 15, 20].contains(t) {
      lowThreshold = t
    } else if let tNum = stateDict["lowThreshold"] as? NSNumber, [10, 15, 20].contains(tNum.intValue) {
      lowThreshold = tNum.intValue
    } else if initialMigration {
      let legacy = defaults.object(forKey: "LongTigravityLowThreshold") != nil
        ? defaults.integer(forKey: "LongTigravityLowThreshold")
        : 15
      lowThreshold = [10, 15, 20].contains(legacy) ? legacy : 15
      migrationPatch["lowThreshold"] = lowThreshold
    }

    if let mode = stateDict["displayMode"] as? String, ["pet", "both", "tray"].contains(mode) {
      displayMode = mode
    } else if initialMigration {
      migrationPatch["displayMode"] = displayMode
    }

    if let loc = stateDict["locale"] as? String, ["auto", "zh", "en"].contains(loc) {
      localePref = loc
    } else if initialMigration {
      migrationPatch["locale"] = localePref
    }

    if let skin = stateDict["petSkin"] as? String, ["yellow", "gemini"].contains(skin) {
      petSkin = skin
    } else if initialMigration {
      migrationPatch["petSkin"] = petSkin
    }

    if let slots = stateDict["gaugeSlots"] as? [[String: Any]], slots.count == 4,
       let data = try? JSONSerialization.data(withJSONObject: slots),
       let jsonStr = String(data: data, encoding: .utf8) {
      gaugeSlotsJson = jsonStr
    } else {
      gaugeSlotsJson = "null"
    }

    if !migrationPatch.isEmpty {
      mergeHudState(migrationPatch)
    } else if !config.stateFilePath.isEmpty,
              let attrs = try? FileManager.default.attributesOfItem(atPath: config.stateFilePath),
              let mtime = attrs[.modificationDate] as? Date {
      lastStateFileMtime = mtime
    }
  }

  private func checkStateFileReload() {
    guard !config.stateFilePath.isEmpty,
          let attrs = try? FileManager.default.attributesOfItem(atPath: config.stateFilePath),
          let mtime = attrs[.modificationDate] as? Date else {
      return
    }
    if let prev = lastStateFileMtime, abs(mtime.timeIntervalSince(prev)) < 0.05 {
      return
    }
    lastStateFileMtime = mtime

    let prevThreshold = lowThreshold
    let prevMode = displayMode
    let prevLocale = effectiveLocale
    let prevSkin = petSkin
    let prevSlots = gaugeSlotsJson

    let stateDict = readHudStateDict()
    if let tNum = stateDict["lowThreshold"] as? NSNumber, [10, 15, 20].contains(tNum.intValue) {
      lowThreshold = tNum.intValue
    }
    if let mode = stateDict["displayMode"] as? String, ["pet", "both", "tray"].contains(mode) {
      displayMode = mode
    }
    if let loc = stateDict["locale"] as? String, ["auto", "zh", "en"].contains(loc) {
      localePref = loc
    }
    if let skin = stateDict["petSkin"] as? String, ["yellow", "gemini"].contains(skin) {
      petSkin = skin
    }
    if let slots = stateDict["gaugeSlots"] as? [[String: Any]], slots.count == 4,
       let data = try? JSONSerialization.data(withJSONObject: slots),
       let jsonStr = String(data: data, encoding: .utf8) {
      gaugeSlotsJson = jsonStr
    } else if stateDict["gaugeSlots"] is NSNull || stateDict["gaugeSlots"] == nil {
      gaugeSlotsJson = "null"
    }

    if prevThreshold != lowThreshold {
      UserDefaults.standard.set(lowThreshold, forKey: "LongTigravityLowThreshold")
      pushLowThreshold()
    }
    if prevLocale != effectiveLocale {
      pushLocale()
    }
    if prevSkin != petSkin {
      pushPetSkin()
    }
    if prevSlots != gaugeSlotsJson {
      pushCustomSlots()
    }
    if prevMode != displayMode {
      syncStatusItemVisibility()
      syncVisibility(with: NSWorkspace.shared.frontmostApplication)
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.accessory)
    writePidFile()
    setupSignalHandlers()
    setupPanel()
    setupDragMonitor()
    setupContextMenuMonitor()
    setupHoverMonitors()
    setupWorkspaceObserver()
    setupScreenObserver()
    syncStatusItemVisibility()
    loadHtml()

    syncVisibility(with: NSWorkspace.shared.frontmostApplication)
    triggerFetch(force: false)
    pollActivity()

    refreshTimer = Timer.scheduledTimer(withTimeInterval: 5.0, repeats: true) { [weak self] _ in
      Task { @MainActor [weak self] in
        self?.checkStateFileReload()
        self?.checkScheduledRefresh()
      }
    }

    activityTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
      Task { @MainActor [weak self] in
        guard let self else { return }
        if self.panel.isVisible || self.displayMode == "tray" {
          self.pollActivity()
        }
      }
    }
  }

  func applicationWillTerminate(_ notification: Notification) {
    if let monitor = dragMonitor { NSEvent.removeMonitor(monitor); dragMonitor = nil }
    if let monitor = contextMenuMonitor { NSEvent.removeMonitor(monitor); contextMenuMonitor = nil }
    if let monitor = hoverLocalMonitor { NSEvent.removeMonitor(monitor); hoverLocalMonitor = nil }
    if let monitor = hoverGlobalMonitor { NSEvent.removeMonitor(monitor); hoverGlobalMonitor = nil }
    if let observer = screenObserver { NotificationCenter.default.removeObserver(observer); screenObserver = nil }
    if let item = statusItem {
      NSStatusBar.system.removeStatusItem(item)
      statusItem = nil
    }
    refreshTimer?.invalidate()
    activityTimer?.invalidate()
    doneRevertTimer?.invalidate()
    removePidFile()
  }

  private func setupSignalHandlers() {
    signal(SIGTERM, SIG_IGN)
    signal(SIGINT, SIG_IGN)

    let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
    term.setEventHandler { NSApp.terminate(nil) }
    term.resume()
    sigTermSource = term

    let intr = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
    intr.setEventHandler { NSApp.terminate(nil) }
    intr.resume()
    sigIntSource = intr
  }

  private func writePidFile() {
    guard !config.pidFilePath.isEmpty else { return }
    let url = URL(fileURLWithPath: config.pidFilePath)
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? "\(ProcessInfo.processInfo.processIdentifier)\n".write(to: url, atomically: true, encoding: .utf8)
  }

  private func removePidFile() {
    guard !config.pidFilePath.isEmpty else { return }
    let selfPid = String(ProcessInfo.processInfo.processIdentifier)
    if let content = try? String(contentsOfFile: config.pidFilePath, encoding: .utf8)
      .trimmingCharacters(in: .whitespacesAndNewlines),
       !content.isEmpty, content != selfPid {
      return
    }
    try? FileManager.default.removeItem(atPath: config.pidFilePath)
  }

  private func writeDesiredOpen(_ desiredOpen: Bool) {
    mergeHudState(["desiredOpen": desiredOpen])
  }

  private func syncStatusItemVisibility() {
    let wantStatusItem = (displayMode == "both" || displayMode == "tray")
    if wantStatusItem {
      if statusItem == nil {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.font = NSFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .medium)
        item.button?.title = lastCompactStatusText
        let menu = NSMenu(title: "Long-tigravity")
        menu.autoenablesItems = false
        menu.delegate = self
        item.menu = menu
        statusMenu = menu
        statusItem = item
      }
      statusItem?.button?.title = lastCompactStatusText
    } else if let existing = statusItem {
      NSStatusBar.system.removeStatusItem(existing)
      statusItem = nil
      statusMenu = nil
    }
  }

  func menuWillOpen(_ menu: NSMenu) {
    if menu === statusMenu {
      populateMenu(menu)
    }
  }

  private func setupPanel() {
    let initialWidth: CGFloat = round(144.0 * CGFloat(hudScale))
    let initialHeight: CGFloat = round(172.0 * CGFloat(hudScale))
    let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)

    let defaults = UserDefaults.standard
    let rawOriginX: CGFloat
    let rawOriginY: CGFloat
    if defaults.object(forKey: "LongTigravityOriginX") != nil,
       defaults.object(forKey: "LongTigravityOriginY") != nil {
      rawOriginX = CGFloat(defaults.double(forKey: "LongTigravityOriginX"))
      rawOriginY = CGFloat(defaults.double(forKey: "LongTigravityOriginY"))
    } else if defaults.object(forKey: "QuotaHudOriginX") != nil,
              defaults.object(forKey: "QuotaHudOriginY") != nil {
      rawOriginX = CGFloat(defaults.double(forKey: "QuotaHudOriginX"))
      rawOriginY = CGFloat(defaults.double(forKey: "QuotaHudOriginY"))
    } else {
      rawOriginX = screenFrame.maxX - initialWidth - 20
      rawOriginY = screenFrame.maxY - initialHeight - 56
    }

    let clampedOrigin = clampOriginToVisibleScreens(
      NSPoint(x: rawOriginX, y: rawOriginY),
      size: NSSize(width: initialWidth, height: initialHeight)
    )
    let rect = NSRect(x: clampedOrigin.x, y: clampedOrigin.y, width: initialWidth, height: initialHeight)
    panel = FloatingPanel(
      contentRect: rect,
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered,
      defer: false
    )
    panel.level = .floating
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.acceptsMouseMovedEvents = true
    panel.ignoresMouseEvents = false
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
    panel.hidesOnDeactivate = false

    let wkConfig = WKWebViewConfiguration()
    wkConfig.userContentController.add(self, name: "hud")
    webView = HudWebView(frame: NSRect(origin: .zero, size: rect.size), configuration: wkConfig)
    webView.autoresizingMask = [.width, .height]
    webView.navigationDelegate = self
    webView.setValue(false, forKey: "drawsBackground")

    panel.contentView = webView
  }

  private func loadHtml() {
    let htmlURL = URL(fileURLWithPath: config.htmlPath)
    if FileManager.default.fileExists(atPath: config.htmlPath),
       let html = try? String(contentsOf: htmlURL, encoding: .utf8) {
      webView.loadHTMLString(html, baseURL: htmlURL.deletingLastPathComponent())
    } else {
      webView.loadHTMLString(
        "<html><body style='font-family:system-ui;padding:12px;background:rgba(24,24,28,.9);color:#fff;border-radius:12px'>\(L("未找到 hud.html，请先运行 npm run build", "hud.html not found. Please run npm run build."))</body></html>",
        baseURL: nil
      )
    }
  }

  private func setupDragMonitor() {
    dragMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp]) { [weak self] event in
      guard let self, event.window === self.panel else { return event }
      let frame = self.panel.frame

      switch event.type {
      case .leftMouseDown:
        if event.modifierFlags.contains(.control) {
          self.pendingDrag = false
          self.isDragging = false
          self.showContextMenu(with: event)
          return nil
        }
        self.pendingDrag = true
        self.isDragging = false
        self.dragInitialMouse = NSEvent.mouseLocation
        self.dragInitialOrigin = frame.origin
        self.dragLastMouseX = self.dragInitialMouse.x
        return event

      case .leftMouseDragged:
        guard self.pendingDrag else { return event }
        let current = NSEvent.mouseLocation
        let dx = current.x - self.dragInitialMouse.x
        let dy = current.y - self.dragInitialMouse.y
        if !self.isDragging && hypot(dx, dy) > 2.0 {
          self.isDragging = true
          self.dragLastMouseX = current.x
          self.lastDragVelocityTime = ProcessInfo.processInfo.systemUptime
          self.pushDragState(dragging: true)
        }
        if self.isDragging {
          self.panel.setFrameOrigin(NSPoint(x: self.dragInitialOrigin.x + dx, y: self.dragInitialOrigin.y + dy))
          let vx = current.x - self.dragLastMouseX
          self.dragLastMouseX = current.x
          let now = ProcessInfo.processInfo.systemUptime
          if abs(vx) > 0.2 && (now - self.lastDragVelocityTime) >= 0.025 {
            self.lastDragVelocityTime = now
            self.pushDragVelocity(vx)
          }
          return nil
        }
        return event

      case .leftMouseUp:
        let wasDragging = self.isDragging
        self.pendingDrag = false
        self.isDragging = false
        if wasDragging {
          let origin = self.panel.frame.origin
          UserDefaults.standard.set(Double(origin.x), forKey: "LongTigravityOriginX")
          UserDefaults.standard.set(Double(origin.y), forKey: "LongTigravityOriginY")
          self.pushDragState(dragging: false)
          return nil
        }
        return event

      default:
        return event
      }
    }
  }

  private func setupContextMenuMonitor() {
    contextMenuMonitor = NSEvent.addLocalMonitorForEvents(matching: [.rightMouseDown]) { [weak self] event in
      guard let self, event.window === self.panel else { return event }
      self.pendingDrag = false
      self.isDragging = false
      self.showContextMenu(with: event)
      return nil
    }
  }

  private func populateMenu(_ menu: NSMenu) {
    menu.removeAllItems()
    menu.autoenablesItems = false

    let refreshItem = NSMenuItem(
      title: isFetching ? L("正在刷新额度…", "Refreshing quota…") : L("手动刷新额度", "Refresh Quota"),
      action: #selector(menuRefresh),
      keyEquivalent: ""
    )
    refreshItem.target = self
    refreshItem.isEnabled = !isFetching
    menu.addItem(refreshItem)

    // Consolidated Settings submenu
    let settingsMenu = NSMenu(title: L("设置", "Settings"))
    settingsMenu.autoenablesItems = false

    let skinMenu = NSMenu(title: L("形象", "Appearance"))
    for (title, skin) in [
      (L("黄色奶龙（默认）", "Yellow Nailong (Default)"), "yellow"),
      (L("Gemini 彩色奶龙", "Gemini Rainbow Nailong"), "gemini"),
    ] {
      let item = NSMenuItem(title: title, action: #selector(menuSelectPetSkin(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = skin
      item.state = petSkin == skin ? .on : .off
      skinMenu.addItem(item)
    }
    let skinParent = NSMenuItem(title: L("形象", "Appearance"), action: nil, keyEquivalent: "")
    skinParent.submenu = skinMenu
    settingsMenu.addItem(skinParent)

    let modeMenu = NSMenu(title: L("显示模式", "Display Mode"))
    for (title, mode) in [
      (L("桌宠悬浮", "Floating Pet"), "pet"),
      (L("桌宠 + 菜单栏", "Pet + Menu Bar"), "both"),
      (L("仅菜单栏精简", "Menu Bar Only"), "tray"),
    ] {
      let item = NSMenuItem(title: title, action: #selector(menuSelectDisplayMode(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = mode
      item.state = displayMode == mode ? .on : .off
      modeMenu.addItem(item)
    }
    let modeParent = NSMenuItem(title: L("显示模式", "Display Mode"), action: nil, keyEquivalent: "")
    modeParent.submenu = modeMenu
    settingsMenu.addItem(modeParent)

    let sizeMenu = NSMenu(title: L("悬浮窗大小", "HUD Size"))
    for (title, tag, scaleVal) in [
      (L("小 (80%)", "Small (80%)"), 80, 0.8),
      (L("中 (100%)", "Medium (100%)"), 100, 1.0),
      (L("大 (125%)", "Large (125%)"), 125, 1.25),
    ] {
      let item = NSMenuItem(title: title, action: #selector(menuSelectScale(_:)), keyEquivalent: "")
      item.target = self
      item.tag = tag
      item.state = abs(hudScale - scaleVal) < 0.05 ? .on : .off
      sizeMenu.addItem(item)
    }
    let sizeParent = NSMenuItem(title: L("悬浮窗大小", "HUD Size"), action: nil, keyEquivalent: "")
    sizeParent.submenu = sizeMenu
    settingsMenu.addItem(sizeParent)

    let pinItem = NSMenuItem(title: L("始终置顶", "Always on Top"), action: #selector(menuTogglePin), keyEquivalent: "")
    pinItem.target = self
    pinItem.state = isPinned ? .on : .off
    settingsMenu.addItem(pinItem)

    let pauseItem = NSMenuItem(title: L("暂停动画（省电）", "Pause Animations (Low Power)"), action: #selector(menuTogglePaused), keyEquivalent: "")
    pauseItem.target = self
    pauseItem.state = isPaused ? .on : .off
    settingsMenu.addItem(pauseItem)

    settingsMenu.addItem(NSMenuItem.separator())

    let alertsItem = NSMenuItem(
      title: L("低额度与消耗预警 (≤\(lowThreshold)%)", "Low & Burn-Rate Alerts (≤\(lowThreshold)%)"),
      action: #selector(menuToggleAlerts),
      keyEquivalent: ""
    )
    alertsItem.target = self
    alertsItem.state = notificationsEnabled ? .on : .off
    settingsMenu.addItem(alertsItem)

    let thresholdMenu = NSMenu(title: L("预警阈值", "Alert Threshold"))
    for val in [10, 15, 20] {
      let item = NSMenuItem(title: "\(val)%", action: #selector(menuSelectLowThreshold(_:)), keyEquivalent: "")
      item.target = self
      item.tag = val
      item.state = lowThreshold == val ? .on : .off
      thresholdMenu.addItem(item)
    }
    let thresholdParent = NSMenuItem(title: L("预警阈值 (≤\(lowThreshold)%)", "Alert Threshold (≤\(lowThreshold)%)"), action: nil, keyEquivalent: "")
    thresholdParent.submenu = thresholdMenu
    settingsMenu.addItem(thresholdParent)

    let langMenu = NSMenu(title: L("语言 / Language", "Language / 语言"))
    for (title, val) in [(L("跟随系统 (Auto)", "Auto"), "auto"), ("中文", "zh"), ("English", "en")] {
      let item = NSMenuItem(title: title, action: #selector(menuSelectLocale(_:)), keyEquivalent: "")
      item.target = self
      item.representedObject = val
      item.state = localePref == val ? .on : .off
      langMenu.addItem(item)
    }
    let langParent = NSMenuItem(title: L("语言 / Language", "Language"), action: nil, keyEquivalent: "")
    langParent.submenu = langMenu
    settingsMenu.addItem(langParent)

    settingsMenu.addItem(NSMenuItem.separator())

    let previewMenu = NSMenu(title: L("试看动画", "Preview Animations"))
    let demoWorkItem = NSMenuItem(title: L("试看工作动画", "Preview Working Animation"), action: #selector(menuToggleDemoWork), keyEquivalent: "")
    demoWorkItem.target = self
    demoWorkItem.state = isDemoWorking ? .on : .off
    previewMenu.addItem(demoWorkItem)

    let demoOverdriveItem = NSMenuItem(title: L("试看努力打工 (≥2任务)", "Preview Overdrive (≥2 Tasks)"), action: #selector(menuToggleDemoOverdrive), keyEquivalent: "")
    demoOverdriveItem.target = self
    demoOverdriveItem.state = isDemoOverdrive ? .on : .off
    previewMenu.addItem(demoOverdriveItem)

    let demoWeakItem = NSMenuItem(title: L("试看虚弱状态", "Preview Weak State"), action: #selector(menuToggleDemoWeak), keyEquivalent: "")
    demoWeakItem.target = self
    demoWeakItem.state = isDemoWeak ? .on : .off
    previewMenu.addItem(demoWeakItem)

    let demoDeadItem = NSMenuItem(title: L("试看死亡状态", "Preview Exhausted State"), action: #selector(menuToggleDemoDead), keyEquivalent: "")
    demoDeadItem.target = self
    demoDeadItem.state = isDemoDead ? .on : .off
    previewMenu.addItem(demoDeadItem)

    let previewParent = NSMenuItem(title: L("试看动画", "Preview Animations"), action: nil, keyEquivalent: "")
    previewParent.submenu = previewMenu
    settingsMenu.addItem(previewParent)

    let settingsParent = NSMenuItem(title: L("设置", "Settings"), action: nil, keyEquivalent: "")
    settingsParent.submenu = settingsMenu
    menu.addItem(settingsParent)

    menu.addItem(NSMenuItem.separator())

    let diagItem = NSMenuItem(title: L("复制诊断信息", "Copy Diagnostics"), action: #selector(menuCopyDiagnostics), keyEquivalent: "")
    diagItem.target = self
    menu.addItem(diagItem)

    let restartItem = NSMenuItem(title: L("重启悬浮窗", "Restart HUD"), action: #selector(menuRestart), keyEquivalent: "")
    restartItem.target = self
    menu.addItem(restartItem)

    let closeItem = NSMenuItem(title: L("关闭悬浮窗", "Quit HUD"), action: #selector(menuClose), keyEquivalent: "")
    closeItem.target = self
    menu.addItem(closeItem)
  }

  private func showContextMenu(with event: NSEvent) {
    let menu = NSMenu(title: "Long-tigravity")
    populateMenu(menu)
    NSMenu.popUpContextMenu(menu, with: event, for: webView)
  }

  @objc private func menuRefresh() {
    triggerFetch(force: true)
  }

  @objc private func menuSelectDisplayMode(_ sender: NSMenuItem) {
    guard let mode = sender.representedObject as? String, ["pet", "both", "tray"].contains(mode) else { return }
    displayMode = mode
    mergeHudState(["displayMode": mode])
    syncStatusItemVisibility()
    syncVisibility(with: NSWorkspace.shared.frontmostApplication)
  }

  @objc private func menuSelectScale(_ sender: NSMenuItem) {
    let nextScale: Double
    switch sender.tag {
    case 80: nextScale = 0.8
    case 125: nextScale = 1.25
    default: nextScale = 1.0
    }
    hudScale = nextScale
    UserDefaults.standard.set(nextScale, forKey: "LongTigravityHudScale")
    pushHudScale()
  }

  @objc private func menuTogglePin() {
    isPinned.toggle()
    pushHudState(loading: isFetching, cooldownSec: 0)
    syncVisibility(with: NSWorkspace.shared.frontmostApplication)
  }

  @objc private func menuTogglePaused() {
    isPaused.toggle()
    UserDefaults.standard.set(isPaused, forKey: "LongTigravityHudPaused")
    pushHudPaused()
  }

  @objc private func menuToggleAlerts() {
    notificationsEnabled.toggle()
    UserDefaults.standard.set(notificationsEnabled, forKey: "LongTigravityHudAlerts")
  }

  @objc private func menuSelectLowThreshold(_ sender: NSMenuItem) {
    let val = sender.tag
    guard [10, 15, 20].contains(val) else { return }
    lowThreshold = val
    UserDefaults.standard.set(val, forKey: "LongTigravityLowThreshold")
    mergeHudState(["lowThreshold": val])
    pushLowThreshold()
  }

  @objc private func menuSelectLocale(_ sender: NSMenuItem) {
    guard let val = sender.representedObject as? String, ["auto", "zh", "en"].contains(val) else { return }
    localePref = val
    mergeHudState(["locale": val])
    pushLocale()
  }

  @objc private func menuSelectPetSkin(_ sender: NSMenuItem) {
    guard let skin = sender.representedObject as? String, ["yellow", "gemini"].contains(skin) else { return }
    petSkin = skin
    mergeHudState(["petSkin": skin])
    pushPetSkin()
  }

  @objc private func menuCopyDiagnostics() {
    let iso = lastFetchDate.map { ISO8601DateFormatter().string(from: $0) } ?? "none"
    let report = [
      "Long-tigravity Diagnostics (macOS)",
      "PID: \(ProcessInfo.processInfo.processIdentifier)",
      "DisplayMode: \(displayMode), PetSkin: \(petSkin), Locale: \(localePref) (effective=\(effectiveLocale))",
      "Scale: \(String(format: "%.2f", hudScale))",
      "LowThreshold: \(lowThreshold)%",
      "Notifications: \(notificationsEnabled)",
      "Pinned: \(isPinned), Paused: \(isPaused)",
      "PetState: \(petState), ActiveRuns: \(activeRunCount) (source=\(activeRunSource))",
      "Fetcher: \(config.fetcherPath)",
      "ActivityFile: \(config.activityFilePath)",
      "StateFile: \(config.stateFilePath)",
      "LastFetch: \(iso) (status=\(lastQuotaStatus))",
      "Quotas: \(lastQuotaSummary)",
    ].joined(separator: "\n")

    let pb = NSPasteboard.general
    pb.clearContents()
    pb.setString(report, forType: .string)
    HudController.postSystemNotification(
      title: L("Long-tigravity 诊断信息", "Long-tigravity Diagnostics"),
      message: L("已复制脱敏诊断信息到剪贴板。", "Copied redacted diagnostics to clipboard.")
    )
  }

  @objc private func menuToggleDemoWork() {
    isDemoWorking.toggle()
    pushDemoWorkingState()
  }

  @objc private func menuToggleDemoOverdrive() {
    isDemoOverdrive.toggle()
    pushDemoOverdriveState()
  }

  @objc private func menuToggleDemoWeak() {
    isDemoWeak.toggle()
    pushDemoWeakState()
  }

  @objc private func menuToggleDemoDead() {
    isDemoDead.toggle()
    pushDemoDeadState()
  }

  @objc private func menuRestart() {
    writeDesiredOpen(true)
    removePidFile()
    let execPath = Bundle.main.executablePath ?? CommandLine.arguments.first ?? ""
    if !execPath.isEmpty {
      let proc = Process()
      proc.executableURL = URL(fileURLWithPath: execPath)
      proc.arguments = Array(CommandLine.arguments.dropFirst())
      proc.environment = ProcessInfo.processInfo.environment
      try? proc.run()
    }
    NSApp.terminate(nil)
  }

  @objc private func menuClose() {
    writeDesiredOpen(false)
    NSApp.terminate(nil)
  }

  private func setupHoverMonitors() {
    hoverLocalMonitor = NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .mouseExited]) { [weak self] event in
      self?.handlePointerMoved()
      return event
    }
    hoverGlobalMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved]) { [weak self] _ in
      Task { @MainActor [weak self] in
        self?.handlePointerMoved()
      }
    }
  }

  private func handlePointerMoved() {
    guard panel.isVisible else {
      if wasPointerInside {
        wasPointerInside = false
        lastSentPointerX = -1
        lastSentPointerY = -1
        webView.evaluateJavaScript("window.__setHostPointer && window.__setHostPointer(-1, -1);", completionHandler: nil)
      }
      return
    }

    let now = ProcessInfo.processInfo.systemUptime
    if now - lastPointerCheckTime < 0.03 { return }
    lastPointerCheckTime = now

    let mouse = NSEvent.mouseLocation
    let frame = panel.frame
    if frame.contains(mouse) {
      let ix = Int(round(mouse.x - frame.minX))
      let iy = Int(round(frame.maxY - mouse.y))
      if !wasPointerInside || ix != lastSentPointerX || iy != lastSentPointerY {
        wasPointerInside = true
        lastSentPointerX = ix
        lastSentPointerY = iy
        webView.evaluateJavaScript("window.__setHostPointer && window.__setHostPointer(\(ix), \(iy));", completionHandler: nil)
      }
    } else if wasPointerInside {
      wasPointerInside = false
      lastSentPointerX = -1
      lastSentPointerY = -1
      webView.evaluateJavaScript("window.__setHostPointer && window.__setHostPointer(-1, -1);", completionHandler: nil)
    }
  }

  private func setupScreenObserver() {
    screenObserver = NotificationCenter.default.addObserver(
      forName: NSApplication.didChangeScreenParametersNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      Task { @MainActor [weak self] in
        guard let self else { return }
        let frame = self.panel.frame
        let clamped = self.clampOriginToVisibleScreens(frame.origin, size: frame.size)
        if clamped != frame.origin {
          self.panel.setFrameOrigin(clamped)
        }
      }
    }
  }

  private func clampOriginToVisibleScreens(_ origin: NSPoint, size: NSSize) -> NSPoint {
    let screens = NSScreen.screens
    guard !screens.isEmpty else { return origin }

    let candidateRect = NSRect(origin: origin, size: size)
    var targetScreen = screens.first { $0.visibleFrame.insetBy(dx: -16, dy: -16).intersects(candidateRect) }
    if targetScreen == nil {
      targetScreen = screens.min { a, b in
        let ac = NSPoint(x: a.visibleFrame.midX, y: a.visibleFrame.midY)
        let bc = NSPoint(x: b.visibleFrame.midX, y: b.visibleFrame.midY)
        return hypot(origin.x - ac.x, origin.y - ac.y) < hypot(origin.x - bc.x, origin.y - bc.y)
      }
    }
    let vf = targetScreen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    return NSPoint(
      x: min(max(origin.x, vf.minX - size.width + 32), vf.maxX - 32),
      y: min(max(origin.y, vf.minY - size.height + 32), vf.maxY - 32)
    )
  }

  private func setupWorkspaceObserver() {
    NSWorkspace.shared.notificationCenter.addObserver(
      forName: NSWorkspace.didActivateApplicationNotification,
      object: nil,
      queue: .main
    ) { [weak self] note in
      let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
      Task { @MainActor [weak self] in
        self?.handleAppActivated(app)
      }
    }
  }

  private func checkScheduledRefresh() {
    guard !isFetching else { return }
    let targetInterval: TimeInterval
    if displayMode == "tray" {
      if isPaused { return }
      targetInterval = (activeRunCount > 0) ? config.workingRefreshSec : config.refreshSec
    } else if panel.isVisible {
      targetInterval = (activeRunCount > 0) ? config.workingRefreshSec : config.refreshSec
    } else {
      if isPaused { return }
      targetInterval = config.bgRefreshSec
    }

    if let last = lastFetchDate {
      if Date().timeIntervalSince(last) >= targetInterval {
        triggerFetch(force: false)
      }
    } else {
      triggerFetch(force: false)
    }
  }

  private func handleAppActivated(_ app: NSRunningApplication?) {
    syncVisibility(with: app)
    if panel.isVisible {
      pollActivity()
      let targetInterval = (activeRunCount > 0) ? config.workingRefreshSec : config.refreshSec
      if let last = lastFetchDate, Date().timeIntervalSince(last) >= targetInterval {
        triggerFetch(force: false)
      }
    }
  }

  private func syncVisibility(with frontmostApp: NSRunningApplication?) {
    if displayMode == "tray" {
      panel.orderOut(nil)
      return
    }
    if isPinned {
      panel.orderFrontRegardless()
      return
    }
    let frontId = frontmostApp?.bundleIdentifier ?? ""
    let isSelf = frontmostApp?.processIdentifier == ProcessInfo.processInfo.processIdentifier
    if frontId == config.targetBundleId || isSelf {
      panel.orderFrontRegardless()
    } else {
      panel.orderOut(nil)
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    pushPetSkin()
    pushLocale()
    pushCustomSlots()
    pushHudScale()
    pushHudPaused()
    pushLowThreshold()
    pushHudState(loading: isFetching, cooldownSec: 0)
    pushDemoWorkingState()
    pushDemoOverdriveState()
    pushDemoWeakState()
    pushDemoDeadState()
    pushPetState()
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let dict = message.body as? [String: Any],
          let action = dict["action"] as? String else {
      return
    }

    switch action {
    case "resize":
      if let heightNum = dict["height"] as? NSNumber {
        let targetWidth = (dict["width"] as? NSNumber).map { CGFloat($0.doubleValue) } ?? panel.frame.width
        let targetHeight = max(116, min(320, CGFloat(heightNum.doubleValue)))
        var frame = panel.frame
        let topY = frame.maxY
        frame.size.width = max(104, min(260, targetWidth))
        frame.size.height = targetHeight
        frame.origin.y = topY - targetHeight
        frame.origin = clampOriginToVisibleScreens(frame.origin, size: frame.size)
        panel.setFrame(frame, display: true)
      }
    case "refresh":
      triggerFetch(force: true)
    case "togglePin":
      menuTogglePin()
    case "close":
      menuClose()
    default:
      break
    }
  }

  private func pushPetSkin() {
    let js = "window.__setPetSkin && window.__setPetSkin('\(petSkin)');"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushLocale() {
    let js = "window.__setLocale && window.__setLocale('\(effectiveLocale)');"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushCustomSlots() {
    let js = "window.__setCustomSlots && window.__setCustomSlots(\(gaugeSlotsJson));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushHudScale() {
    let js = "window.__setHudScale && window.__setHudScale(\(String(format: "%.2f", hudScale)));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushHudPaused() {
    let js = "window.__setHudPaused && window.__setHudPaused(\(isPaused ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushLowThreshold() {
    let js = "window.__setLowThreshold && window.__setLowThreshold(\(lowThreshold));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushHudState(loading: Bool, cooldownSec: Int) {
    let js = "window.__setHudState && window.__setHudState({pinned:\(isPinned ? "true" : "false"),loading:\(loading ? "true" : "false"),cooldownSec:\(cooldownSec)});"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushPetState() {
    let js = "window.__setPetState && window.__setPetState('\(petState)', \(activeRunCount));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDemoWorkingState() {
    let js = "window.__setDemoWorking && window.__setDemoWorking(\(isDemoWorking ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDemoOverdriveState() {
    let js = "window.__setDemoOverdrive && window.__setDemoOverdrive(\(isDemoOverdrive ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDemoWeakState() {
    let js = "window.__setDemoWeak && window.__setDemoWeak(\(isDemoWeak ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDemoDeadState() {
    let js = "window.__setDemoDead && window.__setDemoDead(\(isDemoDead ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDragState(dragging: Bool) {
    let js = "window.__setPetDragging && window.__setPetDragging(\(dragging ? "true" : "false"));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushDragVelocity(_ vx: CGFloat) {
    let formatted = String(format: "%.2f", vx)
    let js = "window.__setPetDragVelocity && window.__setPetDragVelocity(\(formatted));"
    webView.evaluateJavaScript(js, completionHandler: nil)
  }

  private func pushQuotaJson(_ jsonText: String) {
    let b64 = Data(jsonText.utf8).base64EncodedString()
    let js = "window.__applyBase64Quota && window.__applyBase64Quota('\(b64)');"
    webView.evaluateJavaScript(js, completionHandler: nil)
    checkQuotaNotificationsAndStatusText(jsonText)
  }

  private func checkQuotaNotificationsAndStatusText(_ jsonText: String) {
    guard let data = jsonText.data(using: .utf8),
          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return
    }
    let status = (root["status"] as? String) ?? "error"
    lastQuotaStatus = status
    guard status == "ok",
          let quotas = root["quotas"] as? [[String: Any]] else {
      return
    }

    let historyObj = root["history"] as? [String: Any]
    let trendBuckets = historyObj?["buckets"] as? [String: Any]

    var summaryParts = [String]()
    let threshold = Double(lowThreshold)
    var g5hPct: Double?
    var c5hPct: Double?
    var hasLowAlert = false

    for bucket in quotas {
      guard let id = bucket["id"] as? String,
            let pct = bucket["remainingPercent"] as? Double else {
        continue
      }
      let pctText = pct.rounded() == pct ? "\(Int(pct))%" : String(format: "%.1f%%", pct)
      summaryParts.append("\(id)=\(pctText)")

      if pct <= threshold { hasLowAlert = true }
      if id == "gemini-5h" { g5hPct = pct }
      else if id == "3p-5h" { c5hPct = pct }

      let resetAt = (bucket["resetAt"] as? String) ?? ""
      let alertKey = "\(id)|\(resetAt)"
      let group = (bucket["group"] as? String) ?? id
      let win = (bucket["window"] as? String) ?? ""
      let label = win.isEmpty ? group : "\(group) \(win)"

      if notificationsEnabled {
        if let prevPct = lastBucketPercents[id],
           id == "gemini-5h" || id == "gemini-weekly",
           (prevPct <= threshold && pct >= 90.0) || (pct - prevPct >= 50.0 && pct >= 80.0) {
          alertedBurnBuckets = alertedBurnBuckets.filter { !$0.hasPrefix("\(id)|") }
          HudController.postSystemNotification(
            title: L("Long-tigravity 额度已恢复", "Long-tigravity Quota Restored"),
            message: L("\(label) 额度已重置恢复至 \(pctText)，小宠满血复活！", "\(label) reset to \(pctText). Ready to go!")
          )
        }

        if pct <= threshold {
          if !alertedLowBuckets.contains(alertKey) {
            alertedLowBuckets.insert(alertKey)
            HudController.postSystemNotification(
              title: L("Long-tigravity 额度预警", "Long-tigravity Low Quota"),
              message: L("\(label) 仅剩 \(pctText)，请留意额度消耗。", "\(label) is down to \(pctText).")
            )
          }
        } else {
          if pct > threshold + 5.0 {
            alertedLowBuckets = alertedLowBuckets.filter { !$0.hasPrefix("\(id)|") }
          }
          // Predictive burn-rate alert (ETA <= 30m before reset)
          if let trend = trendBuckets?[id] as? [String: Any],
             let willExhaust = trend["willExhaustBeforeReset"] as? Bool {
            if willExhaust,
               let etaMin = (trend["etaMinutes"] as? NSNumber)?.doubleValue,
               etaMin > 0, etaMin <= 30.0 {
              if !alertedBurnBuckets.contains(alertKey) {
                alertedBurnBuckets.insert(alertKey)
                let roundedEta = max(1, Int(etaMin.rounded()))
                HudController.postSystemNotification(
                  title: L("Long-tigravity 消耗过快预警", "Long-tigravity Fast Burn Alert"),
                  message: L(
                    "\(label) 按当前速度约 \(roundedEta) 分钟后耗尽（当前 \(pctText)），建议控制用量或切换模型。",
                    "\(label) may exhaust in ~\(roundedEta)m at current rate (\(pctText) left)."
                  )
                )
              }
            } else if !willExhaust || ((trend["etaMinutes"] as? NSNumber)?.doubleValue ?? 999) > 45.0 {
              alertedBurnBuckets = alertedBurnBuckets.filter { !$0.hasPrefix("\(id)|") }
            }
          }
        }
      }

      lastBucketPercents[id] = pct
    }

    if !summaryParts.isEmpty {
      lastQuotaSummary = summaryParts.joined(separator: ", ")
    }

    var compactParts = [String]()
    if let g = g5hPct { compactParts.append("G\(Int(g.rounded()))%") }
    if let c = c5hPct { compactParts.append("C\(Int(c.rounded()))%") }
    if compactParts.isEmpty, let first = quotas.first, let p = first["remainingPercent"] as? Double {
      compactParts.append("\(Int(p.rounded()))%")
    }
    let prefix = hasLowAlert ? "⚠ " : ""
    lastCompactStatusText = compactParts.isEmpty ? "LT" : "\(prefix)\(compactParts.joined(separator: " "))"
    statusItem?.button?.title = lastCompactStatusText
  }

  nonisolated private static func postSystemNotification(title: String, message: String) {
    func escapeAppleScript(_ s: String) -> String {
      return s
        .replacingOccurrences(of: "\\", with: "\\\\")
        .replacingOccurrences(of: "\"", with: "\\\"")
    }
    let script = "display notification \"\(escapeAppleScript(message))\" with title \"\(escapeAppleScript(title))\""
    DispatchQueue.global(qos: .utility).async {
      let proc = Process()
      proc.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
      proc.arguments = ["-e", script]
      proc.standardOutput = Pipe()
      proc.standardError = Pipe()
      try? proc.run()
    }
  }

  private func updatePetState(runningCount: Int) {
    let prevState = petState
    let prevCount = activeRunCount
    activeRunCount = runningCount
    let nextState = runningCount > 0 ? "working" : "idle"
    if prevState != nextState || prevCount != runningCount {
      petState = nextState
      pushPetState()
      if prevState == "working" && nextState == "idle" {
        if isFetching {
          pendingTaskEndRefresh = true
        } else if let last = lastFetchDate {
          if Date().timeIntervalSince(last) >= taskEndDebounceSec {
            triggerFetch(force: false)
          }
        } else {
          triggerFetch(force: false)
        }
      }
    }
  }

  private func pollActivity() {
    if isPollingActivity { return }
    isPollingActivity = true

    let env = ProcessInfo.processInfo.environment
    let envLsAddress = env["ANTIGRAVITY_LS_ADDRESS"] ?? ""
    let envCsrfToken = env["ANTIGRAVITY_CSRF_TOKEN"] ?? ""
    let activityFile = config.activityFilePath

    DispatchQueue.global(qos: .utility).async { [weak self] in
      let result = HudController.checkActiveTaskCount(
        envLsAddress: envLsAddress,
        envCsrfToken: envCsrfToken,
        activityFilePath: activityFile
      )
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.isPollingActivity = false
        self.activeRunSource = result.source
        self.updatePetState(runningCount: result.count)
      }
    }
  }

  nonisolated private static func checkActiveTaskCount(
    envLsAddress: String,
    envCsrfToken: String,
    activityFilePath: String
  ) -> (count: Int, source: String) {
    let fileState = readActivityFileState(activityFilePath)
    let lsAddress = !fileState.lsAddress.isEmpty ? fileState.lsAddress : envLsAddress
    let csrfToken = !fileState.csrfToken.isEmpty ? fileState.csrfToken : envCsrfToken

    if !lsAddress.isEmpty, !csrfToken.isEmpty,
       let lsCount = queryConversationService(lsAddress: lsAddress, csrfToken: csrfToken) {
      return (lsCount, "ls")
    }
    return (fileState.activeCount, "activity-file")
  }

  nonisolated private static func parseIsoDate(_ raw: String) -> Date? {
    let frac = ISO8601DateFormatter()
    frac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = frac.date(from: raw) { return d }
    let plain = ISO8601DateFormatter()
    plain.formatOptions = [.withInternetDateTime]
    return plain.date(from: raw)
  }

  nonisolated private static func queryConversationService(lsAddress: String, csrfToken: String) -> Int? {
    guard let url = URL(string: "http://\(lsAddress)/product.v1.ConversationService/ListConversations") else {
      return nil
    }
    var req = URLRequest(url: url, timeoutInterval: 1.5)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue("1", forHTTPHeaderField: "Connect-Protocol-Version")
    req.setValue(csrfToken, forHTTPHeaderField: "x-antigravity-csrf-token")
    req.httpBody = Data("{\"pageSize\":50,\"includeArchived\":false}".utf8)

    let sem = DispatchSemaphore(value: 0)
    final class Box: @unchecked Sendable {
      var data: Data?
      var ok = false
    }
    let box = Box()

    URLSession.shared.dataTask(with: req) { data, response, error in
      if error == nil, let http = response as? HTTPURLResponse, http.statusCode == 200 {
        box.data = data
        box.ok = true
      }
      sem.signal()
    }.resume()

    if sem.wait(timeout: .now() + 1.8) == .timedOut || !box.ok {
      return nil
    }
    guard let data = box.data,
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let conversations = json["conversations"] as? [[String: Any]] else {
      return nil
    }

    let now = Date()
    var runningRoots = Set<String>()
    var fallbackIdx = 0
    for conv in conversations {
      guard let state = conv["state"] as? [String: Any],
            let runState = state["runState"] as? String,
            runState == "RUN_STATE_RUNNING" else {
        continue
      }
      if let updateStr = state["updateTime"] as? String,
         let updated = parseIsoDate(updateStr),
         now.timeIntervalSince(updated) > 300 {
        continue
      }
      let metadata = conv["metadata"] as? [String: Any]
      let rootId = (metadata?["rootConversationId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        ?? (conv["id"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        ?? "anon-\(fallbackIdx)"
      fallbackIdx += 1
      runningRoots.insert(rootId)
    }
    return runningRoots.count
  }

  nonisolated private static func readActivityFileState(_ activityFilePath: String) -> (activeCount: Int, lsAddress: String, csrfToken: String) {
    guard !activityFilePath.isEmpty,
          let data = try? Data(contentsOf: URL(fileURLWithPath: activityFilePath)),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return (0, "", "")
    }
    let lsAddr = (json["lsAddress"] as? String) ?? ""
    let csrf = (json["csrfToken"] as? String) ?? ""

    var count = 0
    if let active = json["active"] as? [String: Any] {
      let nowMs = Date().timeIntervalSince1970 * 1000.0
      for (_, val) in active {
        if let ts = val as? Double, (nowMs - ts) < 120_000, (nowMs - ts) >= -60_000 {
          count += 1
        }
      }
    }
    return (count, lsAddr, csrf)
  }

  private func triggerFetch(force: Bool) {
    if isFetching { return }
    if force, let last = lastFetchDate {
      let elapsed = Date().timeIntervalSince(last)
      if elapsed < minCooldownSec {
        let remaining = max(1, Int(ceil(minCooldownSec - elapsed)))
        pushHudState(loading: false, cooldownSec: remaining)
        return
      }
    }

    isFetching = true
    pushHudState(loading: true, cooldownSec: 0)

    let nodePath = config.nodePath
    let fetcherPath = config.fetcherPath
    let homeDir = NSHomeDirectory()
    let failMsg = L("刷新额度超时或进程异常", "Quota refresh timed out or failed")

    DispatchQueue.global(qos: .utility).async { [weak self] in
      let resultJson = HudController.runFetchProcess(
        nodePath: nodePath,
        fetcherPath: fetcherPath,
        homeDir: homeDir,
        force: force
      )
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.isFetching = false
        self.lastFetchDate = Date()
        self.pushHudState(loading: false, cooldownSec: 0)
        if let json = resultJson {
          self.pushQuotaJson(json)
        } else {
          self.pushQuotaJson("{\"status\":\"error\",\"quotas\":[],\"message\":\"\(failMsg)\"}")
        }
        if self.pendingTaskEndRefresh {
          self.pendingTaskEndRefresh = false
          DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            self?.triggerFetch(force: false)
          }
        }
      }
    }
  }

  nonisolated private static func runFetchProcess(
    nodePath: String,
    fetcherPath: String,
    homeDir: String,
    force: Bool
  ) -> String? {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: nodePath)
    process.arguments = force ? [fetcherPath, "--fetch-quota", "--force"] : [fetcherPath, "--fetch-quota"]

    var env = ProcessInfo.processInfo.environment
    let currentPath = env["PATH"] ?? "/usr/bin:/bin"
    let extraPaths = "\(homeDir)/.local/bin:/opt/homebrew/bin:/usr/local/bin"
    env["PATH"] = "\(extraPaths):\(currentPath)"
    process.environment = env

    let stdoutPipe = Pipe()
    process.standardOutput = stdoutPipe
    process.standardError = Pipe()

    let doneSemaphore = DispatchSemaphore(value: 0)
    process.terminationHandler = { _ in
      doneSemaphore.signal()
    }

    do {
      try process.run()
    } catch {
      return nil
    }

    if doneSemaphore.wait(timeout: .now() + 15) == .timedOut {
      process.terminate()
      return nil
    }

    let data = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
    guard process.terminationStatus == 0,
          let output = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
          !output.isEmpty else {
      return nil
    }
    return output
  }
}

MainActor.assumeIsolated {
  let config = HudConfig.parse(args: CommandLine.arguments)
  let app = NSApplication.shared
  let controller = HudController(config: config)
  app.delegate = controller
  app.run()
}
