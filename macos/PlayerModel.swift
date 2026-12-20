import AVFoundation
import SwiftUI
import os

// During a scrub, currentTime() can still report the previous position.
// AVKit and the arrow-key handler use different seek overloads.
private final class TimedItem: AVPlayerItem {
    private let seeks = OSAllocatedUnfairLock(initialState: (serial: 0, target: CMTime.invalid))
    var seekState: (serial: Int, target: CMTime) { seeks.withLock { $0 } }

    private func track(_ time: CMTime, _ completion: (@Sendable (Bool) -> Void)?) -> @Sendable (Bool) -> Void {
        let serial = seeks.withLock { state in
            state.serial += 1
            state.target = time
            return state.serial
        }
        return { [seeks] finished in
            seeks.withLock { if $0.serial == serial { $0.target = .invalid } }
            completion?(finished)
        }
    }

    override func seek(to time: CMTime, completionHandler: (@Sendable (Bool) -> Void)? = nil) {
        super.seek(to: time, completionHandler: track(time, completionHandler))
    }

    override func seek(to time: CMTime, toleranceBefore before: CMTime, toleranceAfter after: CMTime,
                       completionHandler: (@Sendable (Bool) -> Void)? = nil) {
        super.seek(to: time, toleranceBefore: before, toleranceAfter: after, completionHandler: track(time, completionHandler))
    }
}

@MainActor @Observable final class PlayerModel {
    private(set) var player = AVPlayer()
    var keyword = ""
    var scope = "general"
    private(set) var genres: [String] = []
    private(set) var genre = ""
    var results: [Work] = []
    var page = 1
    var pages = 0
    var searching = false
    var catalogError = ""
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
    private var resumeObserver: NSKeyValueObservation?
    private var refreshing = false
    private var oldItemRejected = false
    private var refreshedAfterFailure = false
    private var pendingResume = CMTime.zero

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
            load(page: 1)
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

    func load(page target: Int) {
        searchTask?.cancel()
        searching = true
        catalogError = ""
        results = []
        page = target
        pages = 0
        searchTask = Task { [scope, term, genre] in
            guard !Task.isCancelled else { return }
            do {
                let catalog = try await Library.catalog(term, scope: scope, page: target, genre: genre)
                guard !Task.isCancelled else { return }
                results = catalog.items
                pages = catalog.pages
                if target == 1, genre.isEmpty { genres = catalog.genres }
            } catch {
                guard !Task.isCancelled else { return }
                catalogError = (error as? LibraryError)?.message ?? "暂时连不上线上剧库，请检查网络后刷新。"
            }
            searching = false
        }
    }

    private func clearPlayer() {
        playTask?.cancel()
        playTask = nil
        refreshing = false
        resumeObserver = nil
        status = nil
        player.replaceCurrentItem(with: nil)
    }

    func stop() {
        clearPlayer()
        selection = nil
        direct = nil
        playbackError = ""
        format = ""
        loading = false
        hasBackup = false
        number = 0
        line = 1
        backup = false
        refreshedAfterFailure = false
        pendingResume = .zero
    }

    func openDirect(_ url: URL) {
        stop()
        direct = url
        start(url)
    }

    func choose(_ work: Work, episode: Int? = nil, source: Int = 1, alternate: Bool = false) {
        let source = episode != 1 && work.lines?.indices.contains(source - 1) == true &&
            work.lines?[source - 1].firstOnly == true ? 1 : source
        let previous = selection
        let sameEpisode = previous?.id == work.id && number == episode
        let resume = sameEpisode ? resumePosition : .zero
        let switching = sameEpisode && source != line && player.currentItem?.status == .readyToPlay
        let previousRate = switching ? player.rate : nil
        let canSwitch = sameEpisode && hasBackup
        stop()
        pendingResume = resume
        selection = work
        loading = true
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
                start(stream.url, resume: resume, expiry: stream.expiresAt, rate: previousRate)
                hasBackup = alternate || stream.hasBackup == true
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

    func playbackFailed(_ item: AVPlayerItem, error: Error?, message: String) {
        guard item === player.currentItem else { return }
        loading = false
        guard let work = selection, direct == nil, number > 0 else {
            playbackError = message
            return
        }
        let rejected = [401, 403, 410]
        var needsRefresh = rejected.contains(item.errorLog()?.events.last?.errorStatusCode ?? 0)
        var cause = (error ?? item.error) as NSError?
        for _ in 0..<5 {
            guard let current = cause, !needsRefresh else { break }
            // When the first manifest fails, CoreMedia can have no error-log
            // event and report the HTTP status only in the underlying error.
            if current.domain == "CoreMediaErrorDomain",
               let description = current.userInfo["NSDescription"] as? String,
               rejected.contains(where: { description.contains("HTTP \($0):") }) {
                needsRefresh = true
                break
            }
            needsRefresh = current.userInfo.values.contains { value in
                guard let response = value as? HTTPURLResponse else { return false }
                return rejected.contains(response.statusCode)
            }
            cause = current.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        guard needsRefresh else { playbackError = message; return }
        if refreshing {
            oldItemRejected = true
            return
        }
        guard !refreshedAfterFailure else {
            playbackError = "重新取址后仍无法播放，请稍后重试或切换线路"
            return
        }
        // choose removes this item synchronously. A second notification from it
        // must not issue another request or overwrite the new playback state.
        choose(work, episode: number, source: line, alternate: backup)
        refreshedAfterFailure = true
    }

    private var resumePosition: CMTime {
        if let target = (player.currentItem as? TimedItem)?.seekState.target, target.isNumeric { return target }
        let time = player.currentTime()
        return time.isNumeric && (time.seconds > 0 || player.currentItem?.status == .readyToPlay)
            ? time : pendingResume
    }

    private func start(_ url: URL, resume: CMTime = .zero, expiry: Int64? = nil, rate: Float? = nil) {
        let item = expiry == nil ? AVPlayerItem(url: url) : TimedItem(url: url)
        player.replaceCurrentItem(with: item)
        observe(item, url: url, expiry: expiry)
        if resume.isNumeric && resume.seconds > 0 {
            player.seek(to: resume, toleranceBefore: .zero, toleranceAfter: .zero)
        }
        if let rate { player.rate = rate }
        else { player.play() }
    }

    private func observe(_ item: AVPlayerItem, url: URL, expiry: Int64?) {
        format = url.pathExtension.lowercased() == "m3u8" ? "HLS" : "MP4"
        loading = item.status == .unknown
        status = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            Task { @MainActor in
                guard let self, item === self.player.currentItem else { return }
                self.loading = item.status == .unknown
                if item.status == .failed {
                    self.playbackFailed(item, error: item.error, message: "本集加载失败，请重试或选择其他线路")
                }
            }
        }
        if let expiry, let item = item as? TimedItem {
            watchExpiry(Date(timeIntervalSince1970: Double(expiry) / 1000), item: item)
        }
    }

    private func watchExpiry(_ deadline: Date, item: TimedItem, atExpiry: Bool = false) {
        let remaining = max(0, deadline.timeIntervalSinceNow)
        // Leave at least 5s between renewals, or 2/3 of a very short lifetime.
        let lead = atExpiry ? 0 : min(15, max(remaining - 5, remaining / 3))
        playTask = Task { [weak self, weak item] in
            do { try await Task.sleep(for: .seconds(max(0, deadline.timeIntervalSinceNow - lead))) }
            catch { return }
            guard !Task.isCancelled, let self, let item, item === self.player.currentItem else { return }
            // A paused player only needs a new address when playback resumes.
            self.resumeObserver = self.player.observe(\.rate, options: [.initial, .new]) { [weak self, weak item] _, _ in
                Task { @MainActor in
                    guard let self, let item, item === self.player.currentItem,
                          self.resumeObserver != nil, self.player.rate != 0 else { return }
                    self.resumeObserver = nil
                    self.refresh(item, deadline: deadline, retryAtExpiry: !atExpiry && deadline.timeIntervalSinceNow > 0)
                }
            }
        }
    }

    private func refresh(_ item: TimedItem, deadline: Date, retryAtExpiry: Bool) {
        guard let work = selection, playbackError.isEmpty else { return }
        refreshing = true
        oldItemRejected = false
        playTask = Task {
            guard !Task.isCancelled, item === player.currentItem else { return }
            do {
                let stream = try await Library.play(work, number: number, line: line, backup: backup)
                guard !Task.isCancelled, item === player.currentItem else { return }
                let newDeadline = stream.expiresAt.map { Date(timeIntervalSince1970: Double($0) / 1000) }
                if let newDeadline, newDeadline <= deadline {
                    throw LibraryError(message: "供片接口未更新有效期，请稍后重试")
                }
                // Leave the working item attached until the replacement is usable.
                let nextItem = TimedItem(url: stream.url)
                let next = AVPlayer(playerItem: nextItem)
                next.isMuted = true
                try await prepare(next, item: nextItem, replacing: item, validUntil: newDeadline)
                guard !Task.isCancelled, item === player.currentItem else { return }
                if let newDeadline, newDeadline <= Date() {
                    throw LibraryError(message: "新播放地址已过期，请重试")
                }
                let rate = item.status == .failed ? 1 : player.rate
                pendingResume = resumePosition
                next.volume = player.volume
                next.isMuted = player.isMuted
                next.defaultRate = player.defaultRate
                player.pause()
                player = next
                playbackError = ""
                refreshedAfterFailure = oldItemRejected
                observe(nextItem, url: stream.url, expiry: stream.expiresAt)
                next.rate = rate
            } catch {
                guard !Task.isCancelled, item === player.currentItem else { return }
                if retryAtExpiry && !oldItemRejected && item.status != .failed {
                    // One final attempt at the actual deadline, no polling.
                    watchExpiry(deadline, item: item, atExpiry: true)
                } else {
                    player.pause()
                    loading = false
                    playbackError = (error as? LibraryError)?.message ?? "暂时取不到本集地址，请稍后重试"
                }
            }
            refreshing = false
        }
    }

    private func prepare(_ next: AVPlayer, item: TimedItem, replacing old: TimedItem, validUntil: Date?) async throws {
        var timeout = ContinuousClock.now + .seconds(10)
        var appliedSeek = -1
        while item.status != .failed && ContinuousClock.now < timeout {
            try Task.checkCancellation()
            if let validUntil, validUntil <= Date() {
                throw LibraryError(message: "新播放地址已过期，请重试")
            }
            // Once ready, waiting for mouse-up is not a network timeout.
            // Coalesce scrubs, then seek to the latest target on release.
            if item.status == .readyToPlay && NSApp?.isActive == true && NSEvent.pressedMouseButtons & 1 != 0 {
                let start = ContinuousClock.now
                try await Task.sleep(for: .milliseconds(40))
                timeout += start.duration(to: .now)
                continue
            }
            let serial = old.seekState.serial
            if appliedSeek != serial {
                appliedSeek = serial
                next.seek(to: resumePosition, toleranceBefore: .zero, toleranceAfter: .zero) { _ in }
            }
            if item.status == .readyToPlay && !item.seekState.target.isNumeric {
                // The old item can keep advancing during network preparation.
                let latest = resumePosition
                let delta = abs(next.currentTime().seconds - latest.seconds)
                if delta <= 0.15 && old.seekState.serial == appliedSeek { return }
                // Check the result of the catch-up seek before handing off.
                if delta > 0.15 { appliedSeek = -1 }
            }
            try await Task.sleep(for: .milliseconds(40))
        }
        throw LibraryError(message: "新播放地址加载失败，请稍后重试")
    }
}
