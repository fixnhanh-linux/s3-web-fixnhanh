import XCTest

/// Bấm qua các màn hình như người dùng, với kho thật mở trên máy dựng.
final class FlowTests: XCTestCase {
    private let env = ProcessInfo.processInfo.environment
    private var app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }

    override func tearDown() { if (testRun?.totalFailureCount ?? 0) > 0 { snap("loi-cuoi-" + (name.contains("testWeb") ? "web" : name.contains("SignUp") ? "dang-ky" : "s3")) } }

    private func snap(_ name: String) {
        let s = XCUIScreen.main.screenshot()
        if let d = env["THU_ANH"] { try? s.pngRepresentation.write(to: URL(fileURLWithPath: d).appendingPathComponent(name + ".png")) }
    }
    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    private func see(_ e: XCUIElement, _ secs: Double = 20) { if !e.waitForExistence(timeout: secs) { snap("loi-" + (name.contains("testWeb") ? "web" : "s3")); XCTFail("Không thấy \(e)\n\(app.debugDescription)") } }
    private func tap(_ e: XCUIElement) { see(e); e.tap() }
    /// waitForNonExistence chỉ có trên Xcode mới, nên tự viết để dựng được ở mọi bản.
    private func gone(_ e: XCUIElement) -> Bool { for _ in 0..<75 { if !e.exists { return true }; usleep(200_000) }; return false }
    private func type(_ id: String, _ text: String) { let e = any(id); tap(e); e.typeText(text) }
    private func tab(_ name: String) { tap(app.tabBars.buttons[name]) }

    private func start(_ more: [String: String] = [:]) {
        app.launchEnvironment = ["THU_SACH": "1", "THU_FILE": "1"].merging(more) { $1 }
        app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
        app.launch()
        see(any("logo"))
        snap("0-logo")
        XCTAssertTrue(gone(any("logo")))
        see(any("dang-nhap"))
    }
    private func later() {
        sleep(2)
        for a in [app, XCUIApplication(bundleIdentifier: "com.apple.springboard")] {
            let b = a.buttons.matching(NSPredicate(format: "label IN %@", ["Not Now", "Để sau", "Lúc khác", "Không phải bây giờ"])).firstMatch
            if b.exists { b.tap(); sleep(1) }
        }
    }

    func testS3() throws {
        guard let root = env["THU_S3"], let key = env["THU_KEY"], let secret = env["THU_SECRET"], let bucket = env["THU_KHO"] else { throw XCTSkip("Không có kho thử") }
        start()
        snap("1-dang-nhap")
        tap(app.buttons["Khoá S3"])
        type("dia-chi", root)
        type("tai-khoan", key)
        type("mat-khau", secret + "\n")
        tap(any("dang-nhap"))
        later()
        let first = any("kho-" + bucket)
        see(first)
        snap("1b-vao-kho")
        // Bảng lưu mật khẩu nằm ở tiến trình khác, chỉ bấm được theo vị trí.
        if !first.isHittable { app.coordinate(withNormalizedOffset: CGVector(dx: 0.317, dy: 0.626)).tap(); sleep(2) }
        tap(first)

        tap(any("them"))
        snap("2-them")
        tap(app.buttons["Thư mục mới"])
        type("ten", "Hoá đơn")
        tap(app.buttons["Tạo"])
        tap(any("muc-Hoá đơn"))
        tap(any("them"))
        tap(app.buttons["Gửi file thử"])
        let file = any("muc-báo cáo thử.txt")
        see(file)
        snap("3-file")

        file.press(forDuration: 1.2)
        tap(app.buttons["Đổi tên"])
        let name = any("ten")
        tap(name)
        name.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20) + "đã sửa.txt")
        tap(app.buttons["Lưu"])
        let fixed = any("muc-đã sửa.txt")
        see(fixed)

        fixed.tap()
        see(app.buttons["Đóng"])
        sleep(3)
        snap("4-xem")
        app.buttons["Đóng"].tap()

        fixed.press(forDuration: 1.2)
        tap(app.buttons["Tải về máy"])
        tab("Đã tải")
        see(any("tep-đã sửa.txt"))
        snap("5-da-tai")
        tab("Gửi & tải")
        see(any("viec-đã sửa.txt"))
        snap("6-gui-tai")

        tab("Kho")
        fixed.press(forDuration: 1.2)
        tap(app.buttons["Xoá"])
        tap(app.buttons["Xoá"].firstMatch)
        see(app.staticTexts["Thư mục trống"])

        // Mở lại app thì vẫn đang đăng nhập.
        app.terminate()
        app.launchEnvironment = [:]
        app.launch()
        see(any("kho-" + bucket))
        snap("7-kho")
        tab("Tài khoản")
        tap(any("dang-xuat"))
        tap(app.buttons["Đăng xuất"].firstMatch)
        see(any("dang-nhap"))
    }

    /// Tạo tài khoản mới, vào thẳng app và thấy thông báo có bản mới.
    func testSignUp() throws {
        guard let root = env["THU_WEB"] else { throw XCTSkip("Không có trang thử") }
        start(["THU_BAN": "1.0"])
        tap(any("dang-ky"))
        type("dk-dia-chi", root)
        type("dk-ten", "Khach Thu")
        type("dk-email", "khach\(Int(Date().timeIntervalSince1970))@test.local")
        type("dk-mat-khau", "mat-khau-thu-1\n")
        snap("1c-dang-ky")
        tap(any("dk-tao"))
        let news = app.alerts.firstMatch
        see(news)
        // Bảng lưu mật khẩu của iPhone nằm đè lên thông báo, bấm Not Now trước.
        sleep(3)
        if !news.buttons["Để sau"].isHittable { app.coordinate(withNormalizedOffset: CGVector(dx: 0.315, dy: 0.63)).tap(); sleep(2) }
        XCTAssertTrue(news.label.hasPrefix("Có bản mới"), news.label)
        snap("13-co-ban-moi")
        tap(news.buttons["Để sau"])
        see(any("dung-luong"))
        see(app.staticTexts["Xin chào, Khach Thu"])
    }

    func testWeb() throws {
        guard let root = env["THU_WEB"], let mail = env["THU_EMAIL"], let pass = env["THU_PASS"] else { throw XCTSkip("Không có trang thử") }
        start()
        type("dia-chi", root)
        type("tai-khoan", mail)
        type("mat-khau", "sai-mat-khau\n")
        tap(any("dang-nhap"))
        see(app.staticTexts["Email hoặc mật khẩu không đúng."])
        type("mat-khau", String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20) + pass + "\n")
        tap(any("dang-nhap"))
        later()
        see(any("dung-luong"))
        snap("8-tong-quan")

        tab("Bucket")
        tap(app.navigationBars.buttons["Tạo kho"])
        type("ten", "thu-man-hinh")
        tap(app.buttons["Tạo"])
        tap(any("kho-thu-man-hinh"))
        tap(any("them"))
        tap(app.buttons["Gửi file thử"])
        let file = any("muc-báo cáo thử.txt")
        see(file)

        // Bật thùng rác, xoá file rồi lấy lại.
        tap(any("khac"))
        tap(app.buttons["Thùng rác"])
        tap(app.buttons["Bật thùng rác"])
        see(app.staticTexts["Thùng rác trống"])
        tap(app.navigationBars["Thùng rác"].buttons["Đóng"])
        see(file)
        file.press(forDuration: 1.2)
        tap(app.buttons["Xoá"])
        see(app.staticTexts["File được chuyển vào thùng rác và lấy lại được."])
        tap(app.buttons["Xoá"].firstMatch)
        see(app.staticTexts["Thư mục trống"])
        tap(any("khac"))
        tap(app.buttons["Thùng rác"])
        see(app.buttons["Khôi phục"])
        snap("9a-thung-rac")
        tap(app.buttons["Khôi phục"])
        see(app.staticTexts["Thùng rác trống"])
        tap(app.navigationBars["Thùng rác"].buttons["Đóng"])
        see(file)

        file.press(forDuration: 1.2)
        tap(app.buttons["Tạo liên kết"])
        tap(app.buttons["7 ngày"])
        sleep(3)
        snap("9-lien-ket")
        app.swipeDown(velocity: .fast)

        tab("Chia sẻ")
        see(app.staticTexts["báo cáo thử.txt"])
        snap("10-chia-se")
        tab("Access key")
        tap(app.navigationBars.buttons["Tạo key"])
        type("ten-key", "iPhone")
        tap(app.navigationBars.buttons["Tạo"])
        see(any("khoa-an"))
        tap(app.buttons["Tôi đã lưu"])
        see(app.staticTexts["iPhone"])
        snap("11-access-key")
        tab("Menu")
        snap("12-menu")

        // Bật tự sao lưu ảnh, chờ gửi hết ảnh mẫu của iPhone giả lập.
        tap(any("menu-Sao lưu ảnh"))
        let on = app.switches["sao-luu-bat"]
        see(on)
        for _ in 0..<50 where !on.isEnabled { usleep(200_000) }
        let pick = any("sao-luu-kho")
        if !"\(pick.label) \(pick.value ?? "")".contains("thu-man-hinh") { pick.tap(); tap(app.buttons["thu-man-hinh"].firstMatch); sleep(1) }
        on.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
        let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = board.buttons.matching(NSPredicate(format: "label IN %@", ["Allow Full Access", "Allow Access to All Photos", "Cho phép truy cập đầy đủ", "Cho phép toàn quyền truy cập"])).firstMatch
        if allow.waitForExistence(timeout: 15) { snap("14-hoi-quyen"); allow.tap() }
        see(app.staticTexts["Đã sao lưu hết"], 90)
        snap("15-sao-luu")
        let count = any("sao-luu-dem").label
        XCTAssertNotEqual(count, "0 / 0")
        tap(any("sao-luu-ngay"))
        see(app.staticTexts["Đã sao lưu hết"], 30)
        XCTAssertEqual(any("sao-luu-dem").label, count)
        tab("Bucket")
        app.navigationBars.buttons.firstMatch.tap()
        tap(any("kho-thu-man-hinh"))
        see(any("muc-Ảnh iPhone"))
        snap("16-anh-tren-kho")
        tab("Menu")
        app.navigationBars.buttons.firstMatch.tap()
        for m in ["Nhận file", "Gói", "Thông báo", "Hoạt động", "Gửi & tải", "Đã tải"] {
            tap(any("menu-" + m))
            see(app.navigationBars[m])
            XCTAssertFalse(app.buttons["Thử lại"].waitForExistence(timeout: 2), m)
            app.navigationBars.buttons.firstMatch.tap()
        }
        tap(any("menu-Tài khoản"))
        see(any("dang-xuat"))
    }
}
