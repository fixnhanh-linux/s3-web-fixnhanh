import XCTest
@testable import FixNhanhS3

final class S3Tests: XCTestCase {
    /// Ví dụ có sẵn đáp án trong tài liệu của Amazon.
    func testSign() {
        let s = Signer(key: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"), at = "20130524T000000Z"
        let q = Signer.query(["X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": "\(s.key)/\(s.scope(at, "us-east-1"))", "X-Amz-Date": at, "X-Amz-Expires": "86400", "X-Amz-SignedHeaders": "host"])
        XCTAssertEqual(s.sign("GET", "/test.txt", q, ["host": "examplebucket.s3.amazonaws.com"], body: "UNSIGNED-PAYLOAD", at: at, region: "us-east-1").signature, "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404")
        XCTAssertEqual(Signer.enc("a b/é+", path: true), "a%20b/%C3%A9%2B")
        XCTAssertEqual(Signer.enc("a/b"), "a%2Fb")
    }

    func testAddress() {
        func at(_ s: String) -> [String?] { let a = S3Drive.address(s); return [a?.root, a?.bucket] }
        XCTAssertEqual(at("s3-hn1-api.longvan.vn"), ["https://s3-hn1-api.longvan.vn", nil])
        XCTAssertEqual(at("https://s3-hn1-api.longvan.vn/kho-anh/"), ["https://s3-hn1-api.longvan.vn", "kho-anh"])
        XCTAssertEqual(at("https://kho.s3.ap-southeast-1.amazonaws.com"), ["https://s3.ap-southeast-1.amazonaws.com", "kho"])
        XCTAssertEqual(at("http://kho.vn"), [nil, nil])
        XCTAssertEqual(S3Drive.guess("https://s3.ap-southeast-1.amazonaws.com"), "ap-southeast-1")
        XCTAssertEqual(S3Drive.guess("https://abc.r2.cloudflarestorage.com"), "auto")
        XCTAssertEqual(S3Drive.guess("https://s3-hn1-api.longvan.vn"), "us-east-1")
    }

    func testNames() {
        XCTAssertEqual(Item(key: "a/b/").name, "b")
        XCTAssertEqual(Item.parent(of: "a/b/"), "a/")
        XCTAssertEqual(Item.parent(of: "a/c.txt"), "a/")
        XCTAssertEqual(Item.parent(of: "c.txt"), "")
        XCTAssertEqual(Site.numbered("a.b.txt", 2), "a.b (2).txt")
        XCTAssertEqual(Node.parse(Data("  \n<?xml version=\"1.0\"?><A><B>x</B></A>".utf8))?["B"], "x")
    }

    func testUpdate() {
        XCTAssertTrue(Updates.newer("2.10", than: "2.9"))
        XCTAssertFalse(Updates.newer("2.0", than: "2.0"))
        func at(_ v: String, _ u: String) -> Updates.News? { Updates.read(Data("{\"apps\":[{\"versions\":[{\"version\":\"\(v)\",\"downloadURL\":\"\(u)\",\"localizedDescription\":\"x\"}]}]}".utf8), mine: "2.0") }
        XCTAssertEqual(at("2.1", "https://kho.vn/a.ipa")?.version, "2.1")
        XCTAssertNil(at("2.0", "https://kho.vn/a.ipa"))
        XCTAssertNil(at("2.1", "http://kho.vn/a.ipa"))
        XCTAssertNil(Updates.read(Data("<html>".utf8), mine: "2.0"))
    }

    func testSafe() {
        XCTAssertNoThrow(try Net.safe(URL(string: "https://kho.vn/a")))
        XCTAssertNoThrow(try Net.safe(URL(string: "http://192.168.1.2:9000/a")))
        for u in ["http://kho.vn/a", "file:///etc", "ftp://192.168.1.2"] { XCTAssertThrowsError(try Net.safe(URL(string: u)), u) }
    }
}

/// Chạy với kho và trang thật, mở sẵn trên máy dựng. Không có thì bỏ qua.
@MainActor final class LiveTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private func need(_ k: String) throws -> String { guard let v = env[k], !v.isEmpty else { throw XCTSkip("Thiếu \(k)") }; return v }

    func testS3() async throws {
        let d = S3Drive(root: try need("THU_S3"), key: try need("THU_KEY"), secret: try need("THU_SECRET"), region: "", only: nil)
        try await run(d, bucket: "thu-ky-\(Int(Date().timeIntervalSince1970))")
        let bad = S3Drive(root: try need("THU_S3"), key: try need("THU_KEY"), secret: "sai-hoan-toan", region: "", only: nil)
        do { _ = try await bad.buckets(); XCTFail("Khoá sai mà vẫn vào được") } catch let e as Fault { XCTAssertEqual(e.text, "Secret key không đúng.") }
        // Khu vực nhập sai thì app tự tìm khu vực đúng.
        _ = try await S3Drive(root: try need("THU_S3"), key: try need("THU_KEY"), secret: try need("THU_SECRET"), region: "ap-southeast-9", only: nil).buckets()
    }

    func testWeb() async throws {
        let root = try need("THU_WEB"), mail = try need("THU_EMAIL"), pass = try need("THU_PASS")
        do { _ = try await WebDrive.enter(root, email: mail, password: "sai-mat-khau", code: ""); XCTFail("Mật khẩu sai mà vẫn vào được") } catch let e as Fault { XCTAssertEqual(e.status, 401) }
        let sid = try await WebDrive.enter(root, email: mail, password: pass, code: "")
        let d = WebDrive(root: root, session: try XCTUnwrap(sid))
        try await run(d, bucket: "thu-web-\(Int(Date().timeIntervalSince1970))")
        await d.signOut()
        do { _ = try await d.buckets(); XCTFail("Đăng xuất rồi mà vẫn đọc được") } catch let e as Fault { XCTAssertEqual(e.status, 401) }
    }

    private func finish(_ j: Job, _ t: Transfers) async throws {
        for _ in 0..<600 where j.state == .wait || j.state == .run { try await Task.sleep(nanoseconds: 200_000_000) }
        XCTAssertEqual(j.state, .done, j.key)
    }

    private func run(_ d: Drive, bucket b: String) async throws {
        try await d.makeBucket(b)
        let names = try await d.buckets().map { $0.name }
        XCTAssertTrue(names.contains(b))
        try await d.makeFolder(b, "ảnh & video/")
        let t = Transfers(), dir = "ảnh & video/"
        var big = Data(count: 70 << 20)
        for i in stride(from: 0, to: big.count, by: 4093) { big[i] = UInt8(truncatingIfNeeded: i / 4093) }

        // File nhỏ, file rỗng, file lớn gửi nhiều phần, tên có ký tự lạ.
        for (name, data) in [("a+b #1 100% é.txt", Data("xin chào".utf8)), ("rong.bin", Data()), ("lon.bin", big)] {
            let f = try Staging.spot(name)
            try data.write(to: f)
            let up = Job(up: true, bucket: b, key: dir + name, file: f, size: Int64(data.count), drive: d, account: UUID())
            t.add(up)
            try await finish(up, t)
            let down = Job(up: false, bucket: b, key: dir + name, file: f, size: Int64(data.count), drive: d, account: UUID())
            t.add(down)
            try await finish(down, t)
            XCTAssertEqual(try Data(contentsOf: down.file), data, name)
            try? FileManager.default.removeItem(at: down.file)
        }

        // Gửi trùng tên thì thêm số, không đè.
        let f = try Staging.spot("rong.bin")
        try Data("khác".utf8).write(to: f)
        let again = Job(up: true, bucket: b, key: dir + "rong.bin", file: f, size: 5, drive: d, account: UUID())
        t.add(again)
        try await finish(again, t)
        XCTAssertEqual(again.key, dir + "rong (2).bin")

        // Sao lưu ảnh: cùng tên cùng cỡ là đã gửi rồi, cùng tên khác cỡ thì đặt tên khác.
        let same = try await PhotoBackup.free(d, b, dir + "rong (2).bin", 5)
        XCTAssertNil(same)
        let other = try await PhotoBackup.free(d, b, dir + "rong.bin", 7)
        XCTAssertEqual(other, dir + "rong (3).bin")
        let fresh = try await PhotoBackup.free(d, b, dir + "chưa có.heic", 5)
        XCTAssertEqual(fresh, dir + "chưa có.heic")

        // Dừng giữa chừng thì trên kho không có file.
        let g = try Staging.spot("dung.bin")
        try big.write(to: g)
        let stop = Job(up: true, bucket: b, key: dir + "dung.bin", file: g, size: Int64(big.count), drive: d, account: UUID())
        t.add(stop)
        try await Task.sleep(nanoseconds: 60_000_000)
        t.stop(stop)
        for _ in 0..<100 where stop.state == .run { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertEqual(stop.state, .stop)
        let left = try await d.exists(b, dir + "dung.bin")
        XCTAssertFalse(left)

        // Đổi tên file, rồi cả thư mục; trùng tên thì báo và giữ nguyên.
        try await d.rename(b, dir + "rong.bin", to: "mới.bin")
        do { try await d.rename(b, dir + "lon.bin", to: "mới.bin"); XCTFail("Đè lên file khác") } catch let e as Fault { XCTAssertFalse(e.text.isEmpty) }
        try await d.rename(b, dir, to: "Kho ảnh")
        let top = try await d.list(b, "", next: nil).items.map { $0.key }
        XCTAssertEqual(top, ["Kho ảnh/"])
        let inside = Set(try await d.list(b, "Kho ảnh/", next: nil).items.map { $0.name })
        XCTAssertEqual(inside, ["a+b #1 100% é.txt", "mới.bin", "rong (2).bin", "lon.bin"])

        // Liên kết chia sẻ mở được khi không đăng nhập.
        let link = try await d.share(b, "Kho ảnh/a+b #1 100% é.txt", hours: 24)
        let (_, r) = try await URLSession.shared.data(from: link)
        XCTAssertEqual((r as? HTTPURLResponse)?.statusCode, 200)

        try await d.delete(b, ["Kho ảnh/"])
        let end = try await d.list(b, "", next: nil).items
        XCTAssertTrue(end.isEmpty)
    }
}
