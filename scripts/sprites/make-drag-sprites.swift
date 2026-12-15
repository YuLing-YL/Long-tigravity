import AppKit
import CoreGraphics
import CoreImage
import Foundation
import Vision

let cwd = FileManager.default.currentDirectoryPath
let petDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")

func loadCGImage(at url: URL) -> CGImage? {
  guard let nsImg = NSImage(contentsOf: url),
        var rect = Optional(CGRect(origin: .zero, size: nsImg.size)),
        let cgImg = nsImg.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    return nil
  }
  return cgImg
}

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
      let filter = CIFilter(name: "CIBlendWithMask")
      filter?.setValue(origCI, forKey: kCIInputImageKey)
      filter?.setValue(CIImage.empty(), forKey: kCIInputBackgroundImageKey)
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

  func isNearWhite(_ x: Int, _ y: Int) -> Bool {
    let i = (y * w + x) * 4
    let r = Int(raw[i]), g = Int(raw[i + 1]), b = Int(raw[i + 2])
    let maxC = max(r, max(g, b))
    let minC = min(r, min(g, b))
    return r >= 225 && g >= 225 && b >= 225 && (maxC - minC) <= 22
  }

  var visited = [Bool](repeating: false, count: w * h)
  var queue = [(Int, Int)]()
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
    raw[idx] = 0; raw[idx + 1] = 0; raw[idx + 2] = 0; raw[idx + 3] = 0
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

func trimAndNormalize(
  _ cgImage: CGImage,
  targetSize: Int = 256,
  paddingSide: CGFloat = 14,
  paddingBottom: CGFloat = 14
) -> Data? {
  let w = cgImage.width
  let h = cgImage.height
  var raw = [UInt8](repeating: 0, count: w * h * 4)
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  guard let ctx = CGContext(
    data: &raw,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: w * 4,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }
  ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))

  var minX = w, maxX = -1, minY = h, maxY = -1
  for y in 0..<h {
    for x in 0..<w {
      if raw[(y * w + x) * 4 + 3] > 16 {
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
  outCtx.draw(cropped, in: CGRect(x: drawX, y: drawY, width: drawW, height: drawH))

  guard let finalCG = outCtx.makeImage() else { return nil }
  let rep = NSBitmapImageRep(cgImage: finalCG)
  return rep.representation(using: .png, properties: [:])
}

func extractDragSprite(sourcePath: String, outName: String) throws {
  let srcURL = URL(fileURLWithPath: sourcePath)
  guard let cg = loadCGImage(at: srcURL) else {
    fputs("Missing uploaded drag image at \(sourcePath)\n", stderr)
    exit(1)
  }
  let w = CGFloat(cg.width)
  let h = CGFloat(cg.height)
  // Center crop x: 20%..80%, y: 0%..96% to cleanly exclude bottom-right watermark
  let centerCrop = CGRect(
    x: floor(w * 0.20),
    y: 0,
    width: ceil(w * 0.60),
    height: ceil(h * 0.96)
  )
  guard let cropped = cg.cropping(to: centerCrop),
        let cut = visionCutout(cgImage: cropped) ?? floodFillWhiteFallback(cgImage: cropped),
        let png = trimAndNormalize(cut, targetSize: 256, paddingSide: 14, paddingBottom: 14) else {
    fputs("Failed Vision cutout for \(outName)\n", stderr)
    exit(1)
  }
  try png.write(to: petDir.appendingPathComponent(outName))
  print("Extracted OK: \(outName) (\(png.count / 1024) KiB)")
}

let rawDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet-raw")
let dragSources: [(sourcePath: String, outName: String)] = [
  (
    rawDir.appendingPathComponent("idle_drag_raw.jpg").path,
    "idle_drag.png"
  ),
  (
    rawDir.appendingPathComponent("suit_drag_raw.jpg").path,
    "suit_drag.png"
  ),
]

for item in dragSources {
  try extractDragSprite(sourcePath: item.sourcePath, outName: item.outName)
}
