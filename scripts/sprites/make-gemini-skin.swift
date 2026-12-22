import AppKit
import CoreGraphics
import Foundation

let cwd = FileManager.default.currentDirectoryPath
let srcDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")
let dstDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet-gemini")

struct RGB {
  var r: Float
  var g: Float
  var b: Float
}

func clamp01(_ x: Float) -> Float {
  return max(0, min(1, x))
}

func smoothstep(_ edge0: Float, _ edge1: Float, _ x: Float) -> Float {
  let t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

func lerp(_ a: Float, _ b: Float, _ t: Float) -> Float {
  return a + (b - a) * t
}

func lerpRGB(_ a: RGB, _ b: RGB, _ t: Float) -> RGB {
  return RGB(r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t))
}

func rgbToHsv(_ r: Float, _ g: Float, _ b: Float) -> (h: Float, s: Float, v: Float) {
  let maxC = max(r, max(g, b))
  let minC = min(r, min(g, b))
  let delta = maxC - minC

  var h: Float = 0
  if delta > 0.0001 {
    if maxC == r {
      h = 60.0 * (((g - b) / delta).truncatingRemainder(dividingBy: 6.0))
    } else if maxC == g {
      h = 60.0 * (((b - r) / delta) + 2.0)
    } else {
      h = 60.0 * (((r - g) / delta) + 4.0)
    }
    if h < 0 { h += 360.0 }
  }
  let s: Float = maxC > 0.0001 ? delta / maxC : 0
  return (h, s, maxC)
}

// Gemini aurora gradient stops
let stops: [(t: Float, color: RGB)] = [
  (0.00, RGB(r: 0x38 / 255.0, g: 0xBD / 255.0, b: 0xF8 / 255.0)), // soft cyan highlight
  (0.28, RGB(r: 0x42 / 255.0, g: 0x85 / 255.0, b: 0xF4 / 255.0)), // Gemini blue
  (0.58, RGB(r: 0x8E / 255.0, g: 0x75 / 255.0, b: 0xFF / 255.0)), // Gemini indigo-violet
  (0.85, RGB(r: 0xE4 / 255.0, g: 0x6B / 255.0, b: 0x8F / 255.0)), // Gemini coral-pink
  (1.00, RGB(r: 0xF4 / 255.0, g: 0x72 / 255.0, b: 0xB6 / 255.0)), // neon pink-magenta
]

func sampleGeminiGradient(_ rawT: Float) -> RGB {
  let t = clamp01(rawT)
  for i in 0..<(stops.count - 1) {
    let a = stops[i]
    let b = stops[i + 1]
    if t <= b.t {
      let localT = (t - a.t) / max(0.0001, b.t - a.t)
      return lerpRGB(a.color, b.color, localT)
    }
  }
  return stops.last!.color
}

func redheadProtectionWeight(u: Float, v: Float, fileName: String) -> Float {
  if fileName.hasPrefix("work_redhead") {
    // Protect the entire angry red-heated head above the shirt collar
    return smoothstep(0.29, 0.34, v)
  }
  if fileName == "idle_redhead.png" {
    // Protect upper head region on casual angry sprite
    return smoothstep(0.23, 0.28, v)
  }
  return 1.0
}

func deskProtectionWeight(u: Float, v: Float, isWorkSprite: Bool) -> Float {
  guard isWorkSprite else { return 1.0 }
  // Wooden desk top region in work_* sprites: x in [0.39, 0.89], y in [0.555, 0.655]
  // Keep soft edges so hands typing just above the desk remain recolored.
  let edgeX = smoothstep(0.375, 0.40, u) * (1.0 - smoothstep(0.88, 0.905, u))
  let edgeY = smoothstep(0.548, 0.562, v) * (1.0 - smoothstep(0.642, 0.665, v))
  let insideDesk = edgeX * edgeY
  return 1.0 - insideDesk
}

func recolorImage(srcURL: URL, dstURL: URL) throws {
  let fileName = srcURL.lastPathComponent
  let isWorkSprite = fileName.hasPrefix("work_")

  guard let nsImg = NSImage(contentsOf: srcURL) else {
    throw NSError(domain: "GeminiSkin", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to load \(srcURL.path)"])
  }
  var rect = CGRect(origin: .zero, size: nsImg.size)
  guard let cg = nsImg.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    throw NSError(domain: "GeminiSkin", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to get CGImage for \(srcURL.path)"])
  }

  let w = cg.width
  let h = cg.height
  var bytes = [UInt8](repeating: 0, count: w * h * 4)
  let colorSpace = CGColorSpaceCreateDeviceRGB()
  let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue

  guard let ctx = CGContext(
    data: &bytes,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: w * 4,
    space: colorSpace,
    bitmapInfo: bitmapInfo
  ) else {
    throw NSError(domain: "GeminiSkin", code: 3, userInfo: [NSLocalizedDescriptionKey: "Failed to create CGContext"])
  }
  ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))

  for y in 0..<h {
    let v = Float(y) / Float(max(1, h - 1))
    for x in 0..<w {
      let idx = (y * w + x) * 4
      let aU8 = bytes[idx + 3]
      if aU8 == 0 { continue }

      let a = Float(aU8) / 255.0
      // Unpremultiply RGB
      let r = clamp01((Float(bytes[idx]) / 255.0) / a)
      let g = clamp01((Float(bytes[idx + 1]) / 255.0) / a)
      let b = clamp01((Float(bytes[idx + 2]) / 255.0) / a)

      let hsv = rgbToHsv(r, g, b)

      // Smooth hue mask targeting Nailong warm yellow/amber/olive-yellow skin (16°..70°)
      // Widened lower edge catches warm armpit/groin/toe shadows cleanly while excluding maroon tie (~340°..358°) and green eyes (>74°).
      let hueMask = smoothstep(14.0, 28.0, hsv.h) * (1.0 - smoothstep(59.0, 71.0, hsv.h))
      if hueMask <= 0.001 { continue }

      // Saturation mask keeps cream belly, pale weak/dead head, white shirt, grey suit, laptop, white desk legs untouched
      let satMask = smoothstep(0.21, 0.39, hsv.s)
      if satMask <= 0.001 { continue }

      let u = Float(x) / Float(max(1, w - 1))
      let deskMask = deskProtectionWeight(u: u, v: v, isWorkSprite: isWorkSprite)
      let redheadMask = redheadProtectionWeight(u: u, v: v, fileName: fileName)
      let mask = hueMask * satMask * deskMask * redheadMask
      if mask <= 0.001 { continue }

      let luma = 0.299 * r + 0.587 * g + 0.114 * b
      let gradT = clamp01(0.02 + 0.56 * u + 0.44 * v + 0.06 * sin(u * 4.2 - v * 2.8))
      let gradColor = sampleGeminiGradient(gradT)

      // Modulate Gemini aurora color by original luminance and contrast so 3D shading and dark hands/feet feel natural
      let gradLuma = max(0.18, 0.299 * gradColor.r + 0.587 * gradColor.g + 0.114 * gradColor.b)
      let darkFactor = smoothstep(0.12, 0.55, luma)
      let shadeScale = clamp01((luma / gradLuma) * lerp(0.84, 1.08, darkFactor))

      // Slightly push bright specular highlights toward airy cyan-white so 3D plastic sheen stays luminous
      let highlight = smoothstep(0.74, 0.96, luma) * 0.26
      let targetR = clamp01(lerp(gradColor.r * shadeScale, 0.94, highlight))
      let targetG = clamp01(lerp(gradColor.g * shadeScale, 0.96, highlight))
      let targetB = clamp01(lerp(gradColor.b * shadeScale, 1.00, highlight))

      // Keep slightly darker extremities (hands/feet) richly tinted in deep blue-violet instead of muddy brown
      let outR = clamp01(lerp(r, targetR, mask))
      let outG = clamp01(lerp(g, targetG, mask))
      let outB = clamp01(lerp(b, targetB, mask))

      bytes[idx] = UInt8(clamp01(outR * a) * 255.0 + 0.5)
      bytes[idx + 1] = UInt8(clamp01(outG * a) * 255.0 + 0.5)
      bytes[idx + 2] = UInt8(clamp01(outB * a) * 255.0 + 0.5)
    }
  }

  guard let outCtx = CGContext(
    data: &bytes,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: w * 4,
    space: colorSpace,
    bitmapInfo: bitmapInfo
  ), let outCG = outCtx.makeImage() else {
    throw NSError(domain: "GeminiSkin", code: 4, userInfo: [NSLocalizedDescriptionKey: "Failed to build output CGImage"])
  }

  let rep = NSBitmapImageRep(cgImage: outCG)
  guard let png = rep.representation(using: .png, properties: [:]) else {
    throw NSError(domain: "GeminiSkin", code: 5, userInfo: [NSLocalizedDescriptionKey: "Failed to encode PNG"])
  }
  try png.write(to: dstURL)
}

try FileManager.default.createDirectory(at: dstDir, withIntermediateDirectories: true)
let items = try FileManager.default.contentsOfDirectory(at: srcDir, includingPropertiesForKeys: nil)
  .filter { $0.pathExtension.lowercased() == "png" }
  .sorted { $0.lastPathComponent < $1.lastPathComponent }

for srcURL in items {
  let dstURL = dstDir.appendingPathComponent(srcURL.lastPathComponent)
  try recolorImage(srcURL: srcURL, dstURL: dstURL)
}
print("Generated \(items.count) Gemini aurora Nailong sprites in \(dstDir.path)")
