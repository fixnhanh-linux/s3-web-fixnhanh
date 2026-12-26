import SwiftUI

/// Báo khi trang có bản app mới. Apple không cho app tự thay mã của mình, nên việc cài giao cho SideStore hoặc AltStore ngay trên máy.
@MainActor final class Updates: ObservableObject {
    struct News: Equatable { var version: String, note: String, file: URL }
    @Published private(set) var news: News?
    @Published var ask = false
    @Published private(set) var busy = false
    static let mine: String = {
        #if DEBUG
        if let v = ProcessInfo.processInfo.environment["THU_BAN"] { return v } // giả làm bản cũ để thử thông báo
        #endif
        return Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    }()
    private var last = Date.distantPast

    /// Trang đã đăng nhập lần trước, hoặc trang điền sẵn khi dựng app.
    static var site: String { UserDefaults.standard.string(forKey: "trang") ?? Bundle.main.object(forInfoDictionaryKey: "ServerURL") as? String ?? "" }

    nonisolated static func newer(_ a: String, than b: String) -> Bool { a.compare(b, options: .numeric) == .orderedDescending }

    nonisolated static func read(_ d: Data, mine: String) -> News? {
        guard let x = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let app = (x["apps"] as? [[String: Any]])?.first, let v = (app["versions"] as? [[String: Any]])?.first,
              let n = v["version"] as? String, newer(n, than: mine), let u = (v["downloadURL"] as? String).flatMap({ URL(string: $0) }), (try? Net.safe(u)) != nil else { return nil }
        return News(version: n, note: v["localizedDescription"] as? String ?? "", file: u)
    }

    /// Hỏi tối đa sáu giờ một lần; mất mạng hay trang cũ chưa có mục này thì im lặng.
    func check(now: Bool = false) async {
        guard now || Date().timeIntervalSince(last) > 6 * 3600, !busy, let u = URL(string: Updates.site + "/tai/iphone.json"), u.host != nil else { return }
        busy = true
        defer { busy = false }
        guard let (d, r) = try? await Net.send(URLRequest(url: u)), r.statusCode == 200 else { return }
        last = Date()
        news = Updates.read(d, mine: Updates.mine)
        if let n = news, now || UserDefaults.standard.string(forKey: "bo-qua") != n.version { ask = true }
    }

    func later() { UserDefaults.standard.set(news?.version, forKey: "bo-qua") }

    /// Địa chỉ mở trình cài đặt có sẵn trên máy, nil khi chưa có.
    func installer() -> URL? {
        guard let n = news else { return nil }
        for s in ["sidestore", "altstore"] {
            if let u = URL(string: "\(s)://install?url=\(Signer.enc(n.file.absoluteString))"), UIApplication.shared.canOpenURL(u) { return u }
        }
        return nil
    }
}

struct UpdateAlert: ViewModifier {
    @ObservedObject var updates: Updates
    let account: UUID?
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL

    init(updates: Updates, account: UUID?) {
        self.updates = updates
        self.account = account
    }

    func body(content: Content) -> some View {
        content
            .onChange(of: phase) { p in if p == .active { Task { await updates.check() } } }
            .task(id: account) { await updates.check() } // mở app, và ngay sau khi đăng nhập
            .alert("Có bản mới \(updates.news?.version ?? "")", isPresented: $updates.ask, presenting: updates.news) { n in
                if let u = updates.installer() { Button("Cập nhật") { openURL(u) } } else { Button("Chép liên kết tải") { UIPasteboard.general.string = n.file.absoluteString } }
                Button("Để sau", role: .cancel) { updates.later() }
            } message: { n in
                Text(n.note + (updates.installer() == nil ? "\n\nMáy này chưa có SideStore nên chưa cập nhật thẳng được. Kho đã đăng nhập và file đã tải vẫn giữ nguyên khi cài đè bản mới." : "\n\nKho đã đăng nhập và file đã tải vẫn giữ nguyên."))
            }
    }
}
