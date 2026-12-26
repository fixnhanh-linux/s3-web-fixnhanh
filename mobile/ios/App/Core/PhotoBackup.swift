import BackgroundTasks
import CryptoKit
import Network
import Photos
import SwiftUI
import UIKit

/// Tự gửi ảnh trong thư viện lên kho. Một chiều: xoá ảnh trên máy thì bản trên kho vẫn còn.
@MainActor final class PhotoBackup: NSObject, ObservableObject {
    struct Plan: Codable, Equatable {
        var on = false
        var owner = ""
        var bucket = ""
        var video = true
        var wifi = true
        /// Có giá trị thì chỉ gửi ảnh chụp từ lúc này trở đi.
        var since: Date?
    }

    static let shared = PhotoBackup()
    nonisolated static let folder = "Ảnh iPhone/"
    nonisolated static let long = "vn.fixnhanh.s3.sao-luu"
    nonisolated static let short = "vn.fixnhanh.s3.anh-moi"
    private static let slot = "sao-luu-anh"

    @Published private(set) var plan = Plan()
    @Published private(set) var busy = false
    @Published private(set) var done = 0
    @Published private(set) var total = 0
    @Published private(set) var name = ""
    @Published private(set) var note = ""
    private var task: Task<Void, Never>?
    private var again = false
    private var watching = false
    private var hold = UIBackgroundTaskIdentifier.invalid
    private let monitor = NWPathMonitor()
    private var path: NWPath?

    private override init() {
        super.init()
        #if DEBUG
        if Debug.clean {
            UserDefaults.standard.removeObject(forKey: PhotoBackup.slot)
            try? FileManager.default.removeItem(at: Book.dir)
        }
        #endif
        if let d = UserDefaults.standard.data(forKey: PhotoBackup.slot), let p = try? JSONDecoder().decode(Plan.self, from: d) { plan = p }
        monitor.pathUpdateHandler = { p in Task { @MainActor in PhotoBackup.shared.moved(p) } }
        monitor.start(queue: DispatchQueue(label: "vn.fixnhanh.s3.mang"))
    }

    nonisolated static func sign(_ a: Account) -> String { "\(a.kind.rawValue)|\(a.root)|\(a.user)" }
    static var allowed: Bool { [.authorized, .limited].contains(PHPhotoLibrary.authorizationStatus(for: .readWrite)) }

    func set(_ p: Plan) {
        if p == plan { return }
        plan = p
        if let d = try? JSONEncoder().encode(p) { UserDefaults.standard.set(d, forKey: PhotoBackup.slot) }
        note = ""
        if task != nil { again = p.on; task?.cancel() } else if p.on { start() }
        if !p.on { BGTaskScheduler.shared.cancelAllTaskRequests() }
    }

    func start() {
        guard plan.on else { return }
        if task != nil { again = true; return }
        busy = true
        note = ""
        UIApplication.shared.isIdleTimerDisabled = true
        if hold == .invalid { hold = UIApplication.shared.beginBackgroundTask { [weak self] in self?.release() } }
        task = Task {
            await work()
            task = nil
            busy = false
            name = ""
            UIApplication.shared.isIdleTimerDisabled = false
            release()
            if again { again = false; start() }
        }
    }

    func stop() { again = false; task?.cancel() }

    private func release() { if hold != .invalid { UIApplication.shared.endBackgroundTask(hold); hold = .invalid } }

    // MARK: Mạng

    private var paid: Bool { path.map { $0.isExpensive || $0.usesInterfaceType(.cellular) } ?? false }
    private func moved(_ p: NWPath) {
        let first = path == nil, was = first || path?.status != .satisfied || (plan.wifi && paid)
        path = p
        let bad = p.status != .satisfied || (plan.wifi && paid)
        if bad { if plan.wifi, paid { task?.cancel() } } else if was, !first { start() }
    }

    // MARK: Chạy ngầm. iPhone tự quyết định lúc nào.

    nonisolated static func register() {
        for id in [long, short] {
            BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: nil) { t in Task { @MainActor in PhotoBackup.shared.wake(t) } }
        }
    }

    func schedule() {
        guard plan.on else { return }
        let l = BGProcessingTaskRequest(identifier: PhotoBackup.long)
        l.requiresNetworkConnectivity = true
        l.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(l)
        let s = BGAppRefreshTaskRequest(identifier: PhotoBackup.short)
        s.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(s)
    }

    private func wake(_ t: BGTask) {
        schedule()
        t.expirationHandler = { Task { @MainActor in PhotoBackup.shared.stop() } }
        start()
        let now = task
        Task { await now?.value; t.setTaskCompleted(success: true) }
    }

    // MARK: Gửi

    private func work() async {
        let p = plan
        guard let a = Vault.load().first(where: { PhotoBackup.sign($0) == p.owner }) else { note = "Kho nhận ảnh đã đăng xuất. Đăng nhập lại hoặc chọn kho khác."; return }
        guard PhotoBackup.allowed else { note = "App chưa được phép đọc ảnh."; return }
        if !watching { watching = true; PHPhotoLibrary.shared().register(self) }
        for _ in 0..<20 where path == nil { try? await Task.sleep(nanoseconds: 100_000_000) }
        if let n = path, n.status != .satisfied { note = "Đang chờ có mạng."; return }
        if p.wifi, paid { note = "Đang chờ Wi-Fi."; return }

        let drive = a.drive(), book = Book(p.owner + "|" + p.bucket)
        let (all, sent) = await Task.detached { (PhotoBackup.find(p), book.read()) }.value
        let left = all.filter { !sent.contains($0) }
        total = all.count
        done = total - left.count
        var bad = 0, row = 0
        for id in left {
            if Task.isCancelled { break }
            guard let photo = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else { total -= 1; continue }
            do {
                try await send(photo, p, drive, a.id)
                try book.add(id)
                done += 1
                row = 0
            } catch {
                if Task.isCancelled || error is CancellationError { break }
                bad += 1
                row += 1
                note = "\(bad) mục chưa gửi được, lần sau app thử lại. \(error.localizedDescription)"
                let code = (error as? Fault)?.status ?? 0
                if code == 401 { note = "Phiên đăng nhập của kho nhận ảnh đã hết. Hãy đăng nhập lại."; break }
                // 413 có thể chỉ do một video quá lớn, nên thử tiếp những mục khác.
                if row >= (code == 413 ? 20 : 3) { break }
            }
        }
        if Task.isCancelled, p.wifi, paid { note = "Đang chờ Wi-Fi." }
    }

    /// Mới nhất trước, để ảnh vừa chụp không phải chờ hết ảnh cũ.
    nonisolated private static func find(_ p: Plan) -> [String] {
        let o = PHFetchOptions()
        o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        var rule = [NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)]
        if p.video { rule.append(NSPredicate(format: "mediaType == %d", PHAssetMediaType.video.rawValue)) }
        let kind = NSCompoundPredicate(orPredicateWithSubpredicates: rule)
        o.predicate = p.since.map { NSCompoundPredicate(andPredicateWithSubpredicates: [kind, NSPredicate(format: "creationDate >= %@", $0 as NSDate)]) } ?? kind
        var l: [String] = []
        PHAsset.fetchAssets(with: o).enumerateObjects { a, _, _ in l.append(a.localIdentifier) }
        return l
    }

    private func send(_ photo: PHAsset, _ p: Plan, _ drive: Drive, _ account: UUID) async throws {
        let all = PHAssetResource.assetResources(for: photo)
        guard let main = all.first(where: { $0.type == .photo || $0.type == .video }) ?? all.first else { throw Fault(text: "Không đọc được ảnh từ thư viện.") }
        let title = main.originalFilename.replacingOccurrences(of: "/", with: "-"), stem = (title as NSString).deletingPathExtension
        let dir = PhotoBackup.place(photo.creationDate)
        var files = [(main, title)]
        for r in all where r != main {
            let ext = (r.originalFilename as NSString).pathExtension
            // Ảnh đã sửa thì gửi cả bản gốc lẫn bản đã sửa; Live Photo thì gửi kèm đoạn phim.
            if r.type == .fullSizePhoto || r.type == .fullSizeVideo { files.append((r, "\(stem) (đã sửa).\(ext)")) } else if r.type == .pairedVideo, p.video { files.append((r, "\(stem).\(ext)")) }
        }
        for (r, n) in files {
            try Task.checkCancellation()
            name = n
            let f = try Staging.spot(n)
            defer { try? FileManager.default.removeItem(at: f.deletingLastPathComponent()) }
            try await PhotoBackup.export(r, f)
            let size = (try FileManager.default.attributesOfItem(atPath: f.path)[.size] as? NSNumber)?.int64Value ?? 0
            guard let key = try await PhotoBackup.free(drive, p.bucket, dir + n, size) else { continue }
            try await Transfers.send(Job(up: true, bucket: p.bucket, key: key, file: f, size: size, drive: drive, account: account))
        }
    }

    nonisolated static func place(_ d: Date?) -> String {
        guard let d = d else { return folder + "Không rõ ngày/" }
        let c = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: d)
        return folder + String(format: "%04d/%02d/", c.year ?? 0, c.month ?? 0)
    }

    /// Tên còn trống trên kho. Trả về nil khi kho đã có đúng file này, ví dụ sau khi cài lại app.
    nonisolated static func free(_ d: Drive, _ bucket: String, _ key: String, _ size: Int64) async throws -> String? {
        let dir = Item.parent(of: key), name = Item.name(of: key)
        var k = key, n = 2
        while let old = try await d.list(bucket, String(k.dropLast()), next: nil).items.first(where: { $0.key == k }) {
            if old.size == size { return nil }
            k = dir + Site.numbered(name, n)
            n += 1
        }
        return k
    }

    nonisolated private static func export(_ r: PHAssetResource, _ to: URL) async throws {
        let o = PHAssetResourceRequestOptions()
        o.isNetworkAccessAllowed = true // ảnh gốc có thể đang nằm trên iCloud
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            PHAssetResourceManager.default().writeData(for: r, toFile: to, options: o) { e in
                if e == nil { c.resume() } else { c.resume(throwing: Fault(text: "Không đọc được ảnh từ thư viện hoặc iCloud.")) }
            }
        }
    }
}

extension PhotoBackup: PHPhotoLibraryChangeObserver {
    /// Vừa chụp hoặc vừa lưu ảnh khi app đang mở.
    nonisolated func photoLibraryDidChange(_ change: PHChange) { Task { @MainActor in PhotoBackup.shared.start() } }
}

/// Sổ ghi những ảnh đã gửi tới một kho, mỗi dòng một mã ảnh.
struct Book {
    static let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("sao-luu", isDirectory: true)
    let file: URL
    init(_ what: String) { file = Book.dir.appendingPathComponent(SHA256.hash(data: Data(what.utf8)).map { String(format: "%02x", $0) }.joined() + ".txt") }
    func read() -> Set<String> { Set((try? String(contentsOf: file, encoding: .utf8))?.split(separator: "\n").map(String.init) ?? []) }
    func add(_ id: String) throws {
        if !FileManager.default.fileExists(atPath: file.path) {
            try FileManager.default.createDirectory(at: Book.dir, withIntermediateDirectories: true)
            try Data().write(to: file)
        }
        let f = try FileHandle(forWritingTo: file)
        defer { try? f.close() }
        try f.seekToEnd()
        try f.write(contentsOf: Data((id + "\n").utf8))
    }
}
