import SwiftUI

@main struct FixNhanhApp: App {
    @StateObject private var store = Store()
    @StateObject private var transfers = Transfers()
    @StateObject private var updates = Updates()
    @State private var splash = true
    @Environment(\.scenePhase) private var phase

    init() { PhotoBackup.register() } // iPhone bắt đăng ký trước khi app mở xong

    var body: some Scene {
        WindowGroup {
            ZStack {
                if let a = store.current { Home(account: a) } else { LoginView() }
                if splash { Splash().transition(.opacity).zIndex(1) }
            }
                .task {
                    var wait: UInt64 = 1_300_000_000
                    #if DEBUG
                    if Debug.clean { wait = 8_000_000_000 } // đủ lâu để bài thử nhìn thấy
                    #endif
                    try? await Task.sleep(nanoseconds: wait)
                    withAnimation(.easeOut(duration: 0.35)) { splash = false }
                }
                .onChange(of: phase) { p in
                    if p == .active { PhotoBackup.shared.start() } else if p == .background { PhotoBackup.shared.schedule() }
                }
                .onChange(of: store.current?.id) { _ in PhotoBackup.shared.start() }
                .modifier(UpdateAlert(updates: updates, account: store.current?.id))
                .environmentObject(updates)
                .environmentObject(store)
                .environmentObject(transfers)
                .tint(.brand)
        }
    }
}

extension Color {
    static let brand = Color(red: 0.145, green: 0.388, blue: 0.769) // màu của trang web, #2563c4
    static let mark = Color(red: 0.608, green: 0.863, blue: 1)
}

/// Màn hình logo khi mở app, nối liền với màn hình chờ của iPhone.
struct Splash: View {
    @State private var up = false
    var body: some View {
        ZStack {
            Color("LogoNen")
            Image("Logo").resizable().frame(width: 160, height: 160)
            Text("FixNhanh S3").font(.title.bold()).foregroundColor(.white).offset(y: 110).opacity(up ? 1 : 0)
        }
        .ignoresSafeArea()
        .onAppear { withAnimation(.easeOut(duration: 0.5)) { up = true } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("FixNhanh S3")
        .accessibilityIdentifier("logo")
    }
}

/// Các kho đã đăng nhập và kho đang mở.
@MainActor final class Store: ObservableObject {
    @Published private(set) var accounts: [Account]
    @Published private(set) var current: Account?
    private var drives: [UUID: Drive] = [:]

    init() {
        Staging.clear()
        #if DEBUG
        if Debug.clean { Vault.save([]); for k in ["trang", "bo-qua"] { UserDefaults.standard.removeObject(forKey: k) } }
        #endif
        let l = Vault.load(), last = UserDefaults.standard.string(forKey: "dang-mo")
        accounts = l
        current = l.first { $0.id.uuidString == last } ?? l.first
    }

    func drive(_ a: Account) -> Drive {
        if let d = drives[a.id] { return d }
        let d = a.drive()
        drives[a.id] = d
        return d
    }

    /// Thử đọc kho trước, đúng mới lưu.
    func add(_ new: Account) async throws {
        _ = try await new.drive().buckets()
        var a = new
        if let old = accounts.first(where: { $0.same(new) }) { a.id = old.id }
        let l = accounts.filter { $0.id != a.id } + [a]
        guard Vault.save(l) else { throw Fault(text: "iPhone không cho lưu khoá đăng nhập. Hãy khởi động lại máy rồi thử lại.") }
        drives[a.id] = nil
        accounts = l
        open(a)
    }

    func open(_ a: Account) {
        current = a
        UserDefaults.standard.set(a.id.uuidString, forKey: "dang-mo")
    }

    func remove(_ a: Account) {
        let d = drive(a)
        Task { await d.signOut() }
        drives[a.id] = nil
        accounts.removeAll { $0.id == a.id }
        Vault.save(accounts)
        if current?.id == a.id { if let n = accounts.first { open(n) } else { current = nil } }
    }
}

/// Bản chép tạm của file sắp gửi. Mỗi file nằm trong một thư mục riêng.
enum Staging {
    static let root = FileManager.default.temporaryDirectory.appendingPathComponent("gui", isDirectory: true)
    static func clear() { try? FileManager.default.removeItem(at: root) }
    static func spot(_ name: String) throws -> URL {
        let dir = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return Site.free(name, in: dir)
    }
    static func copy(_ from: URL, name: String? = nil) throws -> URL {
        let to = try spot(name ?? from.lastPathComponent)
        try FileManager.default.copyItem(at: from, to: to)
        return to
    }
}

#if DEBUG
enum Debug {
    static let clean = ProcessInfo.processInfo.environment["THU_SACH"] == "1"
    static let files = ProcessInfo.processInfo.environment["THU_FILE"] == "1"
}
#endif

struct Home: View {
    let account: Account
    @EnvironmentObject var store: Store
    @EnvironmentObject var transfers: Transfers

    var body: some View {
        if let w = store.drive(account) as? WebDrive { WebHome(account: account, web: w).id(account) } else { direct }
    }

    /// Đăng nhập bằng khoá S3 thì chỉ có kho, không có các mục của trang.
    private var direct: some View {
        TabView {
            NavigationView { BucketsView(account: account, drive: store.drive(account)) }
                .navigationViewStyle(.stack)
                .id(account)
                .tabItem { Label("Kho", systemImage: "externaldrive.fill") }
            NavigationView { TransfersView() }
                .navigationViewStyle(.stack)
                .badge(transfers.busy)
                .tabItem { Label("Gửi & tải", systemImage: "arrow.up.arrow.down") }
            NavigationView { SavedView() }
                .navigationViewStyle(.stack)
                .tabItem { Label("Đã tải", systemImage: "tray.and.arrow.down.fill") }
            NavigationView { AccountView() }
                .navigationViewStyle(.stack)
                .tabItem { Label("Tài khoản", systemImage: "person.crop.circle") }
        }
    }
}
