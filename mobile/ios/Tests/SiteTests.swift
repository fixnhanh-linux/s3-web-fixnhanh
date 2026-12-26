import XCTest
@testable import FixNhanhS3

final class SiteTests: XCTestCase {
    func testClean() {
        for (a, b) in [("kho.vn", "https://kho.vn"), (" HTTPS://Kho.vn/abc?x=1 ", "https://kho.vn"), ("192.168.1.9:8088", "http://192.168.1.9:8088"), ("http://may.local:80", "http://may.local:80"), ("localhost:8088", "http://localhost:8088")] {
            XCTAssertEqual(Site.clean(a), b, a)
        }
        for a in ["", "http://kho.vn", "http://192.168.1.9.kho.vn", "javascript://x", "https://a:b@kho.vn", "file:///etc", "http://172.32.0.1"] { XCTAssertNil(Site.clean(a), a) }
    }

    func testSame() {
        func same(_ u: String) -> Bool { Site.same(URL(string: u), as: "https://kho.vn") }
        XCTAssertTrue(same("https://kho.vn/files"))
        XCTAssertTrue(same("https://KHO.vn:443/"))
        for u in ["http://kho.vn/", "https://kho.vn.xau.com/", "https://kho.vn:8443/", "https://kho.vn@xau.com/", "about:blank"] { XCTAssertFalse(same(u), u) }
        XCTAssertFalse(Site.same(URL(string: "https://kho.vn"), as: ""))
    }

    func testFree() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertEqual(Site.free("báo cáo.pdf", in: dir).lastPathComponent, "báo cáo.pdf")
        try Data().write(to: dir.appendingPathComponent("a.txt"))
        XCTAssertEqual(Site.free("a.txt", in: dir).lastPathComponent, "a (2).txt")
        XCTAssertEqual(Site.free("../../a.txt", in: dir).lastPathComponent, "a (2).txt")
        for n in ["..", ".", "", "/"] { XCTAssertEqual(Site.free(n, in: dir).lastPathComponent, "file") }
    }
}
