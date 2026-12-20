import AVFoundation
import SwiftUI

struct Release: Decodable {
    let tagName: String
    let draft, prerelease: Bool
    struct Asset: Decodable { let name: String }
    let assets: [Asset]

    static let downloads = URL(string: "https://github.com/guobo-player/guobo/releases/latest")!

    func upgrade(from current: String) -> Bool {
        func components(_ version: String) -> [Int]? {
            let parts = version.split(separator: ".", omittingEmptySubsequences: false)
            guard parts.count == 3, parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }) else { return nil }
            let values = parts.compactMap { Int($0) }
            return values.count == 3 ? values : nil
        }
        guard !draft, !prerelease, tagName.hasPrefix("v"),
              let installed = components(current), let released = components(String(tagName.dropFirst())),
              assets.contains(where: { $0.name == "guobo-macos-arm64.zip" || $0.name == "guobo-\(tagName)-macos-arm64.zip" }) else { return false }
        return installed.lexicographicallyPrecedes(released)
    }
}

@MainActor @Observable final class UpdateCheck {
    private(set) var checking = false
    var version: String?
    var message: String?
    var manual = false

    func check(manual: Bool = false) async {
        guard !checking, let current = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String else { return }
        let defaults = UserDefaults.standard
        let key = "lastReleaseCheck"
        let elapsed = Date().timeIntervalSince1970 - defaults.double(forKey: key)
        guard manual || !(0..<86400).contains(elapsed) else { return }
        let url = URL(string: "https://api.github.com/repos/guobo-player/guobo/releases/latest")!
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        request.httpShouldHandleCookies = false
        request.setValue("Guobo/\(current)", forHTTPHeaderField: "User-Agent")
        checking = true
        defer { checking = false }
        self.manual = manual
        if manual { message = nil }
        defaults.set(Date().timeIntervalSince1970, forKey: key)
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            guard manual || (defaults.object(forKey: "automaticallyCheckUpdates") as? Bool ?? true) else { return }
            let decoder = JSONDecoder()
            decoder.keyDecodingStrategy = .convertFromSnakeCase
            let release = try decoder.decode(Release.self, from: data)
            version = release.upgrade(from: current) ? release.tagName : nil
            if manual && version == nil { message = "当前版本 v\(current)，暂无可用更新" }
        } catch {
            if manual { message = "暂时无法检查更新，请稍后重试" }
        }
    }
}

struct UpdateNotice: View {
    let updates: UpdateCheck
    let player: AVPlayer
    @State private var paused = true

    var body: some View {
        Group {
            if let version = updates.version, paused || updates.manual {
                HStack {
                    Text("果播 \(version) 可用").font(.callout.bold())
                    Spacer()
                    Link("下载更新", destination: Release.downloads)
                    Button("稍后") { updates.version = nil }.buttonStyle(.plain)
                }
                .padding(10).background(.quaternary, in: RoundedRectangle(cornerRadius: 10))
            } else if let message = updates.message {
                HStack {
                    Text(message).font(.caption)
                    Spacer()
                    Button("关闭") { updates.message = nil }.buttonStyle(.plain)
                }
            } else {
                Color.clear.frame(height: 0)
            }
        }
        .onReceive(player.publisher(for: \.timeControlStatus)) { paused = $0 == .paused }
    }
}
