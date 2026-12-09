import AppKit
import CoreGraphics
import Foundation

let cwd = FileManager.default.currentDirectoryPath
let petDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")

struct ImageBuf {
  let width: Int
  let height: Int
  var data: [UInt8]
}

func loadRGBA(_ url: URL) -> ImageBuf {
  let nsImg = NSImage(contentsOf: url)!
  var rect = CGRect(origin: .zero, size: nsImg.size)
  let cg = nsImg.cgImage(forProposedRect: &rect, context: nil, hints: nil)!
  let w = cg.width
  let h = cg.height
  var bytes = [UInt8](repeating: 0, count: w * h * 4)
  let ctx = CGContext(
    data: &bytes,
    width: w,
    height: h,
    bitsPerComponent: 8,
    bytesPerRow: w * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
  return ImageBuf(width: w, height: h, data: bytes)
}

func saveRGBA(_ buf: ImageBuf, to url: URL) throws {
  var copy = buf.data
  let ctx = CGContext(
    data: &copy,
    width: buf.width,
    height: buf.height,
    bitsPerComponent: 8,
    bytesPerRow: buf.width * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  let cg = ctx.makeImage()!
  let rep = NSBitmapImageRep(cgImage: cg)
  let png = rep.representation(using: .png, properties: [:])!
  try png.write(to: url)
}

func makeCGImage(_ buf: ImageBuf) -> CGImage {
  var copy = buf.data
  let ctx = CGContext(
    data: &copy,
    width: buf.width,
    height: buf.height,
    bitsPerComponent: 8,
    bytesPerRow: buf.width * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  return ctx.makeImage()!
}

/// Executes CoreGraphics vector drawing using top-left coordinates `(x, y)` matching buffer row `y`.
func withTopLeftContext(_ buf: inout ImageBuf, _ body: (CGContext) -> Void) {
  let w = buf.width
  let h = buf.height
  buf.data.withUnsafeMutableBytes { raw in
    let ctx = CGContext(
      data: raw.baseAddress,
      width: w,
      height: h,
      bitsPerComponent: 8,
      bytesPerRow: w * 4,
      space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.interpolationQuality = .high
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)
    ctx.saveGState()
    ctx.translateBy(x: 0, y: CGFloat(h))
    ctx.scaleBy(x: 1, y: -1)
    body(ctx)
    ctx.restoreGState()
  }
}

/// Draws a full-canvas CGImage upright inside a top-left flipped CGContext.
func drawUpright(_ ctx: CGContext, image: CGImage, size: CGFloat = 256) {
  ctx.saveGState()
  ctx.translateBy(x: 0, y: size)
  ctx.scaleBy(x: 1, y: -1)
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
  ctx.restoreGState()
}

func smoothstep(_ edge0: Float, _ edge1: Float, _ x: Float) -> Float {
  let t = max(0, min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

func lerp(_ a: Float, _ b: Float, _ t: Float) -> Float {
  return a + (b - a) * t
}

/// Fills an elliptical feature region by interpolating clean yellow/red skin from its perimeter.
func healSkinEllipse(
  _ buf: inout ImageBuf,
  cx: Float,
  cy: Float,
  rx: Float,
  ry: Float,
  onlyNonSkin: Bool = false
) {
  let src = buf.data
  let w = buf.width
  let h = buf.height
  let x0 = max(1, Int(floor(cx - rx - 2)))
  let x1 = min(w - 2, Int(ceil(cx + rx + 2)))
  let y0 = max(1, Int(floor(cy - ry - 2)))
  let y1 = min(h - 2, Int(ceil(cy + ry + 2)))

  for y in y0...y1 {
    for x in x0...x1 {
      let dx = (Float(x) - cx) / rx
      let dy = (Float(y) - cy) / ry
      let d2 = dx * dx + dy * dy
      if d2 > 1.0 { continue }

      let idx = (y * w + x) * 4
      let a = Float(src[idx + 3])
      if a < 40 { continue }
      let r = Float(src[idx]), g = Float(src[idx + 1]), b = Float(src[idx + 2])

      if onlyNonSkin {
        let isGreen = g > r + 1 && g > b + 8
        let isDarkOrShadow = r < 165 || (r - g > 65 && g < 130)
        let isHighlight = r > 180 && g > 180 && b > 180
        if !isGreen && !isDarkOrShadow && !isHighlight { continue }
      }

      var sumR: Float = 0, sumG: Float = 0, sumB: Float = 0, totalW: Float = 0
      for deg in stride(from: 0, to: 360, by: 15) {
        let rad = Float(deg) * .pi / 180.0
        let sx = Int(round(cx + cos(rad) * (rx + 2.5)))
        let sy = Int(round(cy + sin(rad) * (ry + 2.5)))
        if sx >= 0 && sx < w && sy >= 0 && sy < h {
          let si = (sy * w + sx) * 4
          let sa = Float(src[si + 3])
          let sr = Float(src[si]), sg = Float(src[si + 1]), sb = Float(src[si + 2])
          let isSkin = sa > 180 && sr > 150 && (sr - sb > 60) && !(sg > sr + 2)
          if isSkin {
            let dist = hypot(Float(x - sx), Float(y - sy)) + 1.0
            let weight = 1.0 / (dist * dist)
            sumR += sr * weight
            sumG += sg * weight
            sumB += sb * weight
            totalW += weight
          }
        }
      }

      if totalW > 0 {
        let blend = onlyNonSkin ? 1.0 : smoothstep(1.0, 0.55, sqrt(d2))
        buf.data[idx] = UInt8(max(0, min(255, round(lerp(r, sumR / totalW, blend)))))
        buf.data[idx + 1] = UInt8(max(0, min(255, round(lerp(g, sumG / totalW, blend)))))
        buf.data[idx + 2] = UInt8(max(0, min(255, round(lerp(b, sumB / totalW, blend)))))
      }
    }
  }
}

/// Applies slanted half-lidded eyelid ONLY to eye pixels (never bleeding above onto the forehead).
func applyAngledEyelid(
  _ buf: inout ImageBuf,
  cx: Float,
  cy: Float,
  rx: Float,
  ry: Float,
  lidLineYAtCenter: Float,
  slopePerPx: Float
) {
  let src = buf.data
  let w = buf.width
  let h = buf.height
  let x0 = max(1, Int(floor(cx - rx - 1)))
  let x1 = min(w - 2, Int(ceil(cx + rx + 1)))
  let y0 = max(1, Int(floor(cy - ry - 1)))
  let y1 = min(h - 2, Int(ceil(cy + ry + 1)))

  // Sample skin color right above the eye for seamless 3D shading match
  var skinR: Float = 245, skinG: Float = 200, skinB: Float = 45
  var sCount: Float = 0, sR: Float = 0, sG: Float = 0, sB: Float = 0
  for sx in Int(cx - rx * 0.6)...Int(cx + rx * 0.6) {
    let sy = max(0, Int(round(cy - ry - 2.5)))
    let si = (sy * w + sx) * 4
    if src[si + 3] > 200 && Float(src[si]) > 140 && !(Float(src[si + 1]) > Float(src[si]) + 2) {
      sR += Float(src[si]); sG += Float(src[si + 1]); sB += Float(src[si + 2]); sCount += 1
    }
  }
  if sCount > 0 {
    skinR = (sR / sCount) * 0.96
    skinG = (sG / sCount) * 0.96
    skinB = (sB / sCount) * 0.96
  }

  for y in y0...y1 {
    for x in x0...x1 {
      let dx = (Float(x) - cx) / rx
      let dy = (Float(y) - cy) / ry
      if dx * dx + dy * dy > 1.05 { continue }

      let idx = (y * w + x) * 4
      if src[idx + 3] < 40 { continue }
      let r = Float(src[idx]), g = Float(src[idx + 1]), b = Float(src[idx + 2])
      let isEyePixel = (g > r + 1 && g > b + 8) || (r < 95 && g < 95 && b < 95) || (r > 170 && g > 170 && b > 170)
      if !isEyePixel { continue }

      let lidY = lidLineYAtCenter + (Float(x) - cx) * slopePerPx
      if Float(y) <= lidY + 0.8 {
        let edgeAlpha = Float(y) <= lidY ? 1.0 : max(0, 1.0 - (Float(y) - lidY) / 0.8)
        buf.data[idx] = UInt8(max(0, min(255, round(lerp(r, skinR, edgeAlpha)))))
        buf.data[idx + 1] = UInt8(max(0, min(255, round(lerp(g, skinG, edgeAlpha)))))
        buf.data[idx + 2] = UInt8(max(0, min(255, round(lerp(b, skinB, edgeAlpha)))))
      }
    }
  }
}

/// Applies 3D luminance-preserving crimson-vermilion head flush on yellow skin in [yFull...yFadeEnd].
func applyRedheadFlush(
  _ buf: inout ImageBuf,
  yFull: Float,
  yFadeEnd: Float,
  xBounds: ClosedRange<Int>
) {
  let w = buf.width
  let h = buf.height
  let maxY = min(h - 1, Int(ceil(yFadeEnd)))
  for y in 0...maxY {
    let vertT = 1.0 - smoothstep(yFull, yFadeEnd, Float(y))
    if vertT <= 0.001 { continue }
    for x in xBounds {
      let i = (y * w + x) * 4
      let a = Float(buf.data[i + 3])
      if a < 20 { continue }
      let af = a / 255.0
      let r = Float(buf.data[i]) / af
      let g = Float(buf.data[i + 1]) / af
      let b = Float(buf.data[i + 2]) / af

      let isYellowSkin = r > 135 && g > 85 && (r - b) > 58 && (g - b) > 35 && !(g > r + 2)
      if !isYellowSkin { continue }

      let luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
      let targetR = min(255.0, luma * 295.0 + 38.0)
      let targetG = max(14.0, luma * luma * 92.0 + 18.0)
      let targetB = max(10.0, luma * luma * 62.0 + 12.0)

      let strength = vertT * 0.90
      let nr = lerp(r, targetR, strength) * af
      let ng = lerp(g, targetG, strength) * af
      let nb = lerp(b, targetB, strength) * af

      buf.data[i] = UInt8(max(0, min(255, round(nr))))
      buf.data[i + 1] = UInt8(max(0, min(255, round(ng))))
      buf.data[i + 2] = UInt8(max(0, min(255, round(nb))))
    }
  }
}

// =========================================================================
// 1. idle_redhead.png (奶龙红温生气)
// =========================================================================
func makeIdleRedhead(base: ImageBuf) -> ImageBuf {
  var img = base
  applyRedheadFlush(&img, yFull: 54.0, yFadeEnd: 88.0, xBounds: 70...185)
  healSkinEllipse(&img, cx: 128.0, cy: 43.0, rx: 10.0, ry: 4.2)

  // Pixel-accurate angled upper eyelids clipped ONLY to eye pixels (no rectangles on forehead!)
  applyAngledEyelid(&img, cx: 115.5, cy: 31.0, rx: 7.5, ry: 6.5, lidLineYAtCenter: 28.0, slopePerPx: 0.36)
  applyAngledEyelid(&img, cx: 140.5, cy: 31.0, rx: 7.5, ry: 6.5, lidLineYAtCenter: 28.0, slopePerPx: -0.36)

  withTopLeftContext(&img) { ctx in
    // Crisp V-shaped furrowed angry brows hugging upper eyelids
    ctx.setStrokeColor(red: 0.24, green: 0.04, blue: 0.02, alpha: 1.0)
    ctx.setLineWidth(2.8)
    ctx.setLineCap(.round)
    ctx.beginPath()
    ctx.move(to: CGPoint(x: 107.5, y: 24.5))
    ctx.addLine(to: CGPoint(x: 122.5, y: 30.2))
    ctx.strokePath()

    ctx.beginPath()
    ctx.move(to: CGPoint(x: 148.5, y: 24.5))
    ctx.addLine(to: CGPoint(x: 133.5, y: 30.2))
    ctx.strokePath()

    // Gritted angry teeth
    let mouthRect = CGRect(x: 118.5, y: 40.5, width: 19.0, height: 6.2)
    let mouthPath = CGPath(roundedRect: mouthRect, cornerWidth: 2.5, cornerHeight: 2.5, transform: nil)
    ctx.setFillColor(red: 0.98, green: 0.96, blue: 0.94, alpha: 1.0)
    ctx.addPath(mouthPath); ctx.fillPath()
    ctx.addPath(mouthPath)
    ctx.setStrokeColor(red: 0.28, green: 0.04, blue: 0.02, alpha: 1.0)
    ctx.setLineWidth(1.5)
    ctx.strokePath()

    ctx.setLineWidth(0.9)
    for tx in [123.5, 128.0, 132.5] {
      ctx.beginPath()
      ctx.move(to: CGPoint(x: tx, y: 41.0))
      ctx.addLine(to: CGPoint(x: tx, y: 46.2))
      ctx.strokePath()
    }
  }
  return img
}

// =========================================================================
// 2 & 3. work_annoyed(_2) & work_redhead(_2)
// =========================================================================
func makeWorkAnnoyed(base: ImageBuf, dx: Float, dy: Float, redhead: Bool) -> ImageBuf {
  var img = base
  if redhead {
    applyRedheadFlush(&img, yFull: 52.0, yFadeEnd: 82.0, xBounds: 40...147)
  }

  // Smooth out whole polite smile + edge pixels cleanly
  healSkinEllipse(&img, cx: 115.5 + dx, cy: 58.0 + dy, rx: 14.0, ry: 6.5, onlyNonSkin: true)

  let nearX: Float = 98.5 + dx
  let nearY: Float = 41.5 + dy
  let farX: Float = 127.5 + dx
  let farY: Float = 41.5 + dy

  // Pixel-accurate half-lidded eyelids inside the eyes (zero forehead artifacts!)
  applyAngledEyelid(
    &img,
    cx: nearX,
    cy: nearY,
    rx: 9.2,
    ry: 9.2,
    lidLineYAtCenter: nearY - (redhead ? 1.2 : 1.8),
    slopePerPx: 0.30
  )
  applyAngledEyelid(
    &img,
    cx: farX,
    cy: farY,
    rx: 7.2,
    ry: 8.2,
    lidLineYAtCenter: farY - (redhead ? 1.2 : 1.8),
    slopePerPx: -0.28
  )

  withTopLeftContext(&img) { ctx in
    let nX = CGFloat(nearX), nY = CGFloat(nearY)
    let fX = CGFloat(farX), fY = CGFloat(farY)
    let cDx = CGFloat(dx), cDy = CGFloat(dy)

    // Crisp furrowed eyebrows sitting cleanly right along the half-lidded eye edge
    ctx.setStrokeColor(red: 0.24, green: 0.08, blue: 0.02, alpha: 1.0)
    ctx.setLineWidth(redhead ? 2.8 : 2.3)
    ctx.setLineCap(.round)

    ctx.beginPath()
    ctx.move(to: CGPoint(x: nX - 8.2, y: nY - 4.8))
    ctx.addLine(to: CGPoint(x: nX + 7.5, y: nY + 0.1))
    ctx.strokePath()

    ctx.beginPath()
    ctx.move(to: CGPoint(x: fX - 5.5, y: fY - 0.1))
    ctx.addLine(to: CGPoint(x: fX + 5.0, y: fY - 4.2))
    ctx.strokePath()

    if redhead {
      let mRect = CGRect(x: 109.0 + cDx, y: 55.2 + cDy, width: 15.0, height: 5.0)
      let mPath = CGPath(roundedRect: mRect, cornerWidth: 2.0, cornerHeight: 2.0, transform: nil)
      ctx.setFillColor(red: 0.98, green: 0.96, blue: 0.94, alpha: 1.0)
      ctx.addPath(mPath); ctx.fillPath()
      ctx.addPath(mPath)
      ctx.setStrokeColor(red: 0.28, green: 0.04, blue: 0.02, alpha: 1.0)
      ctx.setLineWidth(1.3)
      ctx.strokePath()

      ctx.setLineWidth(0.8)
      for tx in [113.0, 116.5, 120.0] {
        ctx.beginPath()
        ctx.move(to: CGPoint(x: tx + cDx, y: 55.6 + cDy))
        ctx.addLine(to: CGPoint(x: tx + cDx, y: 59.8 + cDy))
        ctx.strokePath()
      }
    } else {
      ctx.setStrokeColor(red: 0.25, green: 0.13, blue: 0.04, alpha: 1.0)
      ctx.setLineWidth(2.0)
      ctx.beginPath()
      ctx.move(to: CGPoint(x: 110.0 + cDx, y: 58.8 + cDy))
      ctx.addQuadCurve(
        to: CGPoint(x: 123.5 + cDx, y: 57.6 + cDy),
        control: CGPoint(x: 117.0 + cDx, y: 55.8 + cDy)
      )
      ctx.strokePath()
    }
  }
  return img
}

let idleStand = loadRGBA(petDir.appendingPathComponent("idle_stand.png"))
let work1 = loadRGBA(petDir.appendingPathComponent("work_type_1.png"))
let work2 = loadRGBA(petDir.appendingPathComponent("work_type_2.png"))

try saveRGBA(makeIdleRedhead(base: idleStand), to: petDir.appendingPathComponent("idle_redhead.png"))
try saveRGBA(makeWorkAnnoyed(base: work1, dx: 0, dy: 0, redhead: false), to: petDir.appendingPathComponent("work_annoyed.png"))
try saveRGBA(makeWorkAnnoyed(base: work2, dx: 2.0, dy: 1.5, redhead: false), to: petDir.appendingPathComponent("work_annoyed_2.png"))
try saveRGBA(makeWorkAnnoyed(base: work1, dx: 0, dy: 0, redhead: true), to: petDir.appendingPathComponent("work_redhead.png"))
try saveRGBA(makeWorkAnnoyed(base: work2, dx: 2.0, dy: 1.5, redhead: true), to: petDir.appendingPathComponent("work_redhead_2.png"))

print("Generated all 5 redhead/annoyed expression sprites successfully.")
