import CryptoKit
import Foundation

/// Ký yêu cầu theo chuẩn AWS Signature V4.
struct Signer {
    var key: String
    var secret: String

    static func enc(_ s: String, path: Bool = false) -> String {
        var o = ""
        for c in s.utf8 {
            switch c {
            case 0x41...0x5a, 0x61...0x7a, 0x30...0x39, 0x2d, 0x2e, 0x5f, 0x7e: o.unicodeScalars.append(Unicode.Scalar(c))
            case 0x2f where path: o += "/"
            default: o += String(format: "%%%02X", c)
            }
        }
        return o
    }

    static func query(_ q: [String: String]) -> String {
        q.map { (enc($0.key), enc($0.value)) }.sorted { ($0.0, $0.1) < ($1.0, $1.1) }.map { "\($0.0)=\($0.1)" }.joined(separator: "&")
    }

    static func hex<S: Sequence>(_ b: S) -> String where S.Element == UInt8 { b.map { String(format: "%02x", $0) }.joined() }
    static func sha(_ d: Data) -> String { hex(SHA256.hash(data: d)) }

    static func stamp(_ d: Date = Date()) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 0)
        f.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
        return f.string(from: d)
    }

    func scope(_ at: String, _ region: String) -> String { "\(at.prefix(8))/\(region)/s3/aws4_request" }

    func sign(_ method: String, _ path: String, _ query: String, _ heads: [String: String], body: String, at: String, region: String) -> (names: String, signature: String) {
        let sorted = heads.sorted { $0.key < $1.key }
        let names = sorted.map { $0.key }.joined(separator: ";")
        let lines = sorted.map { "\($0.key):\($0.value.trimmingCharacters(in: .whitespaces))\n" }.joined()
        let text = [method, path, query, lines, names, body].joined(separator: "\n")
        let what = ["AWS4-HMAC-SHA256", at, scope(at, region), Signer.sha(Data(text.utf8))].joined(separator: "\n")
        func mac(_ k: Data, _ s: String) -> Data { Data(HMAC<SHA256>.authenticationCode(for: Data(s.utf8), using: SymmetricKey(data: k))) }
        var k = Data(("AWS4" + secret).utf8)
        for s in [String(at.prefix(8)), region, "s3", "aws4_request"] { k = mac(k, s) }
        return (names, Signer.hex(mac(k, what)))
    }
}

/// Cây XML đơn giản, đủ cho câu trả lời của S3.
final class Node: NSObject, XMLParserDelegate {
    let name: String
    var text = ""
    var kids: [Node] = []
    private var stack: [Node] = []
    init(_ name: String = "") { self.name = name }

    static func parse(_ d: Data) -> Node? {
        // Khi chép file lâu, kho gửi trước vài khoảng trắng để giữ kết nối.
        let top = Node(), p = XMLParser(data: Data(d.drop { $0 == 0x20 || $0 == 0x0a || $0 == 0x0d || $0 == 0x09 }))
        top.stack = [top]
        p.delegate = top
        guard p.parse() else { return nil }
        return top.kids.first
    }

    func all(_ n: String) -> [Node] { kids.filter { $0.name == n } }
    subscript(_ n: String) -> String { kids.first { $0.name == n }?.text ?? "" }
    func parser(_ p: XMLParser, didStartElement e: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String]) {
        let n = Node(e.split(separator: ":").last.map(String.init) ?? e)
        stack.last?.kids.append(n)
        stack.append(n)
    }
    func parser(_ p: XMLParser, didEndElement e: String, namespaceURI: String?, qualifiedName: String?) { stack.removeLast() }
    func parser(_ p: XMLParser, foundCharacters s: String) { stack.last?.text += s }
}

/// Nối thẳng tới kho S3 bằng Access key, không qua máy chủ nào khác.
final class S3Drive: Drive {
    let root: String, only: String?
    private let signer: Signer
    private var home: String
    private var regions: [String: String] = [:]
    private let lock = NSLock()
    static let single: Int64 = 64 << 20

    init(root: String, key: String, secret: String, region: String, only: String?) {
        self.root = root
        self.only = only
        signer = Signer(key: key, secret: secret)
        home = region.isEmpty ? S3Drive.guess(root) : region
    }

    /// Tách địa chỉ người dùng dán vào thành máy chủ và tên kho, nếu có.
    static func address(_ text: String) -> (root: String, bucket: String?)? {
        guard let root = Site.clean(text) else { return nil }
        let t = text.contains("://") ? text : "https://" + text
        let path = (URLComponents(string: t.trimmingCharacters(in: .whitespacesAndNewlines))?.path ?? "").split(separator: "/").map(String.init)
        if let u = URLComponents(string: root), let h = u.host, let r = h.range(of: #"\.s3[.-]([a-z0-9-]+\.)?amazonaws\.com$"#, options: .regularExpression) {
            return ("https://" + h[h.index(after: r.lowerBound)...], String(h[..<r.lowerBound]))
        }
        return (root, path.first)
    }

    static func guess(_ root: String) -> String {
        let h = URLComponents(string: root)?.host ?? ""
        if h.hasSuffix(".r2.cloudflarestorage.com") { return "auto" }
        if let m = h.range(of: #"^s3[.-][a-z]{2}-[a-z]+-\d"#, options: .regularExpression) { return String(h[m].dropFirst(3)) }
        return "us-east-1"
    }

    private var aws: Bool { (URLComponents(string: root)?.host ?? "").hasSuffix(".amazonaws.com") }
    private func region(_ b: String?) -> String { lock.lock(); defer { lock.unlock() }; return b.flatMap { regions[$0] } ?? home }
    private func learn(_ b: String?, _ r: String) { lock.lock(); defer { lock.unlock() }; if let b = b { regions[b] = r } else { home = r } }
    private func known(_ b: String) -> Bool { lock.lock(); defer { lock.unlock() }; return regions[b] != nil }
    private func origin(_ b: String?) -> String { aws && b != nil ? "https://s3.\(region(b)).amazonaws.com" : root }
    private func path(_ b: String?, _ k: String?) -> String { "/" + (b.map { Signer.enc($0) + (k.map { "/" + Signer.enc($0, path: true) } ?? "") } ?? "") }
    private func host(_ base: String) -> String { String(base.drop { $0 != "/" }.dropFirst(2)) }

    private func send(_ method: String, _ b: String?, _ k: String? = nil, _ q: [String: String] = [:], body: Data? = nil, heads extra: [String: String] = [:]) async throws -> (Data, HTTPURLResponse) {
        if k == "" { throw Fault(text: "Thiếu tên file.") }
        var moved = false
        while true {
            let base = origin(b), reg = region(b), at = Signer.stamp(), p = path(b, k), qs = Signer.query(q), hash = Signer.sha(body ?? Data())
            var h = ["host": host(base), "x-amz-content-sha256": hash, "x-amz-date": at]
            for (n, v) in extra { h[n] = v }
            let s = signer.sign(method, p, qs, h, body: hash, at: at, region: reg)
            guard let url = URL(string: base + p + (qs.isEmpty ? "" : "?" + qs)) else { throw Fault(text: "Địa chỉ kho không hợp lệ.") }
            var r = URLRequest(url: url)
            r.httpMethod = method
            for (n, v) in h where n != "host" { r.setValue(v, forHTTPHeaderField: n) }
            r.setValue("AWS4-HMAC-SHA256 Credential=\(signer.key)/\(signer.scope(at, reg)), SignedHeaders=\(s.names), Signature=\(s.signature)", forHTTPHeaderField: "Authorization")
            let (d, a) = try await Net.send(r, body: body)
            let x = a.statusCode < 300 && method == "HEAD" ? nil : Node.parse(d)
            if a.statusCode < 300 {
                if let x = x, x.name == "Error" { throw S3Drive.fault(400, x["Code"], x["Message"], k) } // chép file có thể báo lỗi trong câu trả lời 200
                return (d, a)
            }
            let hint = a.value(forHTTPHeaderField: "x-amz-bucket-region") ?? x?["Region"] ?? ""
            if !moved, !hint.isEmpty, hint != reg { learn(b, hint); moved = true; continue }
            throw S3Drive.fault(a.statusCode, x?["Code"] ?? "", x?["Message"] ?? "", k)
        }
    }

    static func fault(_ status: Int, _ code: String, _ message: String, _ key: String?) -> Fault {
        let c = !code.isEmpty ? code : status == 403 ? "AccessDenied" : status == 404 ? (key == nil ? "NoSuchBucket" : "NoSuchKey") : ""
        let t: String
        switch c {
        case "InvalidAccessKeyId": t = "Access key không đúng hoặc đã bị xoá."
        case "SignatureDoesNotMatch": t = "Secret key không đúng."
        case "RequestTimeTooSkewed": t = "Đồng hồ của iPhone bị sai giờ. Chỉnh lại giờ rồi thử lại."
        case "AccessDenied", "AllAccessDisabled": t = "Khoá này không có quyền làm việc đó."
        case "NoSuchBucket": t = "Không tìm thấy kho này."
        case "NoSuchKey": t = "File không còn trong kho."
        case "BucketAlreadyExists", "BucketAlreadyOwnedByYou": t = "Tên kho đã có người dùng. Hãy chọn tên khác."
        case "InvalidBucketName": t = "Tên kho không hợp lệ. Chỉ dùng chữ thường, số và dấu gạch ngang."
        case "QuotaExceeded", "XMinioAdminBucketQuotaExceeded": t = "Kho đã hết dung lượng."
        default: t = message.isEmpty ? "Kho lưu trữ báo lỗi \(status)." : "Kho lưu trữ báo lỗi: \(message)"
        }
        return Fault(text: t, status: status, code: c)
    }

    private func xml(_ d: Data) throws -> Node {
        guard let x = Node.parse(d) else { throw Fault(text: "Địa chỉ này không phải kho S3. Kiểm tra lại địa chỉ.") }
        return x
    }

    private func signed(_ method: String, _ b: String, _ k: String, seconds: Int, _ more: [String: String] = [:]) throws -> URL {
        let base = origin(b), reg = region(b), at = Signer.stamp(), p = path(b, k)
        var q = more
        q["X-Amz-Algorithm"] = "AWS4-HMAC-SHA256"
        q["X-Amz-Credential"] = "\(signer.key)/\(signer.scope(at, reg))"
        q["X-Amz-Date"] = at
        q["X-Amz-Expires"] = String(seconds)
        q["X-Amz-SignedHeaders"] = "host"
        let qs = Signer.query(q), s = signer.sign(method, p, qs, ["host": host(base)], body: "UNSIGNED-PAYLOAD", at: at, region: reg)
        guard let u = URL(string: "\(base)\(p)?\(qs)&X-Amz-Signature=\(s.signature)") else { throw Fault(text: "Tên file không hợp lệ.") }
        return u
    }

    // MARK: Drive

    func buckets() async throws -> [Bucket] {
        if let b = only {
            _ = try await send("GET", b, nil, ["list-type": "2", "max-keys": "1"])
            return [Bucket(name: b)]
        }
        let (d, _) = try await send("GET", nil)
        let x = try xml(d)
        guard x.name == "ListAllMyBucketsResult" else { throw Fault(text: "Địa chỉ này không phải kho S3. Kiểm tra lại địa chỉ.") }
        return x.all("Buckets").flatMap { $0.all("Bucket") }.map { Bucket(name: $0["Name"]) }
    }

    func makeBucket(_ name: String) async throws {
        let r = home
        let body: Data? = aws && r != "us-east-1" ? Data("<CreateBucketConfiguration xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><LocationConstraint>\(r)</LocationConstraint></CreateBucketConfiguration>".utf8) : nil
        _ = try await send("PUT", name, body: body)
    }

    private func sheet(_ b: String, _ prefix: String, next: String?, flat: Bool, max: Int = 500) async throws -> (folders: [String], page: Page) {
        var q = ["list-type": "2", "encoding-type": "url", "prefix": prefix, "max-keys": String(max)]
        if !flat { q["delimiter"] = "/" }
        if let n = next { q["continuation-token"] = n }
        let (d, _) = try await send("GET", b, nil, q)
        let x = try xml(d), coded = x["EncodingType"] == "url"
        func plain(_ s: String) -> String { coded ? s.replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? s : s }
        let items = x.all("Contents").map { Item(key: plain($0["Key"]), size: Int64($0["Size"]) ?? 0, modified: When.iso($0["LastModified"]), tag: $0["ETag"].replacingOccurrences(of: "\"", with: "")) }
        let more = x["NextContinuationToken"]
        return (x.all("CommonPrefixes").map { plain($0["Prefix"]) }, Page(items: items, next: x["IsTruncated"] == "true" && !more.isEmpty ? more : nil))
    }

    func list(_ bucket: String, _ prefix: String, next: String?) async throws -> Page {
        let s = try await sheet(bucket, prefix, next: next, flat: false)
        return Page(items: s.folders.map { Item(key: $0) } + s.page.items.filter { $0.key != prefix }, next: s.page.next)
    }

    /// Mọi file trong một thư mục, kể cả thư mục con.
    private func inside(_ b: String, _ folder: String) async throws -> [Item] {
        var l: [Item] = [], next: String?
        repeat {
            let s = try await sheet(b, folder, next: next, flat: true, max: 1000)
            l += s.page.items
            next = s.page.next
        } while next != nil
        return l
    }

    func exists(_ bucket: String, _ key: String) async throws -> Bool {
        do { _ = try await send("HEAD", bucket, key); return true } catch let e as Fault where e.status == 404 { return false }
    }

    func link(_ bucket: String, _ key: String) async throws -> URL {
        if aws, !known(bucket) { _ = try await send("GET", bucket, nil, ["list-type": "2", "max-keys": "1"]); learn(bucket, region(bucket)) }
        return try signed("GET", bucket, key, seconds: 3600)
    }

    func share(_ bucket: String, _ key: String, hours: Int) async throws -> URL {
        _ = try await link(bucket, key)
        return try signed("GET", bucket, key, seconds: min(hours, 168) * 3600)
    }

    func makeFolder(_ bucket: String, _ path: String) async throws { _ = try await send("PUT", bucket, path.hasSuffix("/") ? path : path + "/", body: Data()) }

    static func xmlSafe(_ s: String) -> String {
        s.unicodeScalars.map { c -> String in
            switch c {
            case "&": return "&amp;"
            case "<": return "&lt;"
            case ">": return "&gt;"
            default: return c.value < 32 ? "&#\(c.value);" : String(c)
            }
        }.joined()
    }

    func delete(_ bucket: String, _ keys: [String]) async throws {
        var all = Set<String>()
        for k in keys { if k.hasSuffix("/") { all.insert(k); for i in try await inside(bucket, k) { all.insert(i.key) } } else { all.insert(k) } }
        try await erase(bucket, all.sorted())
    }

    private func erase(_ bucket: String, _ l: [String]) async throws {
        for at in stride(from: 0, to: l.count, by: 1000) {
            let list: [String] = l[at..<min(at + 1000, l.count)].map { "<Object><Key>\(S3Drive.xmlSafe($0))</Key></Object>" }
            let body = Data("<Delete xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><Quiet>true</Quiet>\(list.joined())</Delete>".utf8)
            let md5 = Data(Insecure.MD5.hash(data: body)).base64EncodedString()
            let (d, _) = try await send("POST", bucket, nil, ["delete": ""], body: body, heads: ["content-md5": md5, "content-type": "application/xml"])
            if let bad = Node.parse(d)?.all("Error").first { throw S3Drive.fault(403, bad["Code"], bad["Message"], bad["Key"]) }
        }
    }

    /// S3 không có lệnh đổi tên: chép hết sang tên mới, xong xuôi mới xoá bản cũ.
    func rename(_ bucket: String, _ key: String, to name: String) async throws {
        let to = Item.parent(of: key) + name + (key.hasSuffix("/") ? "/" : "")
        if to == key { return }
        let clash = Fault(text: "Ở đây đã có mục tên \(name).", status: 409)
        if key.hasSuffix("/") {
            if try await !sheet(bucket, to, next: nil, flat: true, max: 1).page.items.isEmpty { throw clash }
            let l = try await inside(bucket, key)
            if l.isEmpty { throw Fault(text: "Thư mục không còn trong kho.", status: 404) }
            for i in l { try await copy(bucket, i.key, to + i.key.dropFirst(key.count)) }
            try await erase(bucket, l.map { $0.key }) // chỉ xoá những file đã chép xong
        } else {
            if try await exists(bucket, to) { throw clash }
            try await copy(bucket, key, to)
            try await erase(bucket, [key])
        }
    }

    private func copy(_ b: String, _ from: String, _ to: String) async throws {
        let (d, _) = try await send("PUT", b, to, heads: ["x-amz-copy-source": path(b, from)])
        guard Node.parse(d)?.name == "CopyObjectResult" else { throw Fault(text: "Kho chưa xác nhận đã chép xong \(Item.name(of: from)). File cũ vẫn còn nguyên.") }
    }

    func begin(_ bucket: String, _ key: String, size: Int64, type: String) async throws -> Upload {
        if aws { _ = try await link(bucket, key) }
        if size <= S3Drive.single {
            return Upload(partSize: max(size, 1), parts: 1, type: type, url: { _ in try self.signed("PUT", bucket, key, seconds: 3600) }, finish: { _ in }, abort: {})
        }
        let (d, _) = try await send("POST", bucket, key, ["uploads": ""], heads: ["content-type": type])
        let id = try xml(d)["UploadId"]
        if id.isEmpty { throw Fault(text: "Kho không nhận file lớn.") }
        let part = max(16 << 20, (size + 9999) / 10000)
        return Upload(partSize: part, parts: Int((size + part - 1) / part), type: nil,
                      url: { n in try self.signed("PUT", bucket, key, seconds: 3600, ["partNumber": String(n), "uploadId": id]) },
                      finish: { tags in
                          let list: [String] = tags.enumerated().map { n, tag in "<Part><PartNumber>\(n + 1)</PartNumber><ETag>\(S3Drive.xmlSafe(tag))</ETag></Part>" }
                          let body = "<CompleteMultipartUpload xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\">\(list.joined())</CompleteMultipartUpload>"
                          let (d, _) = try await self.send("POST", bucket, key, ["uploadId": id], body: Data(body.utf8), heads: ["content-type": "application/xml"])
                          guard Node.parse(d)?.name == "CompleteMultipartUploadResult" else { throw Fault(text: "Kho chưa xác nhận đã nhận đủ file. Hãy gửi lại.") }
                      },
                      abort: { _ = try? await self.send("DELETE", bucket, key, ["uploadId": id]) })
    }

    func signOut() async {}
}
