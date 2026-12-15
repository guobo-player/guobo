import AVFoundation
import CoreImage
import JavaScriptCore

// Only the reduced RGBA frame is shared with the bundled detector. Nothing is persisted.
final class FrameDetector {
    private let output = AVPlayerItemVideoOutput(pixelBufferAttributes: nil)
    private let renderer = CIContext(options: [.cacheIntermediates: false])
    private let space = CGColorSpaceCreateDeviceRGB()
    private let js: JSContext
    private let pixels: JSValue
    private let scan: JSValue
    private(set) var overlay: CGImage?
    typealias Brand = (rect: CGRect, opacity: Double, angle: Double, isIcon: Bool)
    private(set) var brands: [Brand] = []
    private(set) var picture: CGImage?

    init?(item: AVPlayerItem, script: URL) {
        guard let js = JSContext(), let source = try? String(contentsOf: script, encoding: .utf8) else { return nil }
        js.evaluateScript(source)
        guard let scan = js.evaluateScript("KuaiboMarks.scan"), !scan.isUndefined,
              let pixels = js.evaluateScript("new Uint8ClampedArray(320 * 180 * 4)") else { return nil }
        self.js = js
        self.pixels = pixels
        self.scan = scan
        item.add(output)
    }

    func marks(at time: CMTime) -> [CGRect]? {
        guard output.hasNewPixelBuffer(forItemTime: time),
              let frame = output.copyPixelBuffer(forItemTime: time, itemTimeForDisplay: nil) else { return nil }
        let image = CIImage(cvPixelBuffer: frame)
        let (w, h) = image.extent.width > image.extent.height ? (320, 180) : (180, 320)
        let scaled = image.transformed(by: CGAffineTransform(
            scaleX: CGFloat(w) / image.extent.width, y: CGFloat(h) / image.extent.height))
        guard let bytes = JSObjectGetTypedArrayBytesPtr(js.jsGlobalContextRef, pixels.jsValueRef, nil) else { return nil }
        renderer.render(scaled, toBitmap: bytes, rowBytes: w * 4,
                        bounds: CGRect(x: 0, y: 0, width: w, height: h), format: .RGBA8, colorSpace: space)
        guard let values = scan.call(withArguments: [pixels, w, h])?.toArray() as? [[Double]],
              values.allSatisfy({ $0.count == 7 }) else { return nil }
        let bounds = CGRect(x: 0, y: 0, width: w, height: h)
        // The displayed image and its masks must refer to the very same decoded frame.
        picture = renderer.createCGImage(image, from: image.extent)
        overlay = values.isEmpty ? nil : renderOverlay(scaled, bounds: bounds, marks: values)
        brands.removeAll(keepingCapacity: true)
        return values.map { row in
            let rect = CGRect(x: row[0], y: row[1], width: row[2], height: row[3])
            let logo = row[6] == 2 ? rect.insetBy(dx: rect.width * 0.16, dy: rect.height * 0.16) : rect
            if row[4] > 0 { brands.append((logo, row[4], -row[5] * .pi / 180, row[6] == 3)) }
            return rect
        }
    }

    // A transparent layer over the original video. Coordinates from the detector
    // are top-down. Core Image uses the lower left as its origin.
    private func renderOverlay(_ frame: CIImage, bounds: CGRect, marks: [[Double]]) -> CGImage? {
        let clear = CIImage(color: .clear).cropped(to: bounds)
        var result = clear
        // Fitted artwork already has a feathered patch in the shared pixel buffer.
        // Reacquire its pointer after calling into JavaScriptCore.
        if marks.contains(where: { $0[6] > 0 }),
           let bytes = JSObjectGetTypedArrayBytesPtr(js.jsGlobalContextRef, pixels.jsValueRef, nil) {
            let w = Int(bounds.width), h = Int(bounds.height)
            let data = Data(bytes: bytes, count: w * h * 4)
            if let provider = CGDataProvider(data: data as CFData),
               let patch = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32,
                                   bytesPerRow: w * 4, space: space,
                                   bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                   provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) {
                result = CIImage(cgImage: patch)
            }
        }
        for row in marks where row[6] == 0 {
            let box = CGRect(x: row[0] * bounds.width, y: (1 - row[1] - row[3]) * bounds.height,
                             width: row[2] * bounds.width, height: row[3] * bounds.height)
            guard box.width > 2, box.height > 2 else { continue }
            var mask = CIImage(color: .white).cropped(to: box.insetBy(dx: 1, dy: 1))
                .applyingGaussianBlur(sigma: 0.9).cropped(to: box)
            if row[5] != 0 {
                mask = mask.transformed(by: CGAffineTransform(translationX: box.midX, y: box.midY)
                    .rotated(by: -row[5] * .pi / 180).translatedBy(x: -box.midX, y: -box.midY))
            }
            let radius = max(3, min(10, box.height * 0.13))
            let soft = frame.clampedToExtent().applyingGaussianBlur(sigma: radius)
            let patch = soft.applyingFilter("CIBlendWithAlphaMask", parameters: [
                kCIInputBackgroundImageKey: clear, kCIInputMaskImageKey: mask
            ]).cropped(to: mask.extent.intersection(bounds))
            result = patch.composited(over: result)
        }
        return renderer.createCGImage(result, from: bounds)
    }
}
