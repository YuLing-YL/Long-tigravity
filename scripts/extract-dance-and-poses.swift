import AppKit
import CoreImage
import Foundation
import Vision

let fm = FileManager.default
let cwd = fm.currentDirectoryPath
let outDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")
let danceShotsDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet-raw/dance")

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

func opaqueBounds(of cgImage: CGImage) -> (minX: Int, minY: Int, maxX: Int, maxY: Int)? {
  let w = cgImage.width
  let h = cgImage.height
  var raw = [UInt8](repeating: 0, count: w * h * 4)
  guard let ctx = CGContext(
    data: &raw,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: w * 4,
    space: CGColorSpaceCreateDeviceRGB(),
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
  return (minX, minY, maxX, maxY)
}

func renderNormalized(
  _ cgImage: CGImage,
  cropRect: CGRect,
  targetSize: Int,
  paddingSide: CGFloat,
  paddingBottom: CGFloat
) -> Data? {
  guard let cropped = cgImage.cropping(to: cropRect) else { return nil }
  let canvasSize = CGFloat(targetSize)
  let maxAvailW = canvasSize - paddingSide * 2
  let maxAvailH = canvasSize - paddingBottom - 12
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
  outCtx.draw(cropped, in: CGRect(x: drawX, y: drawY, width: drawW, height: drawH))

  guard let finalCG = outCtx.makeImage() else { return nil }
  let rep = NSBitmapImageRep(cgImage: finalCG)
  return rep.representation(using: .png, properties: [:])
}

// =========================================================================
// 1. Extract 6 dance frames with shared union bounding box (locked feet!)
// =========================================================================
let danceSources: [(shot: String, outName: String)] = [
  ("step_14_shot_1.png", "idle_dance_1.png"),
  ("step_10.png", "idle_dance_2.png"),
  ("step_14_shot_3.png", "idle_dance_3.png"),
  ("step_8.png", "idle_dance_4.png"),
  ("step_14.png", "idle_dance_5.png"),
  ("step_6.png", "idle_dance_6.png"),
]

var danceCutouts: [(outName: String, cg: CGImage)] = []
var uMinX = Int.max
var uMinY = Int.max
var uMaxX = -1
var uMaxY = -1

for item in danceSources {
  let srcURL = danceShotsDir.appendingPathComponent(item.shot)
  guard let fullCG = loadCGImage(at: srcURL) else {
    fputs("Missing dance screenshot: \(srcURL.path)\n", stderr)
    exit(1)
  }
  let w = CGFloat(fullCG.width)
  let h = CGFloat(fullCG.height)
  let crop = CGRect(
    x: floor(w * 0.46),
    y: floor(h * 0.09),
    width: ceil(w * 0.32),
    height: ceil(h * 0.57)
  )
  guard let canvas = fullCG.cropping(to: crop),
        let cut = visionCutout(cgImage: canvas) ?? floodFillWhiteFallback(cgImage: canvas),
        let bounds = opaqueBounds(of: cut) else {
    fputs("Failed Vision cutout on \(item.shot)\n", stderr)
    exit(1)
  }
  uMinX = min(uMinX, bounds.minX)
  uMinY = min(uMinY, bounds.minY)
  uMaxX = max(uMaxX, bounds.maxX)
  uMaxY = max(uMaxY, bounds.maxY)
  danceCutouts.append((item.outName, cut))
}

let sharedDanceRect = CGRect(
  x: uMinX,
  y: uMinY,
  width: uMaxX - uMinX + 1,
  height: uMaxY - uMinY + 1
)
print("Shared dance union bounds: \(sharedDanceRect)")

for entry in danceCutouts {
  guard let png = renderNormalized(
    entry.cg,
    cropRect: sharedDanceRect,
    targetSize: 224,
    paddingSide: 12,
    paddingBottom: 9
  ) else {
    fputs("Failed renderNormalized for \(entry.outName)\n", stderr)
    exit(1)
  }
  try png.write(to: outDir.appendingPathComponent(entry.outName))
  print("Extracted OK: \(entry.outName) (\(png.count / 1024) KiB)")
}

// =========================================================================
// 2. Extract uploaded passive poses (idle_zen.png & idle_arms.png)
// =========================================================================
let rawDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet-raw")
let passiveSources: [(path: String, outName: String, cropFn: (CGFloat, CGFloat) -> CGRect)] = [
  (
    rawDir.appendingPathComponent("zen_raw.jpg").path,
    "idle_zen.png",
    { w, h in CGRect(x: 0, y: floor(h * 0.03), width: floor(w * 0.98), height: floor(h * 0.95)) }
  ),
  (
    rawDir.appendingPathComponent("arms_raw.jpg").path,
    "idle_arms.png",
    { w, h in CGRect(x: 0, y: floor(h * 0.03), width: w, height: floor(h * 0.96)) }
  ),
]

for item in passiveSources {
  guard let cg = loadCGImage(at: URL(fileURLWithPath: item.path)) else {
    fputs("Missing passive pose image: \(item.path)\n", stderr)
    exit(1)
  }
  let rect = item.cropFn(CGFloat(cg.width), CGFloat(cg.height))
  guard let cropped = cg.cropping(to: rect),
        let cut = visionCutout(cgImage: cropped) ?? floodFillWhiteFallback(cgImage: cropped),
        let bounds = opaqueBounds(of: cut),
        let png = renderNormalized(
          cut,
          cropRect: CGRect(
            x: bounds.minX,
            y: bounds.minY,
            width: bounds.maxX - bounds.minX + 1,
            height: bounds.maxY - bounds.minY + 1
          ),
          targetSize: 256,
          paddingSide: 10,
          paddingBottom: 10
        ) else {
    fputs("Failed Vision cutout for \(item.outName)\n", stderr)
    exit(1)
  }
  try png.write(to: outDir.appendingPathComponent(item.outName))
  print("Extracted OK: \(item.outName) (\(png.count / 1024) KiB)")
}
