import SwiftUI

/// Các mục của trang web, xếp như thanh dưới của trang trên điện thoại.
struct WebHome: View {
    let account: Account, web: WebDrive
    @State private var tab = "tong-quan"

    init(account: Account, web: WebDrive) {
        self.account = account
        self.web = web
    }

    var body: some View {
        TabView(selection: $tab) {
            page("tong-quan", "Tổng quan", "house.fill") { OverviewView(account: account, web: web) { tab = $0 } }
            page("bucket", "Bucket", "externaldrive.fill") { BucketsView(account: account, drive: web) }
            page("chia-se", "Chia sẻ", "link") { SharesView(web: web) }
            page("key", "Access key", "key.fill") { KeysView(web: web) }
            page("menu", "Menu", "line.3.horizontal") { MenuView(web: web) }
        }
    }

    private func page<C: View>(_ id: String, _ name: String, _ icon: String, @ViewBuilder _ content: () -> C) -> some View {
        NavigationView { content() }.navigationViewStyle(.stack).tabItem { Label(name, systemImage: icon) }.tag(id)
    }
}

/// Đọc dữ liệu rồi hiện; lỗi thì có nút thử lại, hết phiên thì mời đăng nhập lại.
struct Load<T, C: View>: View {
    private let turn: Int, load: () async throws -> T, content: (T) -> C
    @EnvironmentObject private var store: Store
    @State private var value: T?
    @State private var error = ""
    @State private var expired = false
    @State private var login = false

    init(turn: Int = 0, _ load: @escaping () async throws -> T, @ViewBuilder content: @escaping (T) -> C) {
        self.turn = turn
        self.load = load
        self.content = content
    }

    var body: some View {
        Group {
            if let v = value, !expired { content(v).refreshable { await read() } } else if !error.isEmpty {
                Blank(icon: "wifi.exclamationmark", title: expired ? "Phiên đăng nhập đã hết" : "Chưa đọc được dữ liệu", note: error, button: expired ? "Đăng nhập lại" : "Thử lại") { if expired { login = true } else { Task { await read() } } }
            } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .task(id: turn) { await read() }
        .sheet(isPresented: $login) { LoginView(again: store.current, closable: true) }
    }

    private func read() async {
        do {
            value = try await load()
            error = ""
            expired = false
        } catch is CancellationError {} catch {
            self.error = error.localizedDescription
            expired = (error as? Fault)?.status == 401
        }
    }
}

extension View {
    func card() -> some View { padding(18).frame(maxWidth: .infinity, alignment: .leading).background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20)) }
    func oops(_ text: Binding<String>) -> some View {
        alert("Không làm được", isPresented: Binding(get: { !text.wrappedValue.isEmpty }, set: { if !$0 { text.wrappedValue = "" } })) { Button("Đóng", role: .cancel) {} } message: { Text(text.wrappedValue) }
    }
}

struct OverviewView: View {
    let account: Account, web: WebDrive, go: (String) -> Void
    @State private var turn = 0

    init(account: Account, web: WebDrive, go: @escaping (String) -> Void) {
        self.account = account
        self.web = web
        self.go = go
    }

    private func read() async throws -> (WebDrive.Row, [Bucket]) {
        let me = try await web.row("/me")
        // Hết phiên thì /me vẫn trả lời, chỉ là không có người dùng.
        if me.sub("user").d.isEmpty { throw Fault(text: "Hãy đăng nhập lại để dùng tiếp.", status: 401) }
        return (me, try await web.buckets())
    }

    var body: some View {
        Load(turn: turn, { try await read() }) { data in page(data.0, data.1) }
            .navigationTitle("Tổng quan")
            .onAppear { turn += 1 }
    }

    private func page(_ me: WebDrive.Row, _ buckets: [Bucket]) -> some View {
        let use = me.sub("usage"), plan = me.sub("plan"), all = max(plan.num("quota_bytes"), 1), part = min(1, Double(use.num("bytes")) / Double(all))
        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) { Text("Xin chào, \(me.sub("user").text("name"))").font(.title3.bold()); Text("Gói \(plan.text("name"))").font(.subheadline).opacity(0.85) }
                        Spacer()
                        Image("Logo").resizable().frame(width: 52, height: 52)
                    }
                    ProgressView(value: part).tint(part > 0.9 ? Color.orange : Color.mark)
                    Text("Đã dùng \(use.num("bytes").bytes) trong \(all.bytes)").font(.subheadline.bold()).accessibilityIdentifier("dung-luong")
                }
                .foregroundColor(.white)
                .padding(20)
                .background(LinearGradient(colors: [Color(red: 0.12, green: 0.29, blue: 0.58), .brand], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 22))
                if me.sub("user").on("overQuota") { Text("Bạn đã dùng hết dung lượng. Xoá bớt file hoặc xin nâng gói để gửi tiếp.").foregroundColor(.red).card() }
                HStack(spacing: 12) {
                    stat("\(use.num("objects"))", "File")
                    stat("\(use.num("buckets"))", "Bucket")
                    stat("\(me.num("keys"))", "Key")
                }
                HStack(spacing: 12) {
                    quick("Gửi file", "arrow.up.circle.fill", "bucket")
                    quick("Chia sẻ", "link", "chia-se")
                    quick("Tạo key", "key.fill", "key")
                }
                if !buckets.isEmpty {
                    Text("Bucket của bạn").font(.headline).padding(.top, 4)
                    ForEach(buckets.prefix(5)) { b in
                        NavigationLink { FilesView(account: account, drive: web, bucket: b, prefix: "") } label: {
                            HStack(spacing: 14) {
                                Badge(icon: "externaldrive.fill")
                                VStack(alignment: .leading, spacing: 2) { Text(b.name).font(.headline); Text((b.bytes ?? 0).bytes).font(.caption).foregroundColor(.secondary) }
                                Spacer()
                                Image(systemName: "chevron.right").font(.footnote).foregroundColor(.secondary)
                            }.card()
                        }.buttonStyle(.plain)
                    }
                }
            }.padding(16)
        }.background(Color(.systemGroupedBackground))
    }

    private func stat(_ n: String, _ name: String) -> some View { VStack(alignment: .leading, spacing: 2) { Text(n).font(.title2.bold()).lineLimit(1).minimumScaleFactor(0.6); Text(name).font(.caption).foregroundColor(.secondary) }.card() }
    private func quick(_ name: String, _ icon: String, _ to: String) -> some View {
        Button { go(to) } label: { VStack(spacing: 8) { Image(systemName: icon).font(.title2); Text(name).font(.footnote.bold()) }.frame(maxWidth: .infinity).padding(.vertical, 14).background(Color.mark.opacity(0.35), in: RoundedRectangle(cornerRadius: 18)) }.foregroundColor(.brand)
    }
}

struct SharesView: View {
    let web: WebDrive
    @State private var turn = 0
    @State private var share: Shared?
    @State private var kill: WebDrive.Row?
    @State private var note = ""
    init(web: WebDrive) { self.web = web }

    var body: some View {
        Load(turn: turn, { try await web.rows("/shares") }) { l in
            if l.isEmpty { Blank(icon: "link", title: "Chưa chia sẻ file nào", note: "Mở một bucket, giữ tay vào file rồi chọn Tạo liên kết.") } else {
                List(l) { s in
                    HStack(spacing: 14) {
                        Badge(icon: s.text("key").hasSuffix("/") ? "folder.fill" : icon(s.text("key")))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(Item.name(of: s.text("key"))).font(.headline).lineLimit(2)
                            Text("\(s.text("bucket")), \(s.num("downloads")) lượt tải\(s.on("hasPassword") ? ", có mật khẩu" : "")").font(.caption).foregroundColor(.secondary)
                            Text(until(s.day("expiresAt"))).font(.caption).foregroundColor(.secondary)
                        }
                        Spacer(minLength: 0)
                        Button { if let u = URL(string: s.text("url")) { share = Shared(items: [u]) } } label: { Image(systemName: "square.and.arrow.up") }.buttonStyle(.borderless).accessibilityLabel("Gửi liên kết")
                    }
                    .swipeActions(allowsFullSwipe: false) { Button("Xoá") { kill = s }.tint(.red) }
                }
            }
        }
        .navigationTitle("Chia sẻ")
        .onAppear { turn += 1 }
        .sheet(item: $share) { ShareSheet(items: $0.items) }
        .confirmationDialog("Xoá liên kết này?", isPresented: Binding(get: { kill != nil }, set: { if !$0 { kill = nil } }), titleVisibility: .visible, presenting: kill) { s in
            Button("Xoá", role: .destructive) { Task { do { _ = try await web.ask("DELETE", "/shares/\(s.id)") } catch { note = error.localizedDescription }; turn += 1 } }
            Button("Huỷ", role: .cancel) {}
        } message: { _ in Text("Người có liên kết sẽ không tải được nữa. File vẫn còn.") }
        .oops($note)
    }
}

func until(_ d: Date?) -> String {
    guard let d = d else { return "Không hết hạn" }
    return (d < Date() ? "Đã hết hạn " : "Hết hạn ") + d.formatted(date: .numeric, time: .shortened)
}

struct KeysView: View {
    let web: WebDrive
    @State private var turn = 0
    @State private var make = false
    @State private var kill: WebDrive.Row?
    @State private var note = ""
    init(web: WebDrive) { self.web = web }

    var body: some View {
        Load(turn: turn, { try await web.rows("/keys") }) { l in
            if l.isEmpty { Blank(icon: "key", title: "Chưa có access key", note: "Key dùng để nối phần mềm khác vào kho của bạn.", button: "Tạo key") { make = true } } else {
                List(l) { k in
                    HStack(spacing: 14) {
                        Badge(icon: "key.fill")
                        VStack(alignment: .leading, spacing: 3) {
                            Text(k.text("name")).font(.headline)
                            Text(k.text("accessKey")).font(.caption.monospaced()).foregroundColor(.secondary).lineLimit(1)
                            Text((k.text("perm") == "ro" ? "Chỉ đọc" : "Đọc và ghi") + ", " + (k.on("locked") ? "bị quản trị viên khoá" : k.on("enabled") ? "đang bật" : "đang tắt")).font(.caption).foregroundColor(.secondary)
                        }
                    }
                    .contextMenu {
                        Button { UIPasteboard.general.string = k.text("accessKey") } label: { Label("Chép access key", systemImage: "doc.on.doc") }
                        if !k.on("locked") { Button { run("PATCH", k, ["enabled": !k.on("enabled")]) } label: { Label(k.on("enabled") ? "Tắt key" : "Bật key", systemImage: "power") } }
                        Button(role: .destructive) { kill = k } label: { Label("Xoá", systemImage: "trash") }
                    }
                    .swipeActions(allowsFullSwipe: false) { Button("Xoá") { kill = k }.tint(.red) }
                }
            }
        }
        .navigationTitle("Access key")
        .toolbar { ToolbarItem(placement: .primaryAction) { Button { make = true } label: { Label("Tạo key", systemImage: "plus") } } }
        .onAppear { turn += 1 }
        .sheet(isPresented: $make, onDismiss: { turn += 1 }) { NewKey(web: web) }
        .confirmationDialog("Xoá key này?", isPresented: Binding(get: { kill != nil }, set: { if !$0 { kill = nil } }), titleVisibility: .visible, presenting: kill) { k in
            Button("Xoá", role: .destructive) { run("DELETE", k, nil) }
            Button("Huỷ", role: .cancel) {}
        } message: { k in Text("Phần mềm đang dùng key \(k.text("name")) sẽ mất kết nối ngay.") }
        .oops($note)
    }

    private func run(_ method: String, _ k: WebDrive.Row, _ body: [String: Any]?) {
        Task { do { _ = try await web.ask(method, "/keys/\(k.id)", [:], body) } catch { note = error.localizedDescription }; turn += 1 }
    }
}

struct NewKey: View {
    let web: WebDrive
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var perm = "rw"
    @State private var days = 0
    @State private var busy = false
    @State private var error = ""
    @State private var made: WebDrive.Row?
    init(web: WebDrive) { self.web = web }

    var body: some View {
        NavigationView {
            Form {
                if let k = made {
                    Section { copy("Access key", k.text("accessKey"), "khoa"); copy("Secret key", k.text("secretKey"), "khoa-an") } footer: { Text("Secret key chỉ hiện một lần này. Hãy chép và cất lại trước khi đóng.") }
                    Section { Button("Tôi đã lưu") { dismiss() }.frame(maxWidth: .infinity) }
                } else {
                    Section {
                        TextField("Tên key, ví dụ Máy tính ở nhà", text: $name).accessibilityIdentifier("ten-key")
                        Picker("Quyền", selection: $perm) { Text("Đọc và ghi").tag("rw"); Text("Chỉ đọc").tag("ro") }
                        Picker("Thời hạn", selection: $days) { Text("Không hết hạn").tag(0); Text("30 ngày").tag(30); Text("90 ngày").tag(90); Text("1 năm").tag(365) }
                    } footer: { if error.isEmpty { Text("Key này dùng được với mọi bucket của bạn.") } else { Text(error).foregroundColor(.red) } }
                }
            }
            .navigationTitle(made == nil ? "Tạo key" : "Key mới")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { if made == nil { Button("Huỷ") { dismiss() }.disabled(busy) } }
                ToolbarItem(placement: .confirmationAction) { if made == nil { Button("Tạo", action: go).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty) } }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(busy || made != nil)
    }

    private func copy(_ title: String, _ text: String, _ id: String) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) { Text(title).font(.caption).foregroundColor(.secondary); Text(text).font(.footnote.monospaced()).textSelection(.enabled).accessibilityIdentifier(id) }
            Spacer()
            Button { UIPasteboard.general.string = text } label: { Image(systemName: "doc.on.doc") }.buttonStyle(.borderless).accessibilityLabel("Chép \(title)")
        }
    }

    private func go() {
        busy = true
        Task {
            do { made = WebDrive.Row(try await web.ask("POST", "/keys", [:], ["name": name, "perm": perm, "days": days]) as? [String: Any] ?? [:]) } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

struct MenuView: View {
    let web: WebDrive
    @EnvironmentObject var transfers: Transfers
    @EnvironmentObject var store: Store
    init(web: WebDrive) { self.web = web }

    var body: some View {
        List {
            Section("File") {
                item("Gửi & tải", "arrow.up.arrow.down") { TransfersView() }.badge(transfers.busy)
                item("Đã tải", "tray.and.arrow.down.fill") { SavedView() }
                if let a = store.current { item("Sao lưu ảnh", "photo.on.rectangle.angled") { PhotoBackupView(account: a, drive: web) } }
                item("Nhận file", "tray.fill") { BoxesView(web: web) }
            }
            Section("Của bạn") {
                item("Gói", "shippingbox.fill") { PlansView(web: web) }
                item("Thông báo", "bell.fill") { NoticesView(web: web) }
                item("Hoạt động", "list.bullet.rectangle") { LogsView(web: web) }
                item("Tài khoản", "person.crop.circle") { AccountView() }
            }
        }.navigationTitle("Menu")
    }

    private func item<C: View>(_ name: String, _ icon: String, @ViewBuilder _ to: @escaping () -> C) -> some View {
        NavigationLink { to() } label: { HStack(spacing: 14) { Badge(icon: icon); Text(name) } }.accessibilityIdentifier("menu-" + name)
    }
}

/// Hộp nhận file: người khác gửi file vào kho của bạn qua một liên kết.
struct BoxesView: View {
    let web: WebDrive
    @State private var turn = 0
    @State private var make = false
    @State private var share: Shared?
    @State private var kill: WebDrive.Row?
    @State private var note = ""
    init(web: WebDrive) { self.web = web }

    var body: some View {
        Load(turn: turn, { try await web.rows("/boxes") }) { l in
            if l.isEmpty { Blank(icon: "tray", title: "Chưa có hộp nhận file", note: "Tạo hộp rồi gửi liên kết cho người khác. Họ gửi file vào kho của bạn mà không cần tài khoản.", button: "Tạo hộp") { make = true } } else {
                List(l) { b in
                    HStack(spacing: 14) {
                        Badge(icon: "tray.fill")
                        VStack(alignment: .leading, spacing: 3) {
                            Text(b.text("title")).font(.headline)
                            Text("\(b.text("bucket")), đã nhận \(b.num("received")) file").font(.caption).foregroundColor(.secondary)
                            Text(until(b.day("expiresAt"))).font(.caption).foregroundColor(.secondary)
                        }
                        Spacer(minLength: 0)
                        Button { if let u = URL(string: b.text("url")) { share = Shared(items: [u]) } } label: { Image(systemName: "square.and.arrow.up") }.buttonStyle(.borderless).accessibilityLabel("Gửi liên kết")
                    }.swipeActions(allowsFullSwipe: false) { Button("Xoá") { kill = b }.tint(.red) }
                }
            }
        }
        .navigationTitle("Nhận file")
        .toolbar { ToolbarItem(placement: .primaryAction) { Button { make = true } label: { Label("Tạo hộp", systemImage: "plus") } } }
        .sheet(isPresented: $make, onDismiss: { turn += 1 }) { NewBox(web: web) }
        .sheet(item: $share) { ShareSheet(items: $0.items) }
        .confirmationDialog("Xoá hộp này?", isPresented: Binding(get: { kill != nil }, set: { if !$0 { kill = nil } }), titleVisibility: .visible, presenting: kill) { b in
            Button("Xoá", role: .destructive) { Task { do { _ = try await web.ask("DELETE", "/boxes/\(b.id)") } catch { note = error.localizedDescription }; turn += 1 } }
            Button("Huỷ", role: .cancel) {}
        } message: { _ in Text("Liên kết ngừng nhận file. File đã nhận vẫn còn trong kho.") }
        .oops($note)
    }
}

struct NewBox: View {
    let web: WebDrive
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var bucket = ""
    @State private var hours = 168
    @State private var busy = false
    @State private var error = ""
    init(web: WebDrive) { self.web = web }

    var body: some View {
        NavigationView {
            Load({ try await web.rows("/buckets") }) { l in
                if l.isEmpty { Blank(icon: "externaldrive", title: "Chưa có bucket nào", note: "Tạo bucket trước để có chỗ chứa file nhận về.") } else {
                    Form {
                        Section {
                            TextField("Tên hộp, ví dụ Nộp ảnh đám cưới", text: $title)
                            Picker("Chứa vào bucket", selection: $bucket) { ForEach(l) { Text($0.text("name")).tag($0.text("name")) } }
                            Picker("Nhận trong", selection: $hours) { Text("1 ngày").tag(24); Text("7 ngày").tag(168); Text("30 ngày").tag(720); Text("Không giới hạn").tag(0) }
                        } footer: { if !error.isEmpty { Text(error).foregroundColor(.red) } }
                    }.onAppear { if bucket.isEmpty { bucket = l[0].text("name") } }
                }
            }
            .navigationTitle("Tạo hộp nhận file")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Huỷ") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { Button("Tạo", action: go).disabled(busy || bucket.isEmpty || title.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
        }.navigationViewStyle(.stack)
    }

    private func go() {
        busy = true
        Task {
            do { _ = try await web.ask("POST", "/boxes", [:], ["title": title, "bucket": bucket, "hours": hours]); dismiss() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

struct PlansView: View {
    let web: WebDrive
    @State private var turn = 0
    @State private var ask: WebDrive.Row?
    init(web: WebDrive) { self.web = web }

    private struct Data { var plans: [WebDrive.Row], mine: String, asked: [WebDrive.Row] }
    private func read() async throws -> Data {
        let c = try await web.row("/config"), me = try await web.row("/me")
        return Data(plans: (c.d["plans"] as? [[String: Any]] ?? []).map { WebDrive.Row($0) }, mine: me.sub("plan").id, asked: try await web.rows("/plan-requests"))
    }

    var body: some View {
        Load(turn: turn, { try await read() }) { x in
            List {
                Section("Các gói") {
                    ForEach(x.plans) { p in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack { Text(p.text("name")).font(.headline); Spacer(); if p.id == x.mine { Text("Đang dùng").font(.caption.bold()).padding(.horizontal, 10).padding(.vertical, 3).background(Color.mark.opacity(0.5), in: Capsule()) } }
                            Text("\(p.num("quota_bytes").bytes), mỗi file tối đa \(p.num("max_file_bytes").bytes), \(p.num("max_buckets")) bucket, \(p.num("max_keys")) key").font(.subheadline).foregroundColor(.secondary)
                            if p.id != x.mine, p.on("requestable"), !x.asked.contains(where: { $0.text("status") == "pending" }) { Button("Xin dùng gói này") { ask = p }.buttonStyle(.bordered) }
                        }.padding(.vertical, 4)
                    }
                }
                if !x.asked.isEmpty {
                    Section("Yêu cầu của bạn") { ForEach(x.asked) { r in HStack { Text(r.text("plan")); Spacer(); Text(["pending": "Đang chờ duyệt", "approved": "Đã duyệt", "rejected": "Bị từ chối"][r.text("status")] ?? "").foregroundColor(.secondary) } } }
                }
            }
        }
        .navigationTitle("Gói")
        .sheet(item: $ask) { p in
            NameSheet(title: "Xin gói \(p.text("name"))", hint: "Bạn cần thêm dung lượng để làm gì?", button: "Gửi", note: "Viết ít nhất 10 ký tự. Quản trị viên sẽ xem và duyệt.", plain: true) { why in
                _ = try await web.ask("POST", "/plan-requests", [:], ["planId": p.num("id"), "reason": why])
                turn += 1
            }
        }
    }
}

struct NoticesView: View {
    let web: WebDrive
    init(web: WebDrive) { self.web = web }
    var body: some View {
        Load({ () async throws -> [WebDrive.Row] in
            let l = try await web.rows("/notifications")
            _ = try? await web.ask("POST", "/notifications/read")
            return l
        }) { l in
            if l.isEmpty { Blank(icon: "bell", title: "Chưa có thông báo") } else {
                List(l) { n in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(n.text("title")).font(.headline)
                        if !n.text("body").isEmpty { Text(n.text("body")).font(.subheadline) }
                        Text(n.day("created_at")?.formatted(date: .numeric, time: .shortened) ?? "").font(.caption).foregroundColor(.secondary)
                    }.listRowBackground(n.on("read") ? nil : Color.mark.opacity(0.25))
                }
            }
        }.navigationTitle("Thông báo")
    }
}

struct LogsView: View {
    let web: WebDrive
    init(web: WebDrive) { self.web = web }
    private static let names = ["register": "Tạo tài khoản", "login": "Đăng nhập", "password.change": "Đổi mật khẩu", "password.reset": "Đặt lại mật khẩu", "2fa.enable": "Bật xác thực 2 bước", "2fa.disable": "Tắt xác thực 2 bước", "plan.request": "Xin nâng gói", "bucket.create": "Tạo bucket", "bucket.update": "Sửa bucket", "bucket.delete": "Xoá bucket", "file.upload": "Tải lên", "file.delete": "Xoá file", "file.move": "Di chuyển", "file.copy": "Sao chép", "file.rename": "Đổi tên", "file.restore": "Khôi phục", "trash.purge": "Dọn thùng rác", "key.create": "Tạo key", "key.enable": "Bật key", "key.disable": "Tắt key", "key.delete": "Xoá key", "share.create": "Chia sẻ", "box.create": "Tạo hộp nhận file", "box.receive": "Nhận file", "drop.create": "Gửi file nhanh"]
    var body: some View {
        Load({ try await web.rows("/logs") }) { l in
            if l.isEmpty { Blank(icon: "list.bullet", title: "Chưa có hoạt động") } else {
                List(l) { x in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(LogsView.names[x.text("action")] ?? "Thao tác khác").font(.headline)
                        if !x.text("detail").isEmpty { Text(x.text("detail")).font(.subheadline).lineLimit(3) }
                        Text(x.day("created_at")?.formatted(date: .numeric, time: .shortened) ?? "").font(.caption).foregroundColor(.secondary)
                    }
                }
            }
        }.navigationTitle("Hoạt động")
    }
}
