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
}

struct Line: Decodable {
    let name: String
    let episodes: [Episode]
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
}

struct LibraryError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

enum Library {
    // A development endpoint only. No account database or provider keys in the client.
    static let base = URL(string: "http://127.0.0.1:5296/api/")!

    static func mediaURL(_ text: String) -> URL? {
        guard let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased()),
              url.host != nil, url.user == nil, url.password == nil,
              ["m3u8", "mp4"].contains(url.pathExtension.lowercased()) else { return nil }
        return url
    }

    private static func request<T: Decodable>(_ path: String, _ query: [String: String] = [:],
                                              body: [String: Any]? = nil) async throws -> T {
        let url = base.appendingPathComponent(path).appending(queryItems: query.map {
            URLQueryItem(name: $0.key, value: $0.value)
        })
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
        req.setValue("macos", forHTTPHeaderField: "X-Kuaibo-Client")
        if let body {
            req.httpMethod = "POST"
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        try Task.checkCancellation()
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let item = try? JSONDecoder().decode([String: String].self, from: data)
            throw LibraryError(message: item?["error"] ?? "剧库服务暂时不可用")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    static func catalog(_ keyword: String, scope: String, page: Int, genre: String = "") async throws -> Catalog {
        var query = ["q": keyword, "scope": scope, "page": String(page)]
        if !genre.isEmpty { query["genre"] = genre }
        return try await request("catalog", query)
    }

    static func record(_ keyword: String) async throws {
        struct Receipt: Decodable { let recent: [String] }
        let _: Receipt = try await request("searches", body: ["keyword": keyword])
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
}
