import Foundation

struct Fault: LocalizedError, Equatable {
    var text: String
    var status = 0
    var code = ""
    var errorDescription: String? { text }
}

struct Bucket: Identifiable, Hashable {
    var name: String
    var bytes: Int64?
    var canWrite = true
    /// Kho của chính mình trên trang, nên đổi được cài đặt và có thùng rác.
    var owned = false
    var versioned = false
    var id: String { name }
}

struct Item: Identifiable, Hashable {
    var key: String
    var size: Int64 = 0
    var modified: Date?
    var tag = ""
    var id: String { key }
    var isFolder: Bool { key.hasSuffix("/") }
    var name: String { Item.name(of: key) }
    static func name(of key: String) -> String {
        let k = key.hasSuffix("/") ? String(key.dropLast()) : key
        return k.split(separator: "/", omittingEmptySubsequences: false).last.map(String.init) ?? k
    }
    static func parent(of key: String) -> String {
        let k = key.hasSuffix("/") ? String(key.dropLast()) : key
        guard let at = k.lastIndex(of: "/") else { return "" }
        return String(k[...at])
    }
    var isPicture: Bool { ["jpg", "jpeg", "png", "gif", "webp", "heic", "bmp"].contains((name as NSString).pathExtension.lowercased()) }
}

struct Page {
    var items: [Item]
    var next: String?
}

/// Một lượt gửi file: từng phần gửi thẳng tới kho bằng đường dẫn đã ký.
struct Upload {
    var partSize: Int64
    var parts: Int
    var type: String?
    var url: (Int) async throws -> URL
    var finish: ([String]) async throws -> Void
    var abort: () async -> Void
}

/// Nơi chứa file. Có hai loại: nối thẳng S3 bằng khoá, và tài khoản FixNhanh.
protocol Drive {
    func buckets() async throws -> [Bucket]
    func makeBucket(_ name: String) async throws
    func list(_ bucket: String, _ prefix: String, next: String?) async throws -> Page
    func exists(_ bucket: String, _ key: String) async throws -> Bool
    /// Đường dẫn tải thẳng file, để app tự tải hoặc xem ảnh nhỏ.
    func link(_ bucket: String, _ key: String) async throws -> URL
    /// Đường dẫn đưa cho người khác.
    func share(_ bucket: String, _ key: String, hours: Int) async throws -> URL
    func makeFolder(_ bucket: String, _ path: String) async throws
    func delete(_ bucket: String, _ keys: [String]) async throws
    func rename(_ bucket: String, _ key: String, to name: String) async throws
    func begin(_ bucket: String, _ key: String, size: Int64, type: String) async throws -> Upload
    func signOut() async
}

enum Net {
    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.timeoutIntervalForRequest = 60
        c.timeoutIntervalForResource = 24 * 3600
        c.httpMaximumConnectionsPerHost = 6
        return URLSession(configuration: c)
    }()

    static func send(_ q: URLRequest, body: Data? = nil) async throws -> (Data, HTTPURLResponse) {
        try safe(q.url)
        do {
            let (d, r) = try await (body == nil ? session.data(for: q, delegate: Stay.shared) : session.upload(for: q, from: body!, delegate: Stay.shared))
            guard let h = r as? HTTPURLResponse else { throw Fault(text: "Máy chủ trả lời không đúng.") }
            return (d, h)
        } catch { throw explain(error, q.url) }
    }

    /// Ngoài mạng nội bộ thì chỉ nói chuyện qua HTTPS, kể cả với đường dẫn do máy chủ đưa.
    static func safe(_ url: URL?) throws {
        guard let u = url, u.scheme == "https" || (u.scheme == "http" && Site.isLocal(u.host)) else { throw Fault(text: "Địa chỉ này không có HTTPS nên app không gửi dữ liệu tới đó.") }
    }

    static func explain(_ e: Error, _ url: URL?) -> Error {
        guard let u = e as? URLError else { return e }
        switch u.code {
        case .cancelled: return CancellationError()
        case .notConnectedToInternet, .dataNotAllowed: return Fault(text: "iPhone đang không có mạng.")
        case .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .secureConnectionFailed: return Fault(text: "Chứng chỉ bảo mật của \(url?.host ?? "máy chủ") không hợp lệ.")
        case .timedOut: return Fault(text: "\(url?.host ?? "Máy chủ") trả lời quá lâu. Kiểm tra mạng rồi thử lại.")
        default: return Fault(text: "Không kết nối được \(url?.host ?? "máy chủ"). Kiểm tra mạng và địa chỉ.")
        }
    }

    /// Không tự đi theo chuyển hướng, để khoá và phiên đăng nhập không bị gửi sang máy chủ khác.
    final class Stay: NSObject, URLSessionTaskDelegate {
        static let shared = Stay()
        func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
}

enum When {
    static func iso(_ s: String?) -> Date? {
        guard let s = s else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }
}
