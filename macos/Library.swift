import Foundation

struct Work: Decodable, Identifiable {
    let id: String
    let title: String
    let remark: String
    let poster: String
    let category: String
    let scope: String
    let first: Int?
    let lines: [Line]?

    var coverURL: URL? {
        guard !poster.isEmpty else { return nil }
        #if LOCAL_LIBRARY
        return Library.base.appendingPathComponent("cover" + poster)
        #else
        return URL(string: "https://play.hggo.tv" + poster + "?w=320")
        #endif
    }
}

struct Line: Decodable {
    var key: String?
    let name: String
    let episodes: [Episode]
    var preferredKeys: [Int: String]?
    var firstOnly: Bool?

    func playbackKey(for number: Int) -> String? {
        preferredKeys?[number] ?? key
    }
}

struct Episode: Decodable {
    let number: Int
    let name: String
}

struct Catalog: Decodable {
    let items: [Work]
    let pages: Int
    let genres: [String]
}

struct Stream: Decodable {
    let url: URL
    let hasBackup: Bool?
    let expiresAt: Int64? // Unix milliseconds when supplied by Huangguo.
}

struct LibraryError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

enum Library {
    #if LOCAL_LIBRARY
    static let base = URL(string: "http://127.0.0.1:5296/api/")!
    #else
    static let base = URL(string: "https://hggo.tv/huangguo/api/")!
    #endif
    // Only this pair has been checked for matching cuts and episode numbering.
    private static let wolfFull = "180124"
    private static let wolfPreferred = "169057"

    static func mediaURL(_ text: String) -> URL? {
        guard let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased()),
              url.host?.isEmpty == false, url.user == nil, url.password == nil,
              ["m3u8", "mp4"].contains(url.pathExtension.lowercased()) else { return nil }
        return url
    }

    private static func request<T: Decodable>(_ path: String, _ query: [String: String] = [:],
                                              body: [String: Any]? = nil) async throws -> T {
        let url = base.appendingPathComponent(path).appending(queryItems: query.map {
            URLQueryItem(name: $0.key, value: $0.value)
        })
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
        req.httpShouldHandleCookies = false
        req.setValue("macos", forHTTPHeaderField: "X-Kuaibo-Client")
        if let body {
            req.httpMethod = "POST"
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return try await send(req)
    }

    private static let session = URLSession(configuration: .ephemeral)
    private struct Failure: Decodable { let error: String }

    private static func send<T: Decodable>(_ req: URLRequest) async throws -> T {
        let (data, response) = try await session.data(for: req)
        try Task.checkCancellation()
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status != 200 {
            let failure = try? JSONDecoder().decode(Failure.self, from: data)
            let reason = status == 429 ? "请求过于频繁，请稍后重试" : "剧库服务暂时不可用（\(status)）"
            throw LibraryError(message: failure?.error ?? reason)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    #if LOCAL_LIBRARY
    static func catalog(_ keyword: String, scope: String, page: Int, genre: String = "") async throws -> Catalog {
        var query = ["q": keyword, "scope": scope, "page": String(page)]
        if !genre.isEmpty { query["genre"] = genre }
        return try await request("catalog", query)
    }

    static func detail(_ id: String, scope: String) async throws -> Work {
        try await request("detail", ["id": id, "scope": scope])
    }

    static func play(_ work: Work, number: Int, line: Int = 1, backup: Bool = false) async throws -> Stream {
        let stream: Stream = try await request("playback", [
            "id": work.id, "scope": work.scope, "number": String(number), "line": String(line)
        ], body: ["backup": backup])
        guard mediaURL(stream.url.absoluteString) != nil else {
            throw LibraryError(message: "本集暂无可播地址")
        }
        return stream
    }
    #else
    // The public catalog uses numbers for main titles and string IDs for channels.
    private struct WorkID: Decodable {
        let value: String
        init(from decoder: Decoder) throws {
            let field = try decoder.singleValueContainer()
            if let number = try? field.decode(Int.self) { value = String(number) }
            else { value = try field.decode(String.self) }
        }
    }

    private struct Shelf: Decodable {
        let items: [Entry]
        let total: Int?
        let genres: [String]?
    }

    private struct Entry: Decodable {
        let id: WorkID
        let title: String
        let tags, types: [String]?
        let badge, kind, source, poster, episodeCover, horizontalCover: String?
        let count: Int?
        let numbers: [Int]?
        let kinds: [String: String]?
        let curated, complete, catalogOnly: Bool?
        struct FirstSource: Decodable { let key, label: String }
        let firstSources: [FirstSource]?

        func work(scope: String, detail: Bool, preferred: Line? = nil) -> Work? {
            let id = id.value
            guard catalogOnly != true, !title.isEmpty,
                  id.range(of: #"^(?:[1-9]\d{0,12}|video-[1-9]\d{0,7}|original-[a-z0-9][a-z0-9-]{0,79}|xjai9-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$"#,
                           options: .regularExpression) != nil else { return nil }
            var cover = [poster, episodeCover, horizontalCover].compactMap { $0 }.first {
                $0.range(of: #"^/(?:channel|catalog|curated|original)-covers/[A-Za-z0-9-]+(?:/(?:poster|episodeCover|horizontalCover))?$"#,
                         options: .regularExpression) != nil
            }
            // Reviewed previews may carry an external poster. Use the image service's ID lookup.
            if cover == nil, scope == "adult", source == "public", Int(id) != nil,
               types == ["preview"] || types == ["trailer"] {
                cover = "/catalog-covers/\(id)"
            }
            let available = (numbers ?? (0..<min(9999, max(0, count ?? 0))).map { $0 + 1 })
                .filter { (1...9999).contains($0) }
            guard !available.isEmpty else { return nil }
            let labels = ["preview": "首集试看", "trailer": "预告", "opening_clip": "片头", "short_film": "短片"]
            let label = types?.count == 1 ? labels[types?.first ?? ""] : nil
            let remark = badge ?? label ?? ((complete == true ? "全" : "已上线") + "\(available.count)集")
            var lines: [Line]?
            if detail {
                let episodes = available.map { number in
                    let type = kinds?[String(number)] ?? types?.first ?? ""
                    return Episode(number: number, name: "第\(number)集" + (labels[type].map { " · " + $0 } ?? ""))
                }
                if id == "4711" {
                    lines = [Line(key: "4711", name: "线路一", episodes: episodes),
                             Line(key: "3088", name: "线路二", episodes: episodes)]
                } else {
                    let key = curated == true ? "curated-" + id : (kind == "video" || Int(id) == nil ? id : "public-" + id)
                    if let preferred, let preferredKey = preferred.key {
                        let shared = Set(available).intersection(preferred.episodes.map(\.number))
                        let keys = Dictionary(uniqueKeysWithValues: shared.map { ($0, preferredKey) })
                        lines = [Line(key: key, name: "自动选版", episodes: episodes, preferredKeys: keys),
                                 Line(key: key, name: "只播完整版", episodes: episodes)]
                    } else {
                        lines = [Line(key: key, name: "主线路", episodes: episodes)]
                        if available.contains(1) {
                            for extra in firstSources ?? [] where extra.key.range(
                                of: #"^(?:public-[1-9]\d{0,12}|original-[a-z0-9-]{1,80}|video-[1-9]\d{0,7})$"#,
                                options: .regularExpression) != nil {
                                lines?.append(Line(key: extra.key, name: extra.label, episodes: episodes, firstOnly: true))
                            }
                        }
                    }
                }
            }
            return Work(id: id, title: title, remark: remark, poster: cover ?? "",
                        category: (tags ?? []).prefix(3).joined(separator: " · "), scope: scope,
                        first: available.first { kinds?[String($0)] == "episode" } ?? available.first,
                        lines: lines)
        }
    }

    static func catalog(_ keyword: String, scope: String, page: Int, genre: String = "") async throws -> Catalog {
        let limit = 24
        var query = ["scope": scope, "page": String(page), "limit": String(limit)]
        if !keyword.isEmpty { query["q"] = keyword }
        if !genre.isEmpty { query["genre"] = genre }
        let shelf: Shelf = try await request("catalog", query)
        guard let total = shelf.total, total >= 0 else { throw LibraryError(message: "剧库目录格式异常") }
        var items = shelf.items.compactMap { $0.work(scope: scope, detail: false) }
        if scope == "general", let index = items.firstIndex(where: { $0.id == wolfPreferred }) {
            if items.contains(where: { $0.id == wolfFull }) {
                items.remove(at: index)
            } else if let full = try? await detail(wolfPreferred, scope: scope), full.id == wolfFull {
                // The unfiltered catalog lists the complete edition on the first page.
                // A targeted search can instead match only the simplified title or ID.
                if keyword.isEmpty && genre.isEmpty && page > 1 {
                    items.remove(at: index)
                } else {
                    items[index] = full
                }
            }
        }
        return Catalog(items: items, pages: (total + limit - 1) / limit, genres: shelf.genres ?? [])
    }

    static func detail(_ id: String, scope: String) async throws -> Work {
        let pair = scope == "general" && (id == wolfFull || id == wolfPreferred)
        let ids = pair ? [wolfFull, wolfPreferred].joined(separator: ",") : id
        let shelf: Shelf = try await request("catalog", ["ids": ids, "scope": scope])
        if pair, let complete = shelf.items.first(where: { $0.id.value == wolfFull }),
           let other = shelf.items.first(where: { $0.id.value == wolfPreferred }),
           let preferred = other.work(scope: scope, detail: true)?.lines?.first,
           let work = complete.work(scope: scope, detail: true, preferred: preferred) {
            return work
        }
        guard let entry = shelf.items.first(where: { $0.id.value == id }), let work = entry.work(scope: scope, detail: true) else {
            throw LibraryError(message: "作品已下架或暂无可播放分集")
        }
        return work
    }

    static func play(_ work: Work, number: Int, line: Int = 1, backup: Bool = false) async throws -> Stream {
        guard let lines = work.lines, line > 0, line <= lines.count,
              lines[line - 1].episodes.contains(where: { $0.number == number }) else {
            throw LibraryError(message: "本集或线路暂不可用")
        }
        guard let key = (number != 1 && lines[line - 1].firstOnly == true ? lines[0] : lines[line - 1]).playbackKey(for: number) else {
            throw LibraryError(message: "该集暂无可用线路")
        }
        struct Playback: Decodable {
            let url: URL?
            let expiresAt: Int64?
            let hasBackup, previewOnly: Bool?
        }
        let result: Playback = try await request("playback/\(key)/\(number)", body: ["allowCharge": false, "backup": backup])
        guard result.previewOnly != true, let url = result.url, url.scheme == "https",
              url.user == nil, url.password == nil else {
            throw LibraryError(message: "本集暂无可播放的正片")
        }
        let stream = Stream(url: url, hasBackup: result.hasBackup, expiresAt: result.expiresAt)
        if let expiry = stream.expiresAt, Double(expiry) <= Date().timeIntervalSince1970 * 1000 {
            throw LibraryError(message: "供片接口返回的播放地址已过期，请重试")
        }
        guard mediaURL(stream.url.absoluteString) != nil else {
            throw LibraryError(message: "本集暂无可播地址")
        }
        return stream
    }
    #endif
}
