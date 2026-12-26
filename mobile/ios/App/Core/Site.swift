import Foundation

/// Kiểm tra địa chỉ và đặt tên file an toàn.
enum Site {
    /// HTTP chỉ dùng được trong mạng nội bộ, ngoài Internet phải là HTTPS. Trả về nil khi địa chỉ sai.
    static func clean(_ text: String) -> String? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return nil }
        if !t.contains("://") { t = (isLocal(URLComponents(string: "http://" + t)?.host) ? "http://" : "https://") + t }
        guard let u = URLComponents(string: t), let host = u.host?.lowercased(), !host.isEmpty, u.user == nil, u.password == nil else { return nil }
        let scheme = u.scheme?.lowercased() ?? ""
        guard scheme == "https" || (scheme == "http" && isLocal(host)) else { return nil }
        let usual = scheme == "https" ? 443 : 80
        return scheme + "://" + host + (u.port.flatMap { $0 == usual ? nil : ":\($0)" } ?? "")
    }

    static func isLocal(_ host: String?) -> Bool {
        guard let host = host?.lowercased() else { return false }
        let n = #"(\.\d{1,3})"#
        let rule = "^(localhost|127\(n){3}|10\(n){3}|192\\.168\(n){2}|172\\.(1[6-9]|2\\d|3[01])\(n){2}|[\\w-]+\\.local)$"
        return host.range(of: rule, options: .regularExpression) != nil
    }

    /// Tên file không thoát ra ngoài thư mục và không đè lên file đã có.
    static func free(_ name: String, in dir: URL) -> URL {
        var base = (name as NSString).lastPathComponent.replacingOccurrences(of: ":", with: "_")
        if base.isEmpty || base == "." || base == ".." || base == "/" { base = "file" }
        var url = dir.appendingPathComponent(base), i = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = dir.appendingPathComponent(numbered(base, i))
            i += 1
        }
        return url
    }

    static func numbered(_ name: String, _ i: Int) -> String {
        let ext = (name as NSString).pathExtension, stem = (name as NSString).deletingPathExtension
        return "\(stem) (\(i))" + (ext.isEmpty ? "" : "." + ext)
    }
}
