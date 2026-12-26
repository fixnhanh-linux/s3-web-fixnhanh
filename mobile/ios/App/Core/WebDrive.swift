import Foundation

/// Tài khoản FixNhanh: hỏi máy chủ của trang, còn file vẫn đi thẳng tới kho bằng đường dẫn đã ký.
final class WebDrive: Drive {
    let root: String
    private let session: String

    init(root: String, session: String) {
        self.root = root
        self.session = session
    }

    private static func call(_ root: String, _ method: String, _ path: String, _ q: [String: String] = [:], _ body: [String: Any]? = nil, session: String?) async throws -> (Any, HTTPURLResponse) {
        guard let url = URL(string: root + "/api" + path + (q.isEmpty ? "" : "?" + Signer.query(q))) else { throw Fault(text: "Địa chỉ trang không hợp lệ.") }
        var r = URLRequest(url: url)
        r.httpMethod = method
        r.setValue("app", forHTTPHeaderField: "X-Requested-With")
        if let s = session { r.setValue("sid=\(s); __Host-sid=\(s)", forHTTPHeaderField: "Cookie") }
        if body != nil { r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (d, a) = try await Net.send(r, body: try body.map { try JSONSerialization.data(withJSONObject: $0) })
        let x = try? JSONSerialization.jsonObject(with: d)
        guard a.statusCode < 300 else { throw Fault(text: (x as? [String: Any])?["error"] as? String ?? "Máy chủ báo lỗi \(a.statusCode).", status: a.statusCode) }
        guard let v = x else { throw Fault(text: "Địa chỉ này không phải trang FixNhanh S3.") }
        return (v, a)
    }

    func ask(_ method: String, _ path: String, _ q: [String: String] = [:], _ body: [String: Any]? = nil) async throws -> Any { try await WebDrive.call(root, method, path, q, body, session: session).0 }
    private func map(_ v: Any) -> [String: Any] { v as? [String: Any] ?? [:] }

    /// Trả về mã phiên, hoặc nil khi tài khoản cần thêm mã xác thực 2 bước.
    static func enter(_ root: String, email: String, password: String, code: String) async throws -> String? {
        var b: [String: Any] = ["email": email, "password": password, "portal": "user"]
        if !code.isEmpty { b["code"] = code }
        let (v, a) = try await call(root, "POST", "/login", [:], b, session: nil)
        if (v as? [String: Any])?["need2fa"] as? Bool == true { return nil }
        return try sid(a)
    }

    private static func sid(_ a: HTTPURLResponse) throws -> String {
        let set = a.value(forHTTPHeaderField: "Set-Cookie") ?? ""
        guard let m = set.range(of: #"\bsid=[\w-]+"#, options: .regularExpression) else { throw Fault(text: "Địa chỉ này không phải trang FixNhanh S3.") }
        return String(set[m].dropFirst(4))
    }

    enum Joined { case entered(String), waiting(mailed: Bool, approval: Bool) }
    static func signUp(_ root: String, name: String, email: String, password: String) async throws -> Joined {
        let (v, a) = try await call(root, "POST", "/register", [:], ["name": name, "email": email, "password": password], session: nil)
        let r = Row(v as? [String: Any] ?? [:])
        if r.on("needVerify") || r.on("needApproval") { return .waiting(mailed: r.on("needVerify"), approval: r.on("needApproval")) }
        return .entered(try sid(a))
    }

    /// Thông tin công khai của trang: có mở đăng ký không, điều khoản.
    static func about(_ root: String) async throws -> Row { Row(try await call(root, "GET", "/config", session: nil).0 as? [String: Any] ?? [:]) }

    func rows(_ path: String) async throws -> [Row] { (try await ask("GET", path) as? [[String: Any]] ?? []).map { Row($0) } }
    func row(_ path: String) async throws -> Row { Row(map(try await ask("GET", path))) }

    /// Một dòng dữ liệu máy chủ trả về.
    struct Row: Identifiable {
        let d: [String: Any]
        init(_ d: [String: Any]) { self.d = d }
        var id: String { "\(d["id"] ?? d["accessKey"] ?? d["marker"] ?? d["name"] ?? "")" }
        func text(_ k: String) -> String { d[k] as? String ?? "" }
        func num(_ k: String) -> Int64 { (d[k] as? NSNumber)?.int64Value ?? 0 }
        func on(_ k: String) -> Bool { (d[k] as? NSNumber)?.boolValue ?? false }
        func sub(_ k: String) -> Row { Row(d[k] as? [String: Any] ?? [:]) }
        func day(_ k: String) -> Date? { num(k) > 0 ? Date(timeIntervalSince1970: Double(num(k)) / 1000) : nil }
    }

    func buckets() async throws -> [Bucket] {
        (try await ask("GET", "/buckets", ["shared": "1"]) as? [[String: Any]] ?? []).map { Bucket(name: $0["name"] as? String ?? "", bytes: ($0["bytes"] as? NSNumber)?.int64Value, canWrite: ($0["canWrite"] as? Bool ?? true) && !($0["frozen"] as? Bool ?? false), owned: $0["owner"] == nil, versioned: $0["versioning"] as? Bool ?? false) }
    }

    func makeBucket(_ name: String) async throws { _ = try await ask("POST", "/buckets", [:], ["name": name]) }

    func list(_ bucket: String, _ prefix: String, next: String?) async throws -> Page {
        var q = ["prefix": prefix]
        if let n = next { q["next"] = n }
        let d = map(try await ask("GET", "/buckets/\(bucket)/objects", q))
        let files = (d["files"] as? [[String: Any]] ?? []).map { Item(key: $0["key"] as? String ?? "", size: ($0["size"] as? NSNumber)?.int64Value ?? 0, modified: When.iso($0["modified"] as? String), tag: $0["etag"] as? String ?? "") }
        return Page(items: (d["folders"] as? [String] ?? []).map { Item(key: $0) } + files, next: d["next"] as? String)
    }

    func exists(_ bucket: String, _ key: String) async throws -> Bool {
        do { _ = try await ask("GET", "/buckets/\(bucket)/info", ["key": key]); return true } catch let e as Fault where e.status == 404 { return false }
    }

    func link(_ bucket: String, _ key: String) async throws -> URL { try url(map(try await ask("GET", "/buckets/\(bucket)/url", ["key": key]))) }
    func share(_ bucket: String, _ key: String, hours: Int) async throws -> URL { try url(map(try await ask("POST", "/shares", [:], ["bucket": bucket, "key": key, "hours": hours]))) }

    private func url(_ d: [String: Any]) throws -> URL {
        guard let s = d["url"] as? String, let u = URL(string: s) else { throw Fault(text: "Máy chủ trả lời không đúng.") }
        return u
    }

    func makeFolder(_ bucket: String, _ path: String) async throws { _ = try await ask("POST", "/buckets/\(bucket)/folders", [:], ["path": path]) }

    func delete(_ bucket: String, _ keys: [String]) async throws {
        for at in stride(from: 0, to: keys.count, by: 1000) { _ = try await ask("POST", "/buckets/\(bucket)/delete", [:], ["keys": Array(keys[at..<min(at + 1000, keys.count)])]) }
    }

    func rename(_ bucket: String, _ key: String, to name: String) async throws { _ = try await ask("POST", "/buckets/\(bucket)/transfer", [:], ["mode": "rename", "keys": [key], "name": name]) }

    func begin(_ bucket: String, _ key: String, size: Int64, type: String) async throws -> Upload {
        let d = map(try await ask("POST", "/buckets/\(bucket)/uploads", [:], ["key": key, "size": size, "type": type]))
        guard let id = d["id"] as? String else { throw Fault(text: "Máy chủ trả lời không đúng.") }
        let done: ([String]) async throws -> Void = { _ in _ = try await self.ask("POST", "/uploads/\(id)/complete") }
        let abort: () async -> Void = { _ = try? await self.ask("DELETE", "/uploads/\(id)") }
        if d["url"] is String {
            let u = try url(d)
            return Upload(partSize: max(size, 1), parts: 1, type: d["type"] as? String, url: { _ in u }, finish: done, abort: abort)
        }
        guard let part = (d["partSize"] as? NSNumber)?.int64Value, let n = (d["parts"] as? NSNumber)?.intValue, part > 0 else { throw Fault(text: "Máy chủ trả lời không đúng.") }
        return Upload(partSize: part, parts: n, type: nil, url: { i in try self.url(self.map(try await self.ask("GET", "/uploads/\(id)/part/\(i)"))) }, finish: done, abort: abort)
    }

    func signOut() async { _ = try? await ask("POST", "/logout") }
}
