import AVKit
import SwiftUI

// AVPlayerView normally steps one frame and pauses on plain arrow keys.
@MainActor func skipAndPlay(_ player: AVPlayer, by seconds: Double) {
    guard let item = player.currentItem, item.status == .readyToPlay else { return }
    let now = player.currentTime().seconds
    guard now.isFinite else { return }
    let end = item.duration.seconds
    let target = max(0, min(now + seconds, end.isFinite ? end : .infinity))
    player.seek(to: CMTime(seconds: target, preferredTimescale: 600),
                toleranceBefore: .zero, toleranceAfter: .zero)
    if player.rate == 0 { player.play() }
}

private final class MaskLayer: NSView {
    var image: CGImage? { didSet { needsDisplay = true } }
    var picture: CGImage?
    var brands: [FrameDetector.Brand] = []
    private let appIcon = Bundle.main.url(forResource: "kuaibo", withExtension: "png")
        .flatMap { NSImage(contentsOf: $0) }
    private let wordmark = Bundle.main.url(forResource: "kuaibo-drama", withExtension: "png")
        .flatMap { NSImage(contentsOf: $0) }
    weak var playerView: AVPlayerView?

    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func draw(_ dirtyRect: NSRect) {
        guard let view = playerView, let context = NSGraphicsContext.current?.cgContext else { return }
        context.clear(bounds)
        let video = convert(view.videoBounds, from: view)
        guard !video.isEmpty else { return }
        if let picture { context.draw(picture, in: video) }
        guard let image else { return }
        context.draw(image, in: video)
        // Draw at display resolution, independently of the reduced analysis frame.
        context.clip(to: video)
        for (rect, alpha, angle, isIcon) in brands {
            guard let logo = isIcon ? appIcon : wordmark else { continue }
            let scale = 0.74 * min(rect.width * video.width / logo.size.width,
                                   rect.height * video.height / logo.size.height)
            let w = logo.size.width * scale, h = logo.size.height * scale
            context.saveGState()
            context.translateBy(x: video.minX + rect.midX * video.width,
                                y: video.maxY - rect.midY * video.height)
            context.rotate(by: angle)
            logo.draw(in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h), from: .zero,
                          operation: .sourceOver, fraction: alpha)
            context.restoreGState()
        }
    }
}

struct Video: NSViewRepresentable {
    let player: AVPlayer

    @MainActor final class Coordinator: NSObject {
        fileprivate let overlay = MaskLayer()
        fileprivate var displayLink: CADisplayLink?
        fileprivate var arrowKeys: Any?
        fileprivate weak var current: AVPlayerItem?
        fileprivate var detector: FrameDetector?

        @objc func refresh() {
            if let view = overlay.playerView { update(view) }
        }

        func update(_ view: AVPlayerView) {
            guard let player = view.player else { return }
            if current !== player.currentItem {
                current = player.currentItem
                detector = nil
                overlay.picture = nil
                overlay.image = nil
                if let current, let script = Bundle.main.url(forResource: "marks", withExtension: "js") {
                    detector = FrameDetector(item: current, script: script)
                }
            }
            if let detector, detector.marks(at: player.currentTime()) != nil {
                overlay.brands = detector.brands
                overlay.picture = detector.picture
                overlay.image = detector.overlay
            }
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.controlsStyle = .floating
        view.showsFullScreenToggleButton = true
        view.player = player
        let coordinator = context.coordinator
        coordinator.arrowKeys = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak view] event in
            guard event.keyCode == 123 || event.keyCode == 124,
                  event.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty,
                  let view, let window = event.window,
                  window === view.window || window === view.contentOverlayView?.window,
                  window.attachedSheet == nil, !(window.firstResponder is NSTextView),
                  let player = view.player, player.currentItem != nil else { return event }
            skipAndPlay(player, by: event.keyCode == 123 ? -5 : 5)
            return nil
        }
        if let content = view.contentOverlayView {
            let overlay = coordinator.overlay
            overlay.playerView = view
            overlay.frame = content.bounds
            overlay.autoresizingMask = [.width, .height]
            overlay.layerContentsRedrawPolicy = .duringViewResize
            content.addSubview(overlay)
        }
        let link = view.displayLink(target: coordinator, selector: #selector(Coordinator.refresh))
        coordinator.displayLink = link
        link.add(to: .main, forMode: .common)
        return view
    }

    func updateNSView(_ view: AVPlayerView, context: Context) {
        context.coordinator.update(view)
    }

    static func dismantleNSView(_ view: AVPlayerView, coordinator: Coordinator) {
        coordinator.displayLink?.invalidate()
        if let keys = coordinator.arrowKeys { NSEvent.removeMonitor(keys) }
        view.player = nil
    }
}
