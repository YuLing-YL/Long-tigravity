import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.3.2";
const app = new App({ name: "Long-tigravity", version: APP_VERSION }, {});

function detectInitialLocale() {
  try {
    const lang = String(navigator.language || "").toLowerCase();
    return lang.startsWith("zh") ? "zh" : "en";
  } catch {
    return "zh";
  }
}

const I18N = {
  zh: {
    subtitle: "Antigravity 剩余额度与消耗趋势",
    ready: "准备就绪",
    waiting: "等待数据",
    demo: "示例预览",
    backLive: "返回实时",
    restartHud: "重启悬浮窗",
    restartingHud: "重启中...",
    restartedHud: "已重启",
    restartHudFail: "重启失败",
    refresh: "刷新",
    refreshing: "查询中...",
    planLabel: "订阅方案 / Plan",
    creditsLabel: "AI Credits 余额",
    checkedLabel: "最近更新",
    notProvided: "未提供",
    noData: "暂无数据",
    trend: "趋势",
    exportJson: "导出 JSON",
    exportCsv: "导出 CSV",
    loadingWait: "正在等待额度数据...",
    loadingQuery: "正在查询剩余额度...",
    loadingDemo: "正在生成示例预览...",
    loadingCurrent: "正在读取当前 Antigravity 额度...",
    badgeDemo: "示例预览",
    badgeCooldown: (s) => `冷却缓存 · ${s}s`,
    badgeCached: (s) => `缓存 · ${s}s 前`,
    badgeLive: "实时数据",
    badgeConfig: "需要配置",
    badgeError: "查询异常",
    unknownGroup: "未知模型分组",
    remainingPrefix: "余量: ",
    onDemand: "按需查询 · 共享缓存",
    fullNotStarted: "满额 · 暂未开始计时",
    resetUnknown: "重置时间: 未知",
    resetAtPrefix: "重置: ",
    resetDays: (d, h, t) => `${d} 天 ${h} 小时后重置 (${t})`,
    resetHours: (h, m, t) => `${h} 小时 ${m} 分钟后重置 (${t})`,
    resetMins: (m, t) => `${m} 分钟后重置 (${t})`,
    steady: (n) => `近 ${n} 次采样 · 消耗平稳`,
    diagMissing: "未检测到 `agy` CLI",
    diagAuth: "需要登录 Antigravity CLI",
    diagApiKey: "当前处于 Gemini API Key 模式",
    diagErr: "未能读取实时额度",
    diagPreview: "预览示例界面效果",
    diagRetry: "重新检测",
    rawSummary: "原始输出 / 诊断信息",
    errDetail: "错误详情: ",
    convSummary: "近 7 天会话消耗估算排行（Top 5）",
    convNote: "多会话并发时按活跃会话数均摊估算（数据源自本机 activity hook 与历史采样）。",
    convEmpty: "暂无已归因的会话消耗记录。",
    convSamples: (n) => `${n} 次采样`,
    settingsSummary: "悬浮窗设置与圆环槽位配置",
    skinLabel: "小宠形象",
    skinYellow: "黄色奶龙（默认）",
    skinGemini: "Gemini 彩色奶龙",
    thresholdLabel: "预警阈值",
    modeLabel: "显示模式",
    modePet: "桌宠悬浮",
    modeBoth: "桌宠 + 菜单栏",
    modeTray: "仅菜单栏精简",
    slotConfigTitle: "圆环槽位映射",
    slotPrefix: (i) => `圆环 ${i + 1}`,
    slotAuto: "自动匹配 (Auto)",
    slotLabelPlaceholder: "短标签",
    settingsReset: "恢复默认",
    settingsSave: "保存设置",
    settingsSaved: "已保存并同步给悬浮窗",
    settingsSaveFail: "保存失败",
    langToggle: "EN",
    callFailed: "调用 MCP 工具刷新失败，请检查插件运行状态。",
    callFailedHint: "可在 Customizations > Installed > Long-tigravity > MCP 中重启服务。",
    noStructured: "未收到结构化额度数据。",
    noStructuredHint: "请点击「刷新」重试，或点击「预览示例界面效果」查看布局。",
    hostConnectFail: "未能连接到 Antigravity MCP App 宿主通道。",
    hostConnectHint: "请在 Antigravity App 的侧边栏或对话中打开本插件。",
    dateLocale: "zh-CN",
  },
  en: {
    subtitle: "Antigravity Remaining Quota & Usage Trends",
    ready: "Ready",
    waiting: "Waiting",
    demo: "Demo Preview",
    backLive: "Live Data",
    restartHud: "Restart HUD",
    restartingHud: "Restarting...",
    restartedHud: "Restarted",
    restartHudFail: "Restart failed",
    refresh: "Refresh",
    refreshing: "Loading...",
    planLabel: "Plan",
    creditsLabel: "AI Credits",
    checkedLabel: "Updated",
    notProvided: "N/A",
    noData: "No data",
    trend: "Trend",
    exportJson: "Export JSON",
    exportCsv: "Export CSV",
    loadingWait: "Waiting for quota data...",
    loadingQuery: "Fetching remaining quotas...",
    loadingDemo: "Generating demo preview...",
    loadingCurrent: "Loading current Antigravity quota...",
    badgeDemo: "Demo",
    badgeCooldown: (s) => `Cooldown · ${s}s`,
    badgeCached: (s) => `Cached · ${s}s ago`,
    badgeLive: "Live",
    badgeConfig: "Setup needed",
    badgeError: "Error",
    unknownGroup: "Unknown group",
    remainingPrefix: "Left: ",
    onDemand: "On-demand · shared cache",
    fullNotStarted: "Full · timer not started",
    resetUnknown: "Reset: unknown",
    resetAtPrefix: "Reset: ",
    resetDays: (d, h, t) => `Resets in ${d}d ${h}h (${t})`,
    resetHours: (h, m, t) => `Resets in ${h}h ${m}m (${t})`,
    resetMins: (m, t) => `Resets in ${m}m (${t})`,
    steady: (n) => `${n} samples · steady`,
    diagMissing: "`agy` CLI not found",
    diagAuth: "Sign in to Antigravity CLI",
    diagApiKey: "Gemini API Key mode detected",
    diagErr: "Unable to read live quota",
    diagPreview: "Open Demo Preview",
    diagRetry: "Retry",
    rawSummary: "Raw output / Diagnostics",
    errDetail: "Error detail: ",
    convSummary: "Top Sessions by Estimated Usage (7d)",
    convNote: "Split evenly across active sessions when concurrent (from local hook + samples).",
    convEmpty: "No attributed conversation drops recorded yet.",
    convSamples: (n) => `${n} samples`,
    settingsSummary: "HUD Settings & Ring Slot Mapping",
    skinLabel: "Pet Appearance",
    skinYellow: "Yellow Nailong",
    skinGemini: "Gemini Rainbow",
    thresholdLabel: "Alert Threshold",
    modeLabel: "Display Mode",
    modePet: "Floating Pet",
    modeBoth: "Pet + Menu Bar / Tray",
    modeTray: "Menu Bar / Tray Only",
    slotConfigTitle: "Gauge Ring Mapping",
    slotPrefix: (i) => `Ring ${i + 1}`,
    slotAuto: "Auto match",
    slotLabelPlaceholder: "Label",
    settingsReset: "Reset",
    settingsSave: "Save",
    settingsSaved: "Saved & synced with HUD",
    settingsSaveFail: "Save failed",
    langToggle: "中",
    callFailed: "Failed to call MCP tool. Please check plugin status.",
    callFailedHint: "Restart Long-tigravity in Customizations > Installed > MCP.",
    noStructured: "No structured quota payload received.",
    noStructuredHint: "Click Refresh to retry, or open Demo Preview.",
    hostConnectFail: "Could not connect to Antigravity MCP App host.",
    hostConnectHint: "Open this plugin from the Antigravity sidebar or chat.",
    dateLocale: "en-US",
  },
};

const state = {
  snapshot: null,
  loading: false,
  isDemoMode: false,
  trendRange: "24h",
  locale: detectInitialLocale(),
  preferences: {
    lowThreshold: 15,
    displayMode: "pet",
    locale: "auto",
    petSkin: "yellow",
    gaugeSlots: null,
  },
};

function t() {
  return I18N[state.locale === "en" ? "en" : "zh"];
}

const el = {
  subtitle: document.getElementById("qm-subtitle"),
  statusBadge: document.getElementById("qm-status-badge"),
  langBtn: document.getElementById("qm-lang-btn"),
  restartHudBtn: document.getElementById("qm-restart-hud-btn"),
  demoBtn: document.getElementById("qm-demo-btn"),
  refreshBtn: document.getElementById("qm-refresh-btn"),
  summary: document.getElementById("qm-summary"),
  planLabel: document.getElementById("qm-plan-label"),
  planValue: document.getElementById("qm-plan-value"),
  creditsLabel: document.getElementById("qm-credits-label"),
  creditsValue: document.getElementById("qm-credits-value"),
  checkedLabel: document.getElementById("qm-checked-label"),
  checkedValue: document.getElementById("qm-checked-value"),
  notice: document.getElementById("qm-notice"),
  trendBar: document.getElementById("qm-trend-bar"),
  trendLabel: document.getElementById("qm-trend-label"),
  range24hBtn: document.getElementById("qm-range-24h"),
  range7dBtn: document.getElementById("qm-range-7d"),
  exportJsonBtn: document.getElementById("qm-export-json"),
  exportCsvBtn: document.getElementById("qm-export-csv"),
  content: document.getElementById("qm-content"),
  convDetails: document.getElementById("qm-conv-details"),
  convSummary: document.getElementById("qm-conv-summary"),
  convNote: document.getElementById("qm-conv-note"),
  convList: document.getElementById("qm-conv-list"),
  settingsSummary: document.getElementById("qm-settings-summary"),
  skinLabel: document.getElementById("qm-skin-label"),
  skinYellowBtn: document.getElementById("qm-skin-yellow"),
  skinGeminiBtn: document.getElementById("qm-skin-gemini"),
  skinYellowName: document.getElementById("qm-skin-yellow-name"),
  skinGeminiName: document.getElementById("qm-skin-gemini-name"),
  thresholdLabel: document.getElementById("qm-threshold-label"),
  thresholdSelect: document.getElementById("qm-threshold-select"),
  modeLabel: document.getElementById("qm-mode-label"),
  modeSelect: document.getElementById("qm-mode-select"),
  slotConfigTitle: document.getElementById("qm-slot-config-title"),
  slotRows: document.getElementById("qm-slot-rows"),
  settingsStatus: document.getElementById("qm-settings-status"),
  settingsResetBtn: document.getElementById("qm-settings-reset"),
  settingsSaveBtn: document.getElementById("qm-settings-save"),
  rawDetails: document.getElementById("qm-raw-details"),
  rawSummary: document.getElementById("qm-raw-summary"),
  rawPre: document.getElementById("qm-raw-pre"),
};

function applyStaticLocale() {
  const s = t();
  document.documentElement.lang = state.locale === "en" ? "en" : "zh-CN";
  el.subtitle.textContent = s.subtitle;
  el.langBtn.textContent = s.langToggle;
  if (!el.restartHudBtn.disabled) {
    el.restartHudBtn.textContent = s.restartHud;
  }
  el.demoBtn.textContent = state.isDemoMode ? s.backLive : s.demo;
  el.refreshBtn.textContent = state.loading ? s.refreshing : s.refresh;
  el.planLabel.textContent = s.planLabel;
  el.creditsLabel.textContent = s.creditsLabel;
  el.checkedLabel.textContent = s.checkedLabel;
  el.trendLabel.textContent = s.trend;
  el.exportJsonBtn.textContent = s.exportJson;
  el.exportCsvBtn.textContent = s.exportCsv;
  el.convSummary.textContent = s.convSummary;
  el.convNote.textContent = s.convNote;
  el.settingsSummary.textContent = s.settingsSummary;
  el.skinLabel.textContent = s.skinLabel;
  el.skinYellowName.textContent = s.skinYellow;
  el.skinGeminiName.textContent = s.skinGemini;
  el.thresholdLabel.textContent = s.thresholdLabel;
  el.modeLabel.textContent = s.modeLabel;
  el.modeSelect.options[0].textContent = s.modePet;
  el.modeSelect.options[1].textContent = s.modeBoth;
  el.modeSelect.options[2].textContent = s.modeTray;
  el.slotConfigTitle.textContent = s.slotConfigTitle;
  el.settingsResetBtn.textContent = s.settingsReset;
  el.settingsSaveBtn.textContent = s.settingsSave;
  el.rawSummary.textContent = s.rawSummary;
}

function applyContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function clearElement(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function formatTime(isoStr) {
  if (!isoStr) return "—";
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  return date.toLocaleTimeString(t().dateLocale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatShortTime(tsMs) {
  if (!tsMs) return "";
  const date = new Date(tsMs);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(t().dateLocale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatResetLabel(resetAt, remainingPercent) {
  const s = t();
  if (!resetAt) {
    return remainingPercent === 100 ? s.fullNotStarted : s.resetUnknown;
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) {
    return `${s.resetAtPrefix}${resetAt}`;
  }
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return `${s.resetAtPrefix}${target.toLocaleString(s.dateLocale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  const clock = target.toLocaleTimeString(s.dateLocale, { hour: "2-digit", minute: "2-digit" });
  if (days > 0) return s.resetDays(days, hours, clock);
  if (hours > 0) return s.resetHours(hours, mins, clock);
  return s.resetMins(mins, clock);
}

function getBadgeInfo(snapshot) {
  const s = t();
  if (!snapshot) return { text: s.waiting, cls: "qm-badge--neutral" };
  if (snapshot.isDemo || snapshot.status === "demo") {
    return { text: s.badgeDemo, cls: "qm-badge--info" };
  }
  if (snapshot.throttled) {
    return { text: s.badgeCooldown(snapshot.cooldownRemainingSec), cls: "qm-badge--warn" };
  }
  if (snapshot.status === "ok") {
    return snapshot.cached
      ? { text: s.badgeCached(snapshot.cacheAgeSec), cls: "qm-badge--ok" }
      : { text: s.badgeLive, cls: "qm-badge--ok" };
  }
  if (snapshot.status === "cli_missing" || snapshot.status === "auth_required" || snapshot.status === "api_key_mode") {
    return { text: s.badgeConfig, cls: "qm-badge--warn" };
  }
  return { text: s.badgeError, cls: "qm-badge--danger" };
}

function setButtonsBusy(busy) {
  state.loading = busy;
  el.refreshBtn.disabled = busy;
  el.demoBtn.disabled = busy;
  el.refreshBtn.textContent = busy ? t().refreshing : t().refresh;
}

function buildSparklineSvg(points, statusKey) {
  const svgNs = "http://www.w3.org/2000/svg";
  const width = 96;
  const height = 26;
  const padY = 3;
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "qm-sparkline");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("aria-hidden", "true");

  const vals = points.map((p) => Number(p.pct));
  const minVal = Math.max(0, Math.min(...vals) - 4);
  const maxVal = Math.min(100, Math.max(...vals) + 4);
  const span = Math.max(8, maxVal - minVal);

  const coords = points
    .map((pt, idx) => {
      const x = points.length === 1 ? width / 2 : (idx / (points.length - 1)) * (width - 4) + 2;
      const y = height - padY - ((Number(pt.pct) - minVal) / span) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const line = document.createElementNS(svgNs, "polyline");
  line.setAttribute("class", `qm-sparkline-line qm-sparkline-line--${statusKey}`);
  line.setAttribute("points", coords);
  svg.appendChild(line);
  return svg;
}

function renderQuotaCards(quotas, history) {
  const s = t();
  const grid = document.createElement("div");
  grid.className = "qm-grid";

  for (const item of quotas) {
    const card = document.createElement("article");
    card.className = "qm-card";

    const top = document.createElement("div");
    top.className = "qm-card-top";

    const titleBox = document.createElement("div");
    const title = document.createElement("h3");
    title.className = "qm-card-title";
    title.textContent = item.group || s.unknownGroup;
    titleBox.appendChild(title);

    if (item.window || item.bucketName) {
      const win = document.createElement("span");
      win.className = "qm-card-window";
      win.textContent =
        item.bucketName && item.window && item.bucketName !== item.window
          ? `${item.window} · ${item.bucketName}`
          : item.bucketName || item.window;
      titleBox.appendChild(win);
    }

    const pct = document.createElement("span");
    const statusKey = item.status || "unknown";
    pct.className = `qm-pct qm-pct--${statusKey}`;
    pct.textContent =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? `${item.remainingPercent}%`
        : item.remainingText || "—";

    top.appendChild(titleBox);
    top.appendChild(pct);
    card.appendChild(top);

    const track = document.createElement("div");
    track.className = "qm-bar-track";
    const fill = document.createElement("div");
    fill.className = `qm-bar-fill qm-bar-fill--${statusKey}`;
    const widthVal =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? Math.max(0, Math.min(100, item.remainingPercent))
        : 0;
    fill.style.width = `${widthVal}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const meta = document.createElement("div");
    meta.className = "qm-card-meta";

    const leftMeta = document.createElement("span");
    leftMeta.textContent = item.remainingText ? `${s.remainingPrefix}${item.remainingText}` : s.onDemand;

    const rightMeta = document.createElement("span");
    rightMeta.textContent = formatResetLabel(item.resetAt, item.remainingPercent);

    meta.appendChild(leftMeta);
    meta.appendChild(rightMeta);
    card.appendChild(meta);

    const trend =
      item.id && history
        ? history.ranges?.[state.trendRange]?.[item.id] || history.buckets?.[item.id] || null
        : null;
    if (trend && Array.isArray(trend.points) && trend.points.length >= 2) {
      const trendRow = document.createElement("div");
      trendRow.className = "qm-trend-row";
      trendRow.appendChild(buildSparklineSvg(trend.points, statusKey));

      const etaPill = document.createElement("span");
      etaPill.className = "qm-eta-pill";
      if (trend.burnRatePerHour && trend.etaText) {
        etaPill.textContent = `-${trend.burnRatePerHour}%/h · ${trend.etaText}`;
        if (trend.willExhaustBeforeReset === false) {
          etaPill.classList.add("qm-eta-pill--ok");
        } else if (trend.etaMinutes !== null && trend.etaMinutes <= 60) {
          etaPill.classList.add("qm-eta-pill--critical");
        } else if (trend.etaMinutes !== null && trend.etaMinutes <= 180) {
          etaPill.classList.add("qm-eta-pill--warn");
        }
      } else {
        etaPill.textContent = s.steady(trend.points.length);
      }
      trendRow.appendChild(etaPill);
      card.appendChild(trendRow);
    }

    if (item.modelsSummary) {
      const desc = document.createElement("p");
      desc.className = "qm-card-desc";
      desc.textContent = item.modelsSummary;
      card.appendChild(desc);
    }

    grid.appendChild(card);
  }

  return grid;
}

function renderTopConversations(history) {
  const s = t();
  const list = Array.isArray(history?.topConversations) ? history.topConversations : [];
  clearElement(el.convList);
  if (list.length === 0) {
    el.convDetails.hidden = true;
    return;
  }
  el.convDetails.hidden = false;
  const maxDrop = Math.max(1, ...list.map((item) => Number(item.estimatedDropPct || 0)));

  for (const conv of list) {
    const row = document.createElement("div");
    row.className = "qm-conv-item";

    const top = document.createElement("div");
    top.className = "qm-conv-top";
    const title = document.createElement("span");
    title.className = "qm-conv-title";
    title.textContent = conv.title || conv.id;
    title.title = conv.title ? `${conv.title} (${conv.id})` : conv.id;
    const pct = document.createElement("span");
    pct.className = "qm-conv-pct";
    pct.textContent = `-${conv.estimatedDropPct}%`;
    top.appendChild(title);
    top.appendChild(pct);
    row.appendChild(top);

    const track = document.createElement("div");
    track.className = "qm-bar-track";
    track.style.height = "5px";
    const fill = document.createElement("div");
    fill.className = "qm-bar-fill qm-bar-fill--warning";
    fill.style.width = `${Math.max(4, Math.min(100, (Number(conv.estimatedDropPct || 0) / maxDrop) * 100))}%`;
    track.appendChild(fill);
    row.appendChild(track);

    const meta = document.createElement("div");
    meta.className = "qm-conv-meta";
    const bucketSummary = Object.entries(conv.byBucket || {})
      .map(([k, v]) => `${k}: -${v}%`)
      .join(" · ");
    const left = document.createElement("span");
    left.textContent = bucketSummary || s.convSamples(conv.samplesCount || 0);
    const right = document.createElement("span");
    right.textContent = formatShortTime(conv.lastSeenAt);
    meta.appendChild(left);
    meta.appendChild(right);
    row.appendChild(meta);

    el.convList.appendChild(row);
  }
}

function renderSlotConfigRows(quotas) {
  const s = t();
  clearElement(el.slotRows);
  const currentSlots = Array.isArray(state.preferences?.gaugeSlots) && state.preferences.gaugeSlots.length === 4
    ? state.preferences.gaugeSlots
    : Array.from({ length: 4 }, () => ({ bucketId: "auto", label: "" }));

  const activeSkin = state.preferences?.petSkin === "gemini" ? "gemini" : "yellow";
  el.skinYellowBtn.classList.toggle("is-active", activeSkin === "yellow");
  el.skinGeminiBtn.classList.toggle("is-active", activeSkin === "gemini");
  el.thresholdSelect.value = String(state.preferences?.lowThreshold || 15);
  el.modeSelect.value = state.preferences?.displayMode || "pet";

  const bucketOptions = Array.isArray(quotas)
    ? quotas.filter((q) => q && typeof q.id === "string" && q.id)
    : [];

  for (let i = 0; i < 4; i += 1) {
    const row = document.createElement("div");
    row.className = "qm-slot-row";

    const idxLabel = document.createElement("span");
    idxLabel.className = "qm-slot-row-idx";
    idxLabel.textContent = s.slotPrefix(i);

    const select = document.createElement("select");
    select.className = "qm-select";
    select.dataset.slotIndex = String(i);

    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = s.slotAuto;
    select.appendChild(autoOpt);

    for (const q of bucketOptions) {
      const opt = document.createElement("option");
      opt.value = q.id;
      opt.textContent = `${q.group}${q.window ? ` (${q.window})` : ""} [${q.id}]`;
      select.appendChild(opt);
    }

    const desiredId = currentSlots[i]?.bucketId || "auto";
    if (desiredId !== "auto" && !bucketOptions.some((q) => q.id === desiredId)) {
      const customOpt = document.createElement("option");
      customOpt.value = desiredId;
      customOpt.textContent = desiredId;
      select.appendChild(customOpt);
    }
    select.value = desiredId;

    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.maxLength = 12;
    labelInput.className = "qm-input";
    labelInput.dataset.slotLabelIndex = String(i);
    labelInput.placeholder = s.slotLabelPlaceholder;
    labelInput.value = currentSlots[i]?.label || "";

    row.appendChild(idxLabel);
    row.appendChild(select);
    row.appendChild(labelInput);
    el.slotRows.appendChild(row);
  }
}

function renderDiagnosticCard(snapshot) {
  const s = t();
  const box = document.createElement("section");
  box.className = "qm-diag";

  const heading = document.createElement("h2");
  if (snapshot.status === "cli_missing") heading.textContent = s.diagMissing;
  else if (snapshot.status === "auth_required") heading.textContent = s.diagAuth;
  else if (snapshot.status === "api_key_mode") heading.textContent = s.diagApiKey;
  else heading.textContent = s.diagErr;
  box.appendChild(heading);

  if (snapshot.message) {
    const desc = document.createElement("p");
    desc.textContent = snapshot.message;
    box.appendChild(desc);
  }

  if (Array.isArray(snapshot.hints) && snapshot.hints.length > 0) {
    const list = document.createElement("ul");
    list.className = "qm-hints";
    for (const hint of snapshot.hints) {
      const li = document.createElement("li");
      li.textContent = hint;
      list.appendChild(li);
    }
    box.appendChild(list);
  }

  const actions = document.createElement("div");
  actions.className = "qm-diag-actions";

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "qm-btn qm-btn--ghost";
  previewBtn.textContent = s.diagPreview;
  previewBtn.addEventListener("click", () => {
    void triggerTool({ preview: true });
  });
  actions.appendChild(previewBtn);

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "qm-btn qm-btn--primary";
  retryBtn.textContent = s.diagRetry;
  retryBtn.addEventListener("click", () => {
    void triggerTool({ forceRefresh: true });
  });
  actions.appendChild(retryBtn);

  box.appendChild(actions);
  return box;
}

function renderSnapshot(snapshot) {
  state.snapshot = snapshot;
  state.isDemoMode = Boolean(snapshot?.isDemo);

  if (snapshot?.preferences && typeof snapshot.preferences === "object") {
    state.preferences = {
      ...state.preferences,
      ...snapshot.preferences,
    };
    if (snapshot.preferences.locale === "zh" || snapshot.preferences.locale === "en") {
      state.locale = snapshot.preferences.locale;
    } else if (snapshot.preferences.effectiveLocale === "zh" || snapshot.preferences.effectiveLocale === "en") {
      state.locale = snapshot.preferences.effectiveLocale;
    }
  }

  applyStaticLocale();
  const s = t();

  const badge = getBadgeInfo(snapshot);
  el.statusBadge.textContent = badge.text;
  el.statusBadge.className = `qm-badge ${badge.cls}`;

  const hasSummaryData =
    Boolean(snapshot.plan) ||
    Boolean(snapshot.credits && snapshot.credits.remaining !== null) ||
    (Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0);

  if (hasSummaryData) {
    el.summary.hidden = false;
    el.planValue.textContent = snapshot.plan || s.notProvided;
    if (snapshot.credits && snapshot.credits.remaining !== null) {
      el.creditsValue.textContent =
        snapshot.credits.total !== null
          ? `${snapshot.credits.remaining} / ${snapshot.credits.total}`
          : String(snapshot.credits.remaining);
    } else {
      el.creditsValue.textContent = s.noData;
    }
    el.checkedValue.textContent = formatTime(snapshot.checkedAt);
  } else {
    el.summary.hidden = true;
  }

  if (snapshot.message && (snapshot.isDemo || snapshot.throttled || snapshot.status === "ok")) {
    el.notice.hidden = false;
    el.notice.className = `qm-notice ${
      snapshot.throttled ? "qm-notice--warn" : snapshot.isDemo ? "qm-notice--info" : ""
    }`;
    el.notice.textContent = snapshot.message;
  } else {
    el.notice.hidden = true;
    el.notice.textContent = "";
  }

  clearElement(el.content);
  const hasQuotas = Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0;
  el.trendBar.hidden = !hasQuotas;
  if (hasQuotas) {
    el.content.appendChild(renderQuotaCards(snapshot.quotas, snapshot.history));
  } else {
    el.content.appendChild(renderDiagnosticCard(snapshot));
  }

  renderTopConversations(snapshot.history);
  renderSlotConfigRows(snapshot.quotas);

  const rawParts = [];
  if (snapshot.errorDetail) rawParts.push(`${s.errDetail}${snapshot.errorDetail}`);
  if (snapshot.rawExcerpt) rawParts.push(snapshot.rawExcerpt);

  if (rawParts.length > 0) {
    el.rawDetails.hidden = false;
    el.rawPre.textContent = rawParts.join("\n\n");
  } else {
    el.rawDetails.hidden = true;
    el.rawPre.textContent = "";
  }
}

function renderLoading(message) {
  clearElement(el.content);
  const loading = document.createElement("div");
  loading.className = "qm-loading";
  loading.textContent = message || t().loadingQuery;
  el.content.appendChild(loading);
}

async function triggerTool(args) {
  if (state.loading) return;
  setButtonsBusy(true);
  try {
    const result = await app.callServerTool({
      name: "refresh_quota",
      arguments: args,
    });
    if (result?.structuredContent) {
      renderSnapshot(result.structuredContent);
    } else if (result?.content?.[0]?.text) {
      renderLoading(result.content[0].text);
    }
  } catch (err) {
    renderSnapshot({
      status: "error",
      isDemo: false,
      checkedAt: new Date().toISOString(),
      quotas: [],
      message: t().callFailed,
      hints: [t().callFailedHint],
      errorDetail: err?.message || String(err),
    });
  } finally {
    setButtonsBusy(false);
  }
}

async function saveHudPreferences(patch, { refreshAfter = false } = {}) {
  el.settingsStatus.textContent = "";
  try {
    const result = await app.callServerTool({
      name: "update_hud_preferences",
      arguments: patch,
    });
    if (result?.structuredContent?.preferences) {
      state.preferences = result.structuredContent.preferences;
      if (state.preferences.locale === "zh" || state.preferences.locale === "en") {
        state.locale = state.preferences.locale;
      } else if (state.preferences.effectiveLocale === "zh" || state.preferences.effectiveLocale === "en") {
        state.locale = state.preferences.effectiveLocale;
      }
    }
    applyStaticLocale();
    if (state.snapshot) {
      renderSlotConfigRows(state.snapshot.quotas);
    }
    el.settingsStatus.textContent = t().settingsSaved;
    setTimeout(() => {
      el.settingsStatus.textContent = "";
    }, 2500);
    if (refreshAfter) {
      await triggerTool({ forceRefresh: false, preview: state.isDemoMode });
    }
  } catch {
    el.settingsStatus.textContent = t().settingsSaveFail;
  }
}

function setTrendRange(nextRange) {
  state.trendRange = nextRange === "7d" ? "7d" : "24h";
  el.range24hBtn.classList.toggle("is-active", state.trendRange === "24h");
  el.range7dBtn.classList.toggle("is-active", state.trendRange === "7d");
  if (state.snapshot) {
    renderSnapshot(state.snapshot);
  }
}

function downloadExportFile(filename, mimeType, textContent) {
  const blob = new Blob([textContent], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportQuotaData(format) {
  const snap = state.snapshot;
  if (!snap) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  if (format === "json") {
    downloadExportFile(
      `long-tigravity-quota-${stamp}.json`,
      "application/json;charset=utf-8",
      `${JSON.stringify({ range: state.trendRange, snapshot: snap, topConversations: snap.history?.topConversations || [] }, null, 2)}\n`,
    );
    return;
  }

  const rows = ["type,bucket_id,group,window,timestamp,remaining_percent,burn_rate_per_hour,eta_text,reset_at"];
  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rangeBuckets = snap.history?.ranges?.[state.trendRange] || snap.history?.buckets || {};
  for (const q of Array.isArray(snap.quotas) ? snap.quotas : []) {
    const trend = q.id ? rangeBuckets[q.id] : null;
    rows.push(
      [
        "current",
        q.id || "",
        q.group || "",
        q.window || q.bucketName || "",
        snap.checkedAt || new Date().toISOString(),
        q.remainingPercent ?? "",
        trend?.burnRatePerHour ?? "",
        trend?.etaText ?? "",
        q.resetAt || "",
      ]
        .map(escapeCsv)
        .join(","),
    );
    for (const pt of Array.isArray(trend?.points) ? trend.points : []) {
      rows.push(
        [
          `history_${state.trendRange}`,
          q.id || "",
          q.group || "",
          q.window || q.bucketName || "",
          new Date(pt.ts).toISOString(),
          pt.pct,
          "",
          "",
          q.resetAt || "",
        ]
          .map(escapeCsv)
          .join(","),
      );
    }
  }
  for (const conv of Array.isArray(snap.history?.topConversations) ? snap.history.topConversations : []) {
    rows.push(
      [
        "conversation_estimate",
        conv.id || "",
        conv.title || "",
        "",
        conv.lastSeenAt ? new Date(conv.lastSeenAt).toISOString() : "",
        conv.estimatedDropPct ?? "",
        "",
        JSON.stringify(conv.byBucket || {}),
        "",
      ]
        .map(escapeCsv)
        .join(","),
    );
  }
  downloadExportFile(`long-tigravity-quota-${state.trendRange}-${stamp}.csv`, "text/csv;charset=utf-8", `${rows.join("\n")}\n`);
}

el.range24hBtn.addEventListener("click", () => setTrendRange("24h"));
el.range7dBtn.addEventListener("click", () => setTrendRange("7d"));
el.exportJsonBtn.addEventListener("click", () => exportQuotaData("json"));
el.exportCsvBtn.addEventListener("click", () => exportQuotaData("csv"));

el.langBtn.addEventListener("click", () => {
  const nextLocale = state.locale === "en" ? "zh" : "en";
  state.locale = nextLocale;
  applyStaticLocale();
  if (state.snapshot) renderSnapshot(state.snapshot);
  void saveHudPreferences({ locale: nextLocale }, { refreshAfter: true });
});

el.skinYellowBtn.addEventListener("click", () => {
  state.preferences.petSkin = "yellow";
  el.skinYellowBtn.classList.add("is-active");
  el.skinGeminiBtn.classList.remove("is-active");
  void saveHudPreferences({ petSkin: "yellow" });
});

el.skinGeminiBtn.addEventListener("click", () => {
  state.preferences.petSkin = "gemini";
  el.skinGeminiBtn.classList.add("is-active");
  el.skinYellowBtn.classList.remove("is-active");
  void saveHudPreferences({ petSkin: "gemini" });
});

el.settingsSaveBtn.addEventListener("click", () => {
  const lowThreshold = Number(el.thresholdSelect.value);
  const displayMode = el.modeSelect.value;
  const petSkin = state.preferences?.petSkin === "gemini" ? "gemini" : "yellow";
  const gaugeSlots = Array.from({ length: 4 }, (_, i) => {
    const sel = el.slotRows.querySelector(`select[data-slot-index="${i}"]`);
    const inp = el.slotRows.querySelector(`input[data-slot-label-index="${i}"]`);
    return {
      bucketId: sel ? sel.value : "auto",
      label: inp ? inp.value.trim().slice(0, 12) : "",
    };
  });
  const isAllAuto = gaugeSlots.every((slot) => slot.bucketId === "auto" && !slot.label);
  void saveHudPreferences(
    {
      petSkin,
      lowThreshold: [10, 15, 20].includes(lowThreshold) ? lowThreshold : 15,
      displayMode: ["pet", "both", "tray"].includes(displayMode) ? displayMode : "pet",
      gaugeSlots: isAllAuto ? null : gaugeSlots,
    },
    { refreshAfter: true },
  );
});

el.settingsResetBtn.addEventListener("click", () => {
  void saveHudPreferences(
    { petSkin: "yellow", lowThreshold: 15, displayMode: "pet", gaugeSlots: null },
    { refreshAfter: true },
  );
});

el.restartHudBtn.addEventListener("click", async () => {
  if (el.restartHudBtn.disabled) return;
  el.restartHudBtn.disabled = true;
  el.restartHudBtn.textContent = t().restartingHud;
  try {
    const res = await app.callServerTool({
      name: "toggle_floating_hud",
      arguments: { action: "restart" },
    });
    const ok = !res?.structuredContent?.error && res?.structuredContent?.running !== false;
    el.restartHudBtn.textContent = ok ? t().restartedHud : t().restartHudFail;
  } catch {
    el.restartHudBtn.textContent = t().restartHudFail;
  } finally {
    setTimeout(() => {
      el.restartHudBtn.disabled = false;
      el.restartHudBtn.textContent = t().restartHud;
    }, 1800);
  }
});

el.refreshBtn.addEventListener("click", () => {
  void triggerTool({ forceRefresh: true, preview: false });
});

el.demoBtn.addEventListener("click", () => {
  if (state.isDemoMode) {
    void triggerTool({ forceRefresh: false, preview: false });
  } else {
    void triggerTool({ preview: true });
  }
});

// Register all handlers BEFORE calling app.connect() so initial tool payloads are not missed.
app.ontoolinput = ({ arguments: args }) => {
  if (args?.preview) {
    renderLoading(t().loadingDemo);
  } else {
    renderLoading(t().loadingCurrent);
  }
};

app.ontoolresult = (result) => {
  setButtonsBusy(false);
  if (result?.structuredContent) {
    renderSnapshot(result.structuredContent);
    return;
  }
  const fallbackText = result?.content?.[0]?.text || t().noStructured;
  renderSnapshot({
    status: "error",
    isDemo: false,
    checkedAt: new Date().toISOString(),
    quotas: [],
    message: fallbackText,
    hints: [t().noStructuredHint],
  });
};

app.onhostcontextchanged = (ctx) => {
  applyContext(ctx);
};

async function init() {
  applyStaticLocale();
  try {
    await app.connect();
    applyContext(app.getHostContext());
  } catch (err) {
    renderSnapshot({
      status: "error",
      isDemo: false,
      checkedAt: new Date().toISOString(),
      quotas: [],
      message: t().hostConnectFail,
      hints: [t().hostConnectHint],
      errorDetail: err?.message || String(err),
    });
  }
}

void init();
