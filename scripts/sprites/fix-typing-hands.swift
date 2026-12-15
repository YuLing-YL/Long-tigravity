import AppKit
import CoreGraphics
import Foundation

let cwd = FileManager.default.currentDirectoryPath
let petDir = URL(fileURLWithPath: cwd).appendingPathComponent("src/hud/pet")

func loadRGBA(_ url: URL) -> (width: Int, height: Int, data: [UInt8]) {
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
  return (w, h, bytes)
}

func saveRGBA(_ data: [UInt8], width: Int, height: Int, to url: URL) throws {
  var copy = data
  let ctx = CGContext(
    data: &copy,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: width * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  let cg = ctx.makeImage()!
  let rep = NSBitmapImageRep(cgImage: cg)
  let png = rep.representation(using: .png, properties: [:])!
  try png.write(to: url)
}

func makeCGImage(_ data: [UInt8], width: Int, height: Int) -> CGImage {
  var copy = data
  let ctx = CGContext(
    data: &copy,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: width * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  return ctx.makeImage()!
}

// Compute the foreground silver laptop lid mask for y in 90...145
func buildLaptopMask(width: Int, height: Int, pixels: [UInt8]) -> [Bool] {
  var mask = [Bool](repeating: false, count: width * height)
  for y in 90...145 {
    let lidLeftApprox = Int(round(177.0 - Float(y - 92) * 0.43))
    var startX = lidLeftApprox
    for x in max(148, lidLeftApprox - 2)...min(220, lidLeftApprox + 4) {
      let i = (y * width + x) * 4
      let a = pixels[i + 3]
      let r = Float(pixels[i])
      let g = Float(pixels[i + 1])
      let b = Float(pixels[i + 2])
      let isSilver = a > 120 && r > 125 && abs(r - g) < 16 && abs(g - b) < 16
      if isSilver {
        startX = x
        break
      }
    }
    for x in startX..<width {
      let i = (y * width + x) * 4
      if pixels[i + 3] > 20 {
        mask[y * width + x] = true
      }
    }
  }
  return mask
}

// Extract ONLY the olive-brown far hand + white cuff pixels from work_type_1 (no dark suit box!)
func extractOliveHandPatch(
  width: Int,
  height: Int,
  pixels: [UInt8],
  laptopMask: [Bool]
) -> [UInt8] {
  var patch = [UInt8](repeating: 0, count: width * height * 4)
  for y in 103...121 {
    for x in 149...173 {
      let p = y * width + x
      if laptopMask[p] { continue }
      let i = p * 4
      let a = Float(pixels[i + 3])
      if a < 20 { continue }
      let r = Float(pixels[i])
      let g = Float(pixels[i + 1])
      let b = Float(pixels[i + 2])

      let isOlive = (r - b) > 18 && r > 45
      let isCuff = r > 155 && g > 155 && b > 155 && x >= 150 && x <= 162 && y >= 106 && y <= 117
      // Include dark sleeve rim immediately hugging the cuff/hand on x=150..168, y=104..119
      let isArmTip = x >= 152 && y >= 105 && y <= 118
      if isOlive || isCuff || isArmTip {
        patch[i] = pixels[i]
        patch[i + 1] = pixels[i + 1]
        patch[i + 2] = pixels[i + 2]
        patch[i + 3] = pixels[i + 3]
      }
    }
  }
  return patch
}

let w1URL = petDir.appendingPathComponent("work_type_1.png")
let w2URL = petDir.appendingPathComponent("work_type_2.png")

let w1 = loadRGBA(w1URL)
let w2 = loadRGBA(w2URL)
let width = w1.width
let height = w1.height

let laptopMask1 = buildLaptopMask(width: width, height: height, pixels: w1.data)
let laptopMask2 = buildLaptopMask(width: width, height: height, pixels: w2.data)

let handPatch = extractOliveHandPatch(
  width: width,
  height: height,
  pixels: w1.data,
  laptopMask: laptopMask1
)
let handPatchCG = makeCGImage(handPatch, width: width, height: height)

// Modify ONLY work_type_2.png so the far hand drops onto the keyboard (work_type_1 stays crisp poised!)
var newW2 = w2.data

// 1. Cleanly restore torso silhouette from w1 (y=90..104) and clear raised arm beyond torso edge
for y in 90...128 {
  let torsoEdgeX = Int(round(147.0 + Float(y - 90) * 0.14))
  for x in 145..<width {
    let p = y * width + x
    if laptopMask2[p] { continue }
    let i = p * 4
    if y <= 104 && x <= torsoEdgeX {
      newW2[i] = w1.data[i]
      newW2[i + 1] = w1.data[i + 1]
      newW2[i + 2] = w1.data[i + 2]
      newW2[i + 3] = w1.data[i + 3]
    } else if x > torsoEdgeX {
      newW2[i] = 0
      newW2[i + 1] = 0
      newW2[i + 2] = 0
      newW2[i + 3] = 0
    }
  }
}

// 2. Draw the extracted olive-brown far hand (including its real shaded sleeve cuff)
//    emerging cleanly from behind the torso down onto the keyboard (dy = +18px)
let ctx = CGContext(
  data: &newW2,
  width: width,
  height: height,
  bitsPerComponent: 8,
  bytesPerRow: width * 4,
  space: CGColorSpaceCreateDeviceRGB(),
  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
)!
ctx.interpolationQuality = .high
ctx.saveGState()
let pivotX: CGFloat = 156
let pivotY: CGFloat = CGFloat(height) - 112
ctx.translateBy(x: pivotX - 4, y: pivotY - 18)
ctx.rotate(by: -13.0 * .pi / 180.0)
ctx.translateBy(x: -pivotX, y: -pivotY)
ctx.draw(handPatchCG, in: CGRect(x: 0, y: 0, width: width, height: height))
ctx.restoreGState()

// 4. Restore foreground silver laptop lid pixels cleanly on top
for y in 0..<height {
  for x in 0..<width {
    let p = y * width + x
    if laptopMask2[p] {
      let i = p * 4
      newW2[i] = w2.data[i]
      newW2[i + 1] = w2.data[i + 1]
      newW2[i + 2] = w2.data[i + 2]
      newW2[i + 3] = w2.data[i + 3]
    }
  }
}

try saveRGBA(newW2, width: width, height: height, to: w2URL)
print("Updated work_type_2.png cleanly (far hand pressed onto keyboard)")
