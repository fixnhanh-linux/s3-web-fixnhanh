import Foundation
import UIKit
import UniformTypeIdentifiers

@MainActor final class Job: ObservableObject, Identifiable {
    enum State: Equatable { case wait, run, done, stop, fail(String) }
    let id = UUID(), up: Bool, bucket: String, size: Int64, drive: Drive, account: UUID
    var key: String
    var file: URL
    @Published var state = State.wait
    @Published var part = 0.0
    var task: Task<Void, Never>?
    var name: String { Item.name(of: key) }
    init(up: Bool, bucket: String, key: String, file: URL, size: Int64, drive: Drive, account: UUID) {
        self.up = up
        self.bucket = bucket
        self.key = key
        self.file = file
        self.size = size
        self.drive = drive
        self.account = account
    }
}

/// Theo dõi tiến độ của một lượt gửi hoặc tải.
final class Watch: NSObject, URLSessionTaskDelegate {
    private let up: Bool, tell: (Double) -> Void
    private var eye: NSKeyValueObservation?
    init(up: Bool, _ tell: @escaping (Double) -> Void) { self.up = up; self.tell = tell }
    func urlSession(_ s: URLSession, task: URLSessionTask, didSendBodyData n: Int64, totalBytesSent sent: Int64, totalBytesExpectedToSend all: Int64) { if up, all > 0 { tell(Double(sent) / Double(all)) } }
    /// Chỉ có từ iOS 16; bản cũ hơn vẫn tải được nhưng không hiện phần trăm.
    func urlSession(_ s: URLSession, didCreateTask task: URLSessionTask) { if !up { eye = task.progress.observe(\.fractionCompleted) { [tell] p, _ in tell(p.fractionCompleted) } } }
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

/// Hàng đợi gửi và tải, chạy vài file một lúc.
@MainActor final class Transfers: ObservableObject {
    @Published var jobs: [Job] = []
    /// Tăng lên mỗi khi gửi xong một file, để màn hình đang mở đọc lại.
    @Published var landed = 0
    private var hold = UIBackgroundTaskIdentifier.invalid
    static let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    var busy: Int { jobs.filter { $0.state == .run || $0.state == .wait }.count }

    func add(_ j: Job) { jobs.insert(j, at: 0); pump() }

    func stop(_ j: Job) {
        if j.state == .wait { j.state = .stop } else { j.task?.cancel() }
        objectWillChange.send()
    }

    func retry(_ j: Job) { j.state = .wait; j.part = 0; pump() }

    func tidy() {
        for j in jobs where j.up && j.state != .run && j.state != .wait { Transfers.drop(j.file) }
        jobs.removeAll { $0.state != .run && $0.state != .wait }
    }

    func stopAll() { for j in jobs where j.state == .run || j.state == .wait { stop(j) } }
    /// File gửi lên là bản chép tạm của app, dùng xong thì xoá.
    private static func drop(_ f: URL) { if f.path.hasPrefix(FileManager.default.temporaryDirectory.path) { try? FileManager.default.removeItem(at: f.deletingLastPathComponent()) } }

    private func pump() {
        objectWillChange.send()
        UIApplication.shared.isIdleTimerDisabled = busy > 0
        // iPhone cho thêm chừng nửa phút khi người dùng rời app.
        if busy > 0, hold == .invalid { hold = UIApplication.shared.beginBackgroundTask { [weak self] in self?.release() } } else if busy == 0 { release() }
        while jobs.filter({ $0.state == .run }).count < 3, let j = jobs.last(where: { $0.state == .wait }) {
            j.state = .run
            j.task = Task {
                do {
                    if j.up { try await Transfers.send(j) } else { try await Transfers.take(j) }
                    j.part = 1
                    j.state = .done
                    if j.up { Transfers.drop(j.file); landed += 1 }
                } catch { j.state = Task.isCancelled || error is CancellationError ? .stop : .fail(error.localizedDescription) }
                pump()
            }
        }
    }

    private func release() { if hold != .invalid { UIApplication.shared.endBackgroundTask(hold); hold = .invalid } }

    static func type(_ name: String) -> String { UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream" }

    private static func send(_ j: Job) async throws {
        // Không đè file cùng tên đã có trên kho.
        let dir = Item.parent(of: j.key), name = j.name
        var n = 2
        while try await j.drive.exists(j.bucket, j.key) { j.key = dir + Site.numbered(name, n); n += 1 }
        let up = try await j.drive.begin(j.bucket, j.key, size: j.size, type: type(name))
        do {
            var tags: [String] = []
            for i in 1...max(up.parts, 1) {
                try Task.checkCancellation()
                let from = Int64(i - 1) * up.partSize, len = min(up.partSize, j.size - from), all = Double(max(j.size, 1))
                let watch = Watch(up: true) { p in Task { @MainActor in j.part = min(1, (Double(from) + p * Double(len)) / all) } }
                var data: Data?
                if up.parts > 1 { data = try await piece(j.file, from, Int(len)) }
                tags.append(try await put(up, i, j.file, data, watch))
            }
            try await up.finish(tags)
        } catch { await Task { await up.abort() }.value; throw error }
    }

    private static func piece(_ file: URL, _ from: Int64, _ len: Int) async throws -> Data {
        try await Task.detached {
            let f = try FileHandle(forReadingFrom: file)
            defer { try? f.close() }
            try f.seek(toOffset: UInt64(from))
            guard let d = try f.read(upToCount: len), d.count == len else { throw Fault(text: "Không đọc được hết file.") }
            return d
        }.value
    }

    /// Gửi một phần, tự thử lại khi rớt mạng.
    private static func put(_ up: Upload, _ i: Int, _ file: URL, _ data: Data?, _ watch: Watch) async throws -> String {
        var go = 1
        while true {
            var q = URLRequest(url: try await up.url(i))
            try Net.safe(q.url)
            q.httpMethod = "PUT"
            if let t = up.type { q.setValue(t, forHTTPHeaderField: "Content-Type") }
            do {
                let (d, r) = try await (data == nil ? Net.session.upload(for: q, fromFile: file, delegate: watch) : Net.session.upload(for: q, from: data!, delegate: watch))
                let h = r as? HTTPURLResponse, code = h?.statusCode ?? 0
                if code < 300, code >= 200 { return h?.value(forHTTPHeaderField: "ETag") ?? "" }
                if code < 500 || go >= 3 { let x = Node.parse(d); throw S3Drive.fault(code, x?["Code"] ?? "", x?["Message"] ?? "", nil) }
            } catch let e as URLError { if e.code == .cancelled || go >= 3 { throw Net.explain(e, q.url) } }
            try await Task.sleep(nanoseconds: UInt64(go) * 1_500_000_000)
            go += 1
        }
    }

    private static func take(_ j: Job) async throws {
        let tmp = try await fetch(j.drive, j.bucket, j.key) { p in Task { @MainActor in j.part = p } }
        j.file = Site.free(j.name, in: docs)
        try FileManager.default.moveItem(at: tmp, to: j.file)
    }

    /// Tải một file vào chỗ tạm.
    static func fetch(_ drive: Drive, _ bucket: String, _ key: String, _ tell: @escaping (Double) -> Void) async throws -> URL {
        let url = try await drive.link(bucket, key)
        try Net.safe(url)
        do {
            let (f, r) = try await Net.session.download(for: URLRequest(url: url), delegate: Watch(up: false, tell))
            let code = (r as? HTTPURLResponse)?.statusCode ?? 0
            guard code == 200 else { try? FileManager.default.removeItem(at: f); throw S3Drive.fault(code, "", "", key) }
            return f
        } catch { throw Net.explain(error, url) }
    }
}
