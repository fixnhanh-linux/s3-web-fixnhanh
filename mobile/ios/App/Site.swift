import Foundation

/// Địa chỉ trang mà app mở. HTTP chỉ dùng được trong mạng nội bộ, ngoài Internet phải là HTTPS.
enum Site {
    static var saved: String {
        get { UserDefaults.standard.string(forKey: "server") ?? clean(Bundle.main.object(forInfoDictionaryKey: "ServerURL") as? String ?? "") ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: "server") }
    }

    static func clean(_ text: String) -> String? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return nil }
        if !t.contains("://") { t = (isLocal(URLComponents(string: "http://" + t)?.host) ? "http://" : "https://") + t }
        guard let u = URLComponents(string: t), let host = u.host?.lowercased(), !host.isEmpty, u.user == nil, u.password == nil else { return nil }
        let scheme = u.scheme?.lowercased() ?? ""
        guard scheme == "https" || (scheme == "http" && isLocal(host)) else { return nil }
        return scheme + "://" + host + (u.port.map { ":\($0)" } ?? "")
    }

    static func isLocal(_ host: String?) -> Bool {
        guard let host = host?.lowercased() else { return false }
        let n = #"(\.\d{1,3})"#
        let rule = "^(localhost|127\(n){3}|10\(n){3}|192\\.168\(n){2}|172\\.(1[6-9]|2\\d|3[01])\(n){2}|[\\w-]+\\.local)$"
        return host.range(of: rule, options: .regularExpression) != nil
    }

    static func same(_ url: URL?, as site: String = saved) -> Bool {
        guard let url = url, let a = URLComponents(url: url, resolvingAgainstBaseURL: true), let b = URLComponents(string: site), b.host != nil else { return false }
        func port(_ c: URLComponents) -> Int { c.port ?? (c.scheme?.lowercased() == "https" ? 443 : 80) }
        return a.scheme?.lowercased() == b.scheme?.lowercased() && a.host?.lowercased() == b.host?.lowercased() && port(a) == port(b)
    }

    /// Tên file không thoát ra ngoài thư mục và không đè lên file đã có.
    static func free(_ name: String, in dir: URL) -> URL {
        var base = (name as NSString).lastPathComponent.replacingOccurrences(of: ":", with: "_")
        if base.isEmpty || base == "." || base == ".." || base == "/" { base = "file" }
        let ext = (base as NSString).pathExtension, stem = (base as NSString).deletingPathExtension
        var url = dir.appendingPathComponent(base), i = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = dir.appendingPathComponent("\(stem) (\(i))" + (ext.isEmpty ? "" : "." + ext))
            i += 1
        }
        return url
    }
}
