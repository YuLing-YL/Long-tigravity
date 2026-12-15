import AppKit
import CoreImage
import Foundation
import Vision

let fileManager = FileManager.default
let cwd = fileManager.currentDirectoryPath
let rawDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet-raw")
let outDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")

try fileManager.createDirectory(at: outDir, withIntermediateDirectories: true)

func visionCutout(cgImage: CGImage) -> CGImage? {
  if #available(macOS 14.0, *) {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
      try handler.perform([request])
      guard let result = request.results?.first else { return nil }
      let maskBuffer = try result.generateScaledMaskForImage(
        forInstances: result.allInstances,
        from: handler
      )
      let ciContext = CIContext()
      let origCI = CIImage(cgImage: cgImage)
      let maskCI = CIImage(cvPixelBuffer: maskBuffer)
      let clearBG = CIImage.empty()
      let filter = CIFilter(name: "CIBlendWithMask")
      filter?.setValue(origCI, forKey: kCIInputImageKey)
      filter?.setValue(clearBG, forKey: kCIInputBackgroundImageKey)
      filter?.setValue(maskCI, forKey: kCIInputMaskImageKey)
      guard let outputCI = filter?.outputImage else { return nil }
      return ciContext.createCGImage(outputCI, from: origCI.extent)
    } catch {
      fputs("Vision cutout failed: \(error)\n", stderr)
      return nil
    }
  }
  return nil
}

func floodFillWhiteFallback(cgImage: CGImage) -> CGImage? {
  let w = cgImage.width
  let h = cgImage.height
  let bytesPerPixel = 4
  let bytesPerRow = w * bytesPerPixel
  var raw = [UInt8](repeating: 0, count: h * bytesPerRow)
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  guard let ctx = CGContext(
    data: &raw,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }
  ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))

  func isNearWhite(_ x: Int, _ y: Int) -> Bool {
    let i = (y * w + x) * 4
    let r = Int(raw[i])
    let g = Int(raw[i + 1])
    let b = Int(raw[i + 2])
    let maxC = max(r, max(g, b))
    let minC = min(r, min(g, b))
    return r >= 232 && g >= 232 && b >= 232 && (maxC - minC) <= 18
  }

  var visited = [Bool](repeating: false, count: w * h)
  var queue = [(Int, Int)]()
  queue.reserveCapacity(w * 2 + h * 2)

  for x in 0..<w {
    if isNearWhite(x, 0) { visited[x] = true; queue.append((x, 0)) }
    let bottom = (h - 1) * w + x
    if isNearWhite(x, h - 1) && !visited[bottom] { visited[bottom] = true; queue.append((x, h - 1)) }
  }
  for y in 0..<h {
    let left = y * w
    if isNearWhite(0, y) && !visited[left] { visited[left] = true; queue.append((0, y)) }
    let right = y * w + (w - 1)
    if isNearWhite(w - 1, y) && !visited[right] { visited[right] = true; queue.append((w - 1, y)) }
  }

  var head = 0
  while head < queue.count {
    let (cx, cy) = queue[head]
    head += 1
    let idx = (cy * w + cx) * 4
    raw[idx] = 0
    raw[idx + 1] = 0
    raw[idx + 2] = 0
    raw[idx + 3] = 0

    for (nx, ny) in [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)] {
      if nx >= 0, nx < w, ny >= 0, ny < h {
        let p = ny * w + nx
        if !visited[p] && isNearWhite(nx, ny) {
          visited[p] = true
          queue.append((nx, ny))
        }
      }
    }
  }

  return ctx.makeImage()
}

func cutoutWithInteriorHoleFill(cgImage: CGImage, preserveSoul: Bool = false) -> CGImage? {
  guard let visionCG = visionCutout(cgImage: cgImage) else {
    return floodFillWhiteFallback(cgImage: cgImage)
  }

  let w = cgImage.width
  let h = cgImage.height
  let bytesPerRow = w * 4
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue

  var origRaw = [UInt8](repeating: 0, count: h * bytesPerRow)
  var vRaw = [UInt8](repeating: 0, count: h * bytesPerRow)

  guard let oCtx = CGContext(data: &origRaw, width: w, height: h, bitsPerComponent: 8, bytesPerRow: bytesPerRow, space: colorSpace, bitmapInfo: bitmapInfo),
        let vCtx = CGContext(data: &vRaw, width: w, height: h, bitsPerComponent: 8, bytesPerRow: bytesPerRow, space: colorSpace, bitmapInfo: bitmapInfo) else {
    return visionCG
  }
  oCtx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))
  vCtx.draw(visionCG, in: CGRect(x: 0, y: 0, width: w, height: h))

  // 1. Flood-fill from image borders across transparent Vision pixels to distinguish exterior vs interior holes (e.g. white dress shirt)
  var exterior = [Bool](repeating: false, count: w * h)
  var queue = [(Int, Int)]()
  queue.reserveCapacity(w * 2 + h * 2)

  func tryEnqueueExterior(_ x: Int, _ y: Int) {
    let p = y * w + x
    if !exterior[p] && vRaw[p * 4 + 3] <= 12 {
      exterior[p] = true
      queue.append((x, y))
    }
  }
  for x in 0..<w {
    tryEnqueueExterior(x, 0)
    tryEnqueueExterior(x, h - 1)
  }
  for y in 0..<h {
    tryEnqueueExterior(0, y)
    tryEnqueueExterior(w - 1, y)
  }

  var head = 0
  while head < queue.count {
    let (cx, cy) = queue[head]
    head += 1
    for (nx, ny) in [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)] {
      if nx >= 0, nx < w, ny >= 0, ny < h {
        tryEnqueueExterior(nx, ny)
      }
    }
  }

  // Fill interior holes (such as the white shirt inside the jacket) from origRaw
  for p in 0..<(w * h) {
    if !exterior[p] && vRaw[p * 4 + 3] < 245 {
      let i = p * 4
      vRaw[i] = origRaw[i]
      vRaw[i + 1] = origRaw[i + 1]
      vRaw[i + 2] = origRaw[i + 2]
      vRaw[i + 3] = 255
    }
  }

  guard preserveSoul else {
    return vCtx.makeImage()
  }

  // 2. Recover the floating translucent icy-blue soul wisp in exterior pixels
  var soulMask = [Bool](repeating: false, count: w * h)
  var soulQueue = [(Int, Int)]()
  for y in 0..<h {
    for x in 0..<w {
      let p = y * w + x
      if !exterior[p] { continue }
      let i = p * 4
      let r = Int(origRaw[i]), g = Int(origRaw[i + 1]), b = Int(origRaw[i + 2])
      let dist = 255 - min(r, min(g, b))
      if dist >= 10 && (b - r) >= 6 {
        soulMask[p] = true
        soulQueue.append((x, y))
      }
    }
  }

  var sHead = 0
  while sHead < soulQueue.count {
    let (cx, cy) = soulQueue[sHead]
    sHead += 1
    for (nx, ny) in [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)] {
      if nx >= 0, nx < w, ny >= 0, ny < h {
        let np = ny * w + nx
        if exterior[np] && !soulMask[np] {
          let i = np * 4
          let r = Int(origRaw[i]), g = Int(origRaw[i + 1]), b = Int(origRaw[i + 2])
          let dist = 255 - min(r, min(g, b))
          // Keep expanding only through pixels noticeably tinted/non-white with cool tint
          if dist >= 7 && (b - r) >= 3 {
            soulMask[np] = true
            soulQueue.append((nx, ny))
          }
        }
      }
    }
  }

  // Fill interior white highlight holes inside soulMask
  var outsideSoul = [Bool](repeating: false, count: w * h)
  var osQueue = [(Int, Int)]()
  func tryEnqueueOutsideSoul(_ x: Int, _ y: Int) {
    let p = y * w + x
    if !outsideSoul[p] && exterior[p] && !soulMask[p] {
      outsideSoul[p] = true
      osQueue.append((x, y))
    }
  }
  for x in 0..<w {
    tryEnqueueOutsideSoul(x, 0)
    tryEnqueueOutsideSoul(x, h - 1)
  }
  for y in 0..<h {
    tryEnqueueOutsideSoul(0, y)
    tryEnqueueOutsideSoul(w - 1, y)
  }
  var osHead = 0
  while osHead < osQueue.count {
    let (cx, cy) = osQueue[osHead]
    osHead += 1
    for (nx, ny) in [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)] {
      if nx >= 0, nx < w, ny >= 0, ny < h {
        tryEnqueueOutsideSoul(nx, ny)
      }
    }
  }

  // Compute inward distance from outsideSoul so bright specular highlights inside the ghost stay smoothly opaque
  var soulDepth = [Int](repeating: 0, count: w * h)
  var depthQueue = [(Int, Int)]()
  for y in 0..<h {
    for x in 0..<w {
      let p = y * w + x
      if exterior[p] && !outsideSoul[p] {
        // Check if adjacent to outsideSoul
        let hasOutsideNeighbor = [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)].contains { nx, ny in
          nx >= 0 && nx < w && ny >= 0 && ny < h && outsideSoul[ny * w + nx]
        }
        if hasOutsideNeighbor {
          soulDepth[p] = 1
          depthQueue.append((x, y))
        }
      }
    }
  }
  var dHead = 0
  while dHead < depthQueue.count {
    let (cx, cy) = depthQueue[dHead]
    dHead += 1
    let nextDepth = soulDepth[cy * w + cx] + 1
    if nextDepth > 28 { continue }
    for (nx, ny) in [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)] {
      if nx >= 0, nx < w, ny >= 0, ny < h {
        let np = ny * w + nx
        if exterior[np] && !outsideSoul[np] && soulDepth[np] == 0 {
          soulDepth[np] = nextDepth
          depthQueue.append((nx, ny))
        }
      }
    }
  }

  for p in 0..<(w * h) {
    guard exterior[p] && !outsideSoul[p] else { continue }
    let i = p * 4
    let r = Double(origRaw[i])
    let g = Double(origRaw[i + 1])
    let b = Double(origRaw[i + 2])
    let dist = 255.0 - min(r, min(g, b))
    let depth = soulDepth[p] == 0 ? 28 : soulDepth[p]
    let edgeAlpha = min(0.86, max(0.0, (dist - 6.0) / 30.0))
    let innerAlpha = depth <= 4 ? 0.0 : min(0.86, Double(depth - 4) / 14.0 * 0.84)
    let a = max(edgeAlpha, innerAlpha)
    if a <= 0.02 { continue }
    let denom = max(0.28, a)
    let rawFr = min(255.0, max(195.0, 255.0 - (255.0 - r) / denom))
    let rawFg = min(255.0, max(205.0, 255.0 - (255.0 - g) / denom))
    let rawFb = min(255.0, max(222.0, 255.0 - (255.0 - b) / denom))
    let blendHighlight = min(1.0, max(0.0, Double(depth - 6) / 10.0)) * max(0.0, 1.0 - dist / 24.0)
    let fr = rawFr * (1.0 - blendHighlight) + 238.0 * blendHighlight
    let fg = rawFg * (1.0 - blendHighlight) + 244.0 * blendHighlight
    let fb = rawFb * (1.0 - blendHighlight) + 255.0 * blendHighlight
    vRaw[i] = UInt8(round(fr * a))
    vRaw[i + 1] = UInt8(round(fg * a))
    vRaw[i + 2] = UInt8(round(fb * a))
    vRaw[i + 3] = UInt8(round(a * 255.0))
  }

  return vCtx.makeImage()
}

func loadCGImage(at url: URL) -> CGImage? {
  guard let nsImg = NSImage(contentsOf: url),
        var rect = Optional(CGRect(origin: .zero, size: nsImg.size)),
        let cgImg = nsImg.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    return nil
  }
  return cgImg
}

func alphaBounds(_ cgImage: CGImage) -> CGRect? {
  let w = cgImage.width
  let h = cgImage.height
  let bytesPerRow = w * 4
  var raw = [UInt8](repeating: 0, count: h * bytesPerRow)
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  guard let ctx = CGContext(
    data: &raw,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }
  ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))

  var minX = w
  var maxX = -1
  var minY = h
  var maxY = -1
  for y in 0..<h {
    for x in 0..<w {
      let a = raw[(y * w + x) * 4 + 3]
      if a > 16 {
        if x < minX { minX = x }
        if x > maxX { maxX = x }
        if y < minY { minY = y }
        if y > maxY { maxY = y }
      }
    }
  }
  guard maxX >= minX, maxY >= minY else { return nil }
  return CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
}

func normalizeWithRect(
  _ cgImage: CGImage,
  cropRect: CGRect,
  targetSize: Int = 256,
  paddingBottom: CGFloat = 10,
  flipHorizontal: Bool = false
) -> Data? {
  guard let cropped = cgImage.cropping(to: cropRect) else { return nil }

  let canvasSize = CGFloat(targetSize)
  let paddingSide: CGFloat = 14
  let maxAvailW = canvasSize - paddingSide * 2
  let maxAvailH = canvasSize - paddingBottom - 14
  let scale = min(maxAvailW / CGFloat(cropped.width), maxAvailH / CGFloat(cropped.height))
  let drawW = CGFloat(cropped.width) * scale
  let drawH = CGFloat(cropped.height) * scale
  let drawX = (canvasSize - drawW) / 2.0
  let drawY = paddingBottom

  guard let outCtx = CGContext(
    data: nil,
    width: targetSize,
    height: targetSize,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }
  outCtx.interpolationQuality = .high
  if flipHorizontal {
    outCtx.translateBy(x: canvasSize, y: 0)
    outCtx.scaleBy(x: -1, y: 1)
  }
  outCtx.draw(cropped, in: CGRect(x: drawX, y: drawY, width: drawW, height: drawH))

  guard let finalCG = outCtx.makeImage() else { return nil }
  let rep = NSBitmapImageRep(cgImage: finalCG)
  return rep.representation(using: .png, properties: [:])
}

func findRawImage(stem: String) -> URL? {
  for ext in ["jpg", "jpeg", "png", "webp"] {
    let url = rawDir.appendingPathComponent("\(stem).\(ext)")
    if fileManager.fileExists(atPath: url.path) {
      return url
    }
  }
  return nil
}

let pairs: [(stems: [String], flip: Bool, paddingBottom: CGFloat)] = [
  (["idle_weak_1", "idle_weak_2"], false, 10),
  (["work_weak_1", "work_weak_2"], true, 10),
  (["idle_weak_drag"], false, 14),
  (["suit_weak_drag"], false, 14),
  (["suit_dead"], false, 10),
  (["suit_dead_dizzy"], false, 10),
  (["suit_dead_fall"], false, 10),
  (["suit_dead_getup"], false, 10),
]

let requestedStems = Set(CommandLine.arguments.dropFirst())
let activePairs = requestedStems.isEmpty
  ? pairs
  : pairs.filter { $0.stems.contains(where: { requestedStems.contains($0) }) }

for pair in activePairs {
  var cutImages: [(stem: String, img: CGImage, bounds: CGRect)] = []
  for stem in pair.stems {
    guard let url = findRawImage(stem: stem),
          let cgImg = loadCGImage(at: url) else {
      fputs("Missing or unreadable weak raw image for stem: \(stem) in \(rawDir.path)\n", stderr)
      exit(1)
    }
    let rawCut: CGImage?
    if stem == "suit_dead" {
      rawCut = cutoutWithInteriorHoleFill(cgImage: cgImg, preserveSoul: true)
    } else if stem == "suit_dead_dizzy" || stem == "suit_dead_fall" || stem == "suit_dead_getup" {
      rawCut = cutoutWithInteriorHoleFill(cgImage: cgImg, preserveSoul: false)
    } else {
      rawCut = visionCutout(cgImage: cgImg) ?? floodFillWhiteFallback(cgImage: cgImg)
    }
    guard let cut = rawCut,
          let b = alphaBounds(cut) else {
      fputs("Failed to cut out weak sprite: \(stem)\n", stderr)
      exit(1)
    }
    cutImages.append((stem, cut, b))
  }

  // Use a shared union bounding box (when dimensions match) so paired frames stay pixel-locked
  let baseW = cutImages[0].img.width
  let baseH = cutImages[0].img.height
  let allSameDim = cutImages.allSatisfy { $0.img.width == baseW && $0.img.height == baseH }
  var unionBounds = cutImages[0].bounds
  if allSameDim {
    for item in cutImages.dropFirst() {
      unionBounds = unionBounds.union(item.bounds)
    }
  }

  for item in cutImages {
    let cropRect = allSameDim ? unionBounds : item.bounds
    guard let pngData = normalizeWithRect(
      item.img,
      cropRect: cropRect,
      paddingBottom: pair.paddingBottom,
      flipHorizontal: pair.flip
    ) else {
      fputs("Failed to normalize weak sprite: \(item.stem)\n", stderr)
      exit(1)
    }
    let outName = "\(item.stem).png"
    try pngData.write(to: outDir.appendingPathComponent(outName))
    print("Weak cutout OK: \(outName)\(pair.flip ? " [flipped-right]" : "") (\(pngData.count / 1024) KiB)")
  }
}
