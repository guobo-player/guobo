import AVFoundation
import Foundation

// Explicit playback test. It never prints the playback address or writes decoded frames.
@main struct Smoke {
    @MainActor static func main() async {
        do {
            let args = CommandLine.arguments
            guard args.count >= 5, let number = Int(args[4]) else {
                throw LibraryError(message: "用法 Smoke 检测脚本 分区 作品编号 集号 [--seek]")
            }
            let work = try await Library.detail(args[3], scope: args[2])
            let catalog = try await Library.catalog(work.id, scope: work.scope, page: 1)
            guard catalog.items.contains(where: { $0.id == work.id }),
                  work.lines?.first?.episodes.contains(where: { $0.number == number }) == true else {
                throw LibraryError(message: "搜索或选集失败")
            }
            let stream = try await Library.play(work, number: number)
            let item = AVPlayerItem(url: stream.url)
            guard let detector = FrameDetector(item: item, script: URL(fileURLWithPath: args[1])) else {
                throw LibraryError(message: "检测脚本加载失败")
            }
            let player = AVPlayer(playerItem: item)
            player.isMuted = true
            player.play()
            defer { player.pause() }
            let start = Date()
            var frames = 0, maxMarks = 0
            while player.currentTime().seconds < 15 {
                guard item.status != .failed, Date().timeIntervalSince(start) < 45 else {
                    let code = (item.error as NSError?)?.code ?? 0
                    throw LibraryError(message: "播放未达 15 秒，进度 \(player.currentTime().seconds)，错误码 \(code)")
                }
                if let marks = detector.marks(at: player.currentTime()) {
                    frames += 1
                    maxMarks = max(maxMarks, marks.count)
                }
                try await Task.sleep(for: .milliseconds(110))
            }
            player.pause()
            print(stream.url.pathExtension, "第\(number)集", "秒数", player.currentTime().seconds,
                  "可读帧", frames, "最多遮罩", maxMarks)
            guard frames > 0 else { throw LibraryError(message: "未读到视频画面") }
            if args.dropFirst(5).contains("--seek") {
                // Start paused, then jump back while still playing.
                for step in [5.0, -5.0] {
                    let target = player.currentTime().seconds + step
                    skipAndPlay(player, by: step)
                    let deadline = Date().addingTimeInterval(12)
                    while abs(player.currentTime().seconds - target) > 1 || player.timeControlStatus != .playing {
                        guard Date() < deadline else { throw LibraryError(message: "跳转后没有继续播放") }
                        try await Task.sleep(for: .milliseconds(100))
                    }
                    let position = player.currentTime().seconds
                    try await Task.sleep(for: .milliseconds(500))
                    guard player.currentTime().seconds > position + 0.2 else {
                        throw LibraryError(message: "跳转后播放进度停住")
                    }
                    print("跳转", step, "秒，继续播放至", player.currentTime().seconds)
                }
                player.pause()
            }
        } catch {
            print("测试未通过", (error as? LibraryError)?.message ?? String((error as NSError).code))
            exit(1)
        }
    }
}
