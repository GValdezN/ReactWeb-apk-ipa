import Foundation

/// Decide qué archivo de `www` responde a cada ruta. No depende de UIKit: se puede probar en Linux.
struct SiteFiles {
    let root: URL

    struct Reply {
        let status: Int
        let headers: [String: String]
        let body: Data
    }

    func reply(path rawPath: String, range: String?, acceptsHTML: Bool) -> Reply {
        let path = rawPath.isEmpty ? "/" : rawPath
        guard !path.split(separator: "/").contains("..") else { return notFound }
        var candidates: [String] = []
        if !path.hasSuffix("/") { candidates.append(path) }
        candidates.append((path.hasSuffix("/") ? path : path + "/") + "index.html")
        if !path.hasSuffix("/") { candidates.append(path + ".html") }
        let leaf = path.split(separator: "/").last ?? ""
        // Rutas del enrutador del frontend, como /perfil/42.
        if acceptsHTML && !leaf.contains(".") { candidates.append("/index.html") }

        for candidate in candidates {
            let file = root.appendingPathComponent(String(candidate.dropFirst()))
            var isDirectory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory), !isDirectory.boolValue,
                  let data = try? Data(contentsOf: file, options: .mappedIfSafe) else { continue }
            return respond(data, type: Self.mimeType(file.pathExtension), range: range)
        }
        return notFound
    }

    private var notFound: Reply {
        Reply(status: 404, headers: ["Content-Type": "text/plain", "Content-Length": "0"], body: Data())
    }

    private func respond(_ data: Data, type: String, range: String?) -> Reply {
        var headers = ["Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-cache"]
        // El video y el audio de WKWebView piden el archivo por tramos.
        if let range, let bounds = Self.parse(range: range, size: data.count) {
            headers["Content-Range"] = "bytes \(bounds.lowerBound)-\(bounds.upperBound)/\(data.count)"
            headers["Content-Length"] = String(bounds.count)
            let start = data.startIndex + bounds.lowerBound
            return Reply(status: 206, headers: headers, body: data.subdata(in: start..<(start + bounds.count)))
        }
        headers["Content-Length"] = String(data.count)
        return Reply(status: 200, headers: headers, body: data)
    }

    static func parse(range: String, size: Int) -> ClosedRange<Int>? {
        guard size > 0, range.hasPrefix("bytes="), !range.contains(",") else { return nil }
        let parts = range.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        if parts[0].isEmpty {
            guard let tail = Int(parts[1]), tail > 0 else { return nil }
            return max(0, size - tail)...(size - 1)
        }
        guard let first = Int(parts[0]), first < size else { return nil }
        let last = min(Int(parts[1]) ?? (size - 1), size - 1)
        return first <= last ? first...last : nil
    }

    static func mimeType(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "map": return "application/json"
        case "webmanifest": return "application/manifest+json"
        case "wasm": return "application/wasm"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "avif": return "image/avif"
        case "ico": return "image/x-icon"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        case "mp4", "m4v": return "video/mp4"
        case "mov": return "video/quicktime"
        case "mp3": return "audio/mpeg"
        case "m4a": return "audio/mp4"
        case "wav": return "audio/wav"
        case "txt": return "text/plain; charset=utf-8"
        case "xml": return "application/xml"
        case "pdf": return "application/pdf"
        default: return "application/octet-stream"
        }
    }
}
