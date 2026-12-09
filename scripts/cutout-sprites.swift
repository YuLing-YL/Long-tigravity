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

    let neighbors = [(cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)]
    for (nx, ny) in neighbors {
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

func trimAndNormalize(_ cgImage: CGImage, targetSize: Int = 256, flipHorizontal: Bool = false) -> Data? {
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
  let cropRect = CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
  guard let cropped = cgImage.cropping(to: cropRect) else { return nil }

  let canvasSize = CGFloat(targetSize)
  let paddingSide: CGFloat = 14
  let paddingBottom: CGFloat = 10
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
    space: colorSpace,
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

func loadCGImage(at url: URL) -> CGImage? {
  guard let nsImg = NSImage(contentsOf: url),
        var rect = Optional(CGRect(origin: .zero, size: nsImg.size)),
        let cgImg = nsImg.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    return nil
  }
  return cgImg
}

let files = (try? fileManager.contentsOfDirectory(at: rawDir, includingPropertiesForKeys: nil)) ?? []
let imageFiles = files.filter {
  let ext = $0.pathExtension.lowercased()
  let stem = $0.deletingPathExtension().lastPathComponent
  return ["png", "jpg", "jpeg", "webp"].contains(ext) && !stem.hasSuffix("_raw") && !stem.hasSuffix("_sheet")
}.sorted { $0.lastPathComponent < $1.lastPathComponent }

if imageFiles.isEmpty {
  fputs("No input images in \(rawDir.path)\n", stderr)
  exit(1)
}

for url in imageFiles {
  guard let cgImg = loadCGImage(at: url) else {
    fputs("Skipping unreadable image: \(url.lastPathComponent)\n", stderr)
    continue
  }
  let baseName = url.deletingPathExtension().lastPathComponent
  let flip = baseName.hasPrefix("work_")
  let cut = visionCutout(cgImage: cgImg) ?? floodFillWhiteFallback(cgImage: cgImg)
  guard let cutImg = cut, let outData = trimAndNormalize(cutImg, flipHorizontal: flip) else {
    fputs("Failed to process: \(url.lastPathComponent)\n", stderr)
    exit(1)
  }
  let outName = baseName + ".png"
  let dest = outDir.appendingPathComponent(outName)
  try outData.write(to: dest)
  print("Cutout OK: \(outName)\(flip ? " [flipped-right]" : "") (\(outData.count / 1024) KiB)")
}

// Extract side-profile poses from the consolidated turnaround sheets if present
let sheetExtractions: [(sourcePath: String, outName: String)] = [
  (
    rawDir.appendingPathComponent("casual_sheet.jpg").path,
    "idle_side.png"
  ),
  (
    rawDir.appendingPathComponent("suit_sheet.jpg").path,
    "suit_side.png"
  ),
]

for item in sheetExtractions {
  let srcUrl = URL(fileURLWithPath: item.sourcePath)
  guard fileManager.fileExists(atPath: srcUrl.path),
        let sheetCG = loadCGImage(at: srcUrl) else {
    continue
  }
  let w = CGFloat(sheetCG.width)
  let h = CGFloat(sheetCG.height)
  let cropRect = CGRect(
    x: floor(w * 0.56),
    y: floor(h * 0.08),
    width: ceil(w * 0.195),
    height: ceil(h * 0.87)
  )
  guard let sliced = sheetCG.cropping(to: cropRect) else { continue }
  let cut = visionCutout(cgImage: sliced) ?? floodFillWhiteFallback(cgImage: sliced)
  guard let cutImg = cut, let outData = trimAndNormalize(cutImg, flipHorizontal: true) else {
    fputs("Failed to extract side sprite: \(item.outName)\n", stderr)
    exit(1)
  }
  let dest = outDir.appendingPathComponent(item.outName)
  try outData.write(to: dest)
  print("Extracted OK: \(item.outName) [flipped-right] (\(outData.count / 1024) KiB)")
}
