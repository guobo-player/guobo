import AVFoundation
import SwiftUI

@MainActor @Observable final class PlayerModel {
    let player = AVPlayer()
    var keyword = ""
    var scope = "general"
    private(set) var genres: [String] = []
    private(set) var genre = ""
    var results: [Work] = []
    var page = 1
    var pages = 0
    var searching = false
    var catalogError = ""
    var searchNotice = ""
    var selection: Work?
    var number = 0
    var line = 1
    var backup = false
    var hasBackup = false
    var direct: URL?
    var format = ""
    var playbackError = ""
    var loading = false
    private var term = ""
    private var searchTask: Task<Void, Never>?
    private var playTask: Task<Void, Never>?
    private var status: NSKeyValueObservation?

    var episodes: [Episode] {
        guard let lines = selection?.lines, lines.indices.contains(line - 1) else { return [] }
        return lines[line - 1].episodes
    }

    func submit() {
        let input = keyword.trimmingCharacters(in: .whitespacesAndNewlines)
        if let url = Library.mediaURL(input) {
            keyword = ""
            openDirect(url)
        } else if input.contains("://") || input.count > 100 {
            catalogError = "请输入片名或完整的 MP4、M3U8 地址"
        } else {
            if term != input {
                genre = ""
                genres = []
            }
            term = input
            load(page: 1, record: !term.isEmpty)
        }
    }

    func switchScope(_ value: String) {
        if scope != value { stop() }
        scope = value
        keyword = ""
        term = ""
        genre = ""
        genres = []
        load(page: 1)
    }

    func selectGenre(_ value: String) {
        guard genre != value else { return }
        genre = value
        load(page: 1)
    }

    func load(page target: Int, record: Bool = false) {
        searchTask?.cancel()
        searching = true
        catalogError = ""
        searchNotice = ""
        results = []
        page = target
        pages = 0
        searchTask = Task { [scope, term, genre] in
            guard !Task.isCancelled else { return }
            if record {
                do { try await Library.record(term) }
                catch { if !Task.isCancelled { searchNotice = "本次搜索记录未保存" } }
            }
            guard !Task.isCancelled else { return }
            do {
                let catalog = try await Library.catalog(term, scope: scope, page: target, genre: genre)
                guard !Task.isCancelled else { return }
                results = catalog.items
                pages = catalog.pages
                if target == 1, genre.isEmpty { genres = catalog.genres }
            } catch {
                guard !Task.isCancelled else { return }
                catalogError = "暂时连不上剧库。仍可粘贴视频地址直接播放。"
            }
            searching = false
        }
    }

    func stop() {
        playTask?.cancel()
        status = nil
        player.replaceCurrentItem(with: nil)
        selection = nil
        direct = nil
        playbackError = ""
        format = ""
        loading = false
        hasBackup = false
        number = 0
        line = 1
        backup = false
    }

    func openDirect(_ url: URL) {
        stop()
        direct = url
        start(url)
    }

    func choose(_ work: Work, episode: Int? = nil, source: Int = 1, alternate: Bool = false) {
        let previous = selection
        let sameEpisode = previous?.id == work.id && number == episode
        let resume = sameEpisode ? player.currentTime() : .zero
        let canSwitch = sameEpisode && hasBackup
        stop()
        loading = true
        selection = work
        hasBackup = canSwitch
        line = source
        backup = alternate
        playTask = Task {
            do {
                let detail: Work
                if work.lines != nil { detail = work }
                else { detail = try await Library.detail(work.id, scope: work.scope) }
                guard !Task.isCancelled else { return }
                selection = detail
                guard let ep = episode ?? detail.first ?? episodes.first?.number,
                      episodes.contains(where: { $0.number == ep }) else {
                    throw LibraryError(message: "这条线路暂时没有该集")
                }
                number = ep
                let stream = try await Library.play(detail, number: ep, line: source, backup: alternate)
                guard !Task.isCancelled else { return }
                hasBackup = alternate || stream.hasBackup == true
                start(stream.url, resume: resume)
            } catch {
                guard !Task.isCancelled else { return }
                loading = false
                playbackError = (error as? LibraryError)?.message ?? "暂时取不到本集地址，请稍后重试"
            }
        }
    }

    func advanceAfterEnd(_ item: AVPlayerItem) {
        guard item === player.currentItem, direct == nil, let selection else { return }
        let episodes = self.episodes
        guard let index = episodes.firstIndex(where: { $0.number == number }), index + 1 < episodes.count else { return }
        // A backup URL is available per episode. Start the next one as in manual selection.
        choose(selection, episode: episodes[index + 1].number, source: line)
    }

    func retry() {
        if let direct { openDirect(direct) }
        else if let selection { choose(selection, episode: number > 0 ? number : nil, source: line, alternate: backup) }
    }

    private func start(_ url: URL, resume: CMTime = .zero) {
        format = url.pathExtension.lowercased() == "m3u8" ? "HLS" : "MP4"
        loading = true
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        status = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            Task { @MainActor in
                guard let self, item === self.player.currentItem else { return }
                self.loading = item.status == .unknown
                if item.status == .failed { self.playbackError = "本集加载失败，请重试或选择其他线路" }
            }
        }
        if resume.isNumeric && resume.seconds > 0 { player.seek(to: resume) }
        player.play()
    }
}
