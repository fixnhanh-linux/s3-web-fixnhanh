import AVKit
import SwiftUI

enum Sort: String, CaseIterable {
    case name = "Tên", date = "Mới nhất", size = "Lớn nhất"
}

struct FilesView: View {
    let account: Account, drive: Drive, bucket: Bucket, prefix: String
    @EnvironmentObject var transfers: Transfers
    @AppStorage("sap-xep") private var sort = Sort.name
    @State private var items: [Item] = []
    @State private var next: String?
    @State private var loaded = false
    @State private var loading = false
    @State private var error = ""
    @State private var find = ""
    @State private var mode = EditMode.inactive
    @State private var picked = Set<String>()
    @State private var sheet: Sheet?
    @State private var kill: [Item] = []
    @State private var link: Item?
    @State private var note = ""
    @State private var busy = ""
    @State private var importing = false
    @State private var versioned: Bool

    init(account: Account, drive: Drive, bucket: Bucket, prefix: String) {
        self.account = account
        self.drive = drive
        self.bucket = bucket
        self.prefix = prefix
        _versioned = State(initialValue: bucket.versioned)
    }

    enum Sheet: Identifiable {
        case folder, trash, rename(Item), photos, camera, open(Item), share(Shared)
        var id: String {
            switch self {
            case .folder: return "folder"
            case .trash: return "trash"
            case .rename(let i): return "rename" + i.key
            case .photos: return "photos"
            case .camera: return "camera"
            case .open(let i): return "open" + i.key
            case .share(let s): return s.id.uuidString
            }
        }
    }

    /// Thư mục con mở ra phải biết thùng rác vừa được bật.
    private var inner: Bucket { var b = bucket; b.versioned = versioned; return b }

    private var shown: [Item] {
        let l = find.isEmpty ? items : items.filter { $0.name.localizedStandardContains(find) }
        return l.sorted { a, b in
            if a.isFolder != b.isFolder { return a.isFolder }
            switch sort {
            case .date where a.modified != b.modified: return (a.modified ?? .distantPast) > (b.modified ?? .distantPast)
            case .size where a.size != b.size: return a.size > b.size
            default: return a.name.localizedStandardCompare(b.name) == .orderedAscending
            }
        }
    }

    var body: some View {
        content
            .navigationTitle(prefix.isEmpty ? bucket.name : Item.name(of: prefix))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $find, prompt: "Tìm trong thư mục này")
            .toolbar { tools }
            .environment(\.editMode, $mode)
            .overlay(alignment: .bottom) { if !busy.isEmpty { Label { Text(busy) } icon: { ProgressView() }.padding(12).background(.regularMaterial, in: Capsule()).padding(.bottom, 12) } }
            .safeAreaInset(edge: .bottom) { BusyBar() }
            .task { if !loaded { await load() } }
            .onChange(of: transfers.landed) { _ in Task { await load() } }
            .sheet(item: $sheet) { s in show(s) }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.item], allowsMultipleSelection: true) { r in
                switch r {
                case .success(let l): bring(l)
                case .failure(let e): note = e.localizedDescription
                }
            }
            .confirmationDialog(killTitle, isPresented: Binding(get: { !kill.isEmpty }, set: { if !$0 { kill = [] } }), titleVisibility: .visible, presenting: kill) { l in
                Button("Xoá", role: .destructive) { erase(l) }
                Button("Huỷ", role: .cancel) {}
            } message: { l in Text((l.contains { $0.isFolder } ? "Mọi file bên trong thư mục cũng bị xoá. " : "") + (versioned ? "File được chuyển vào thùng rác và lấy lại được." : "File có thể không lấy lại được.")) }
            .confirmationDialog("Liên kết mở được trong bao lâu?", isPresented: Binding(get: { link != nil }, set: { if !$0 { link = nil } }), titleVisibility: .visible, presenting: link) { i in
                ForEach(account.kind == .s3 ? [1, 24, 168] : [24, 168, 720], id: \.self) { h in Button(h == 1 ? "1 giờ" : "\(h / 24) ngày") { share(i, h) } }
                Button("Huỷ", role: .cancel) {}
            } message: { _ in Text("Ai có liên kết cũng tải được file, không cần đăng nhập.") }
            .alert("Không làm được", isPresented: Binding(get: { !note.isEmpty }, set: { if !$0 { note = "" } })) { Button("Đóng", role: .cancel) {} } message: { Text(note) }
    }

    private var killTitle: String { kill.count == 1 ? "Xoá \(kill[0].name)?" : "Xoá \(kill.count) mục?" }

    @ViewBuilder private var content: some View {
        if items.isEmpty && !error.isEmpty {
            Blank(icon: "wifi.exclamationmark", title: "Chưa đọc được thư mục", note: error, button: "Thử lại") { Task { await load() } }
        } else if items.isEmpty && !loaded {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if items.isEmpty && next == nil {
            Blank(icon: "folder", title: "Thư mục trống", note: bucket.canWrite ? "Bấm dấu + để gửi ảnh, video hoặc file." : "")
        } else {
            List(selection: $picked) {
                ForEach(shown) { row($0) }
                if next != nil {
                    HStack { Spacer(); ProgressView(); Spacer() }.id("them-\(items.count)").onAppear { Task { await more() } }
                } else if shown.isEmpty { Text("Không có mục nào khớp.").foregroundColor(.secondary) }
            }
            .listStyle(.plain)
            .refreshable { await load() }
        }
    }

    @ViewBuilder private func row(_ i: Item) -> some View {
        Group {
            if i.isFolder {
                NavigationLink { FilesView(account: account, drive: drive, bucket: inner, prefix: i.key) } label: { Row(item: i, bucket: bucket.name, drive: drive) }
            } else if mode == .active { Row(item: i, bucket: bucket.name, drive: drive) } else {
                Button { sheet = .open(i) } label: { Row(item: i, bucket: bucket.name, drive: drive) }.buttonStyle(.plain)
            }
        }
        .accessibilityIdentifier("muc-" + i.name)
        .contextMenu {
            if !i.isFolder {
                Button { take([i]) } label: { Label("Tải về máy", systemImage: "arrow.down.circle") }
                Button { link = i } label: { Label("Tạo liên kết", systemImage: "link") }
            }
            if bucket.canWrite {
                Button { sheet = .rename(i) } label: { Label("Đổi tên", systemImage: "pencil") }
                Button(role: .destructive) { kill = [i] } label: { Label("Xoá", systemImage: "trash") }
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if bucket.canWrite { Button { kill = [i] } label: { Label("Xoá", systemImage: "trash") }.tint(.red) }
            if !i.isFolder { Button { take([i]) } label: { Label("Tải", systemImage: "arrow.down") }.tint(.brand) }
        }
    }

    @ToolbarContentBuilder private var tools: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if mode == .active {
                Button("Xong") { mode = .inactive; picked = [] }
            } else {
                if bucket.canWrite {
                    Menu {
                        Button { sheet = .photos } label: { Label("Ảnh và video", systemImage: "photo.on.rectangle") }
                        if UIImagePickerController.isSourceTypeAvailable(.camera) { Button { sheet = .camera } label: { Label("Chụp ảnh, quay video", systemImage: "camera") } }
                        Button { importing = true } label: { Label("Chọn file", systemImage: "doc") }
                        Button { sheet = .folder } label: { Label("Thư mục mới", systemImage: "folder.badge.plus") }
                        #if DEBUG
                        if Debug.files { Button("Gửi file thử") { trial() } }
                        #endif
                    } label: { Label("Thêm", systemImage: "plus.circle.fill") }.accessibilityIdentifier("them")
                }
                Menu {
                    Button { mode = .active } label: { Label("Chọn nhiều", systemImage: "checkmark.circle") }.disabled(items.isEmpty)
                    if bucket.owned { Button { sheet = .trash } label: { Label("Thùng rác", systemImage: "trash") } }
                    Picker("Sắp xếp", selection: $sort) { ForEach(Sort.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
                } label: { Label("Khác", systemImage: "ellipsis.circle") }.accessibilityIdentifier("khac")
            }
        }
        ToolbarItemGroup(placement: .bottomBar) {
            if mode == .active {
                Button("Tải về") { take(chosen.filter { !$0.isFolder }); mode = .inactive; picked = [] }.disabled(!chosen.contains { !$0.isFolder })
                Spacer()
                Text("Đã chọn \(picked.count)").font(.footnote)
                Spacer()
                if bucket.canWrite { Button("Xoá", role: .destructive) { kill = chosen }.disabled(picked.isEmpty) }
            }
        }
    }

    private var chosen: [Item] { items.filter { picked.contains($0.key) } }

    @ViewBuilder private func show(_ s: Sheet) -> some View {
        switch s {
        case .folder:
            NameSheet(title: "Thư mục mới", hint: "Tên thư mục", button: "Tạo") { n in
                if items.contains(where: { $0.name == n }) { throw Fault(text: "Ở đây đã có mục tên \(n).") }
                try await drive.makeFolder(bucket.name, prefix + n)
                await load()
            }
        case .trash:
            if let w = drive as? WebDrive { TrashView(web: w, bucket: bucket.name, on: $versioned) { Task { await load() } } }
        case .rename(let i):
            NameSheet(title: "Đổi tên", hint: "Tên mới", button: "Lưu", note: i.isFolder ? "Thư mục nhiều file thì mất một lúc, đừng tắt app." : "", name: i.name) { n in
                if n != i.name { try await drive.rename(bucket.name, i.key, to: n) }
                await load()
            }
        case .photos: PhotoPicker(start: { busy = "Đang chuẩn bị file…" }, done: { queue($0, $1) }).ignoresSafeArea()
        case .camera: CameraPicker { queue($0, $1) }.ignoresSafeArea()
        case .open(let i): OpenView(drive: drive, bucket: bucket.name, item: i)
        case .share(let x): ShareSheet(items: x.items)
        }
    }

    // MARK: Việc

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            let p = try await drive.list(bucket.name, prefix, next: nil)
            items = p.items
            next = p.next
            error = ""
            loaded = true
            picked.formIntersection(Set(items.map { $0.key }))
        } catch is CancellationError {} catch {
            self.error = error.localizedDescription
            if loaded { note = self.error }
        }
    }

    private func more() async {
        guard let n = next, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let p = try await drive.list(bucket.name, prefix, next: n)
            guard next == n else { return } // danh sách vừa được đọc lại từ đầu
            let had = Set(items.map { $0.key })
            items += p.items.filter { !had.contains($0.key) }
            next = p.next
        } catch is CancellationError {} catch { next = nil; note = error.localizedDescription + " Danh sách chưa đủ, kéo xuống để đọc lại." }
    }

    private func erase(_ l: [Item]) {
        busy = "Đang xoá…"
        mode = .inactive
        picked = []
        Task {
            do { try await drive.delete(bucket.name, l.map { $0.key }) } catch { note = error.localizedDescription }
            busy = ""
            await load()
        }
    }

    private func take(_ l: [Item]) {
        for i in l { transfers.add(Job(up: false, bucket: bucket.name, key: i.key, file: Transfers.docs, size: i.size, drive: drive, account: account.id)) }
    }

    private func share(_ i: Item, _ hours: Int) {
        busy = "Đang tạo liên kết…"
        Task {
            do { let u = try await drive.share(bucket.name, i.key, hours: hours); sheet = .share(Shared(items: [u])) } catch { note = error.localizedDescription }
            busy = ""
        }
    }

    /// Chép file ra chỗ tạm trước khi gửi, vì iPhone chỉ cho đọc file gốc trong chốc lát.
    private func bring(_ l: [URL]) {
        busy = "Đang chuẩn bị file…"
        Task.detached {
            var ok: [URL] = [], bad = 0
            for u in l {
                let open = u.startAccessingSecurityScopedResource()
                if let f = try? Staging.copy(u) { ok.append(f) } else { bad += 1 }
                if open { u.stopAccessingSecurityScopedResource() }
            }
            let files = ok, failed = bad
            await MainActor.run { queue(files, failed) }
        }
    }

    private func queue(_ l: [URL], _ failed: Int) {
        busy = ""
        for f in l {
            let size = (try? FileManager.default.attributesOfItem(atPath: f.path)[.size] as? NSNumber)?.int64Value ?? 0
            transfers.add(Job(up: true, bucket: bucket.name, key: prefix + f.lastPathComponent.precomposedStringWithCanonicalMapping, file: f, size: size, drive: drive, account: account.id))
        }
        if failed > 0 { note = "\(failed) file không đọc được nên chưa gửi. Kiểm tra dung lượng trống của iPhone rồi thử lại." }
    }

    #if DEBUG
    private func trial() {
        guard let f = try? Staging.spot("báo cáo thử.txt") else { return }
        try? Data("Xin chào từ iPhone".utf8).write(to: f)
        queue([f], 0)
    }
    #endif
}

struct Row: View {
    let item: Item, bucket: String, drive: Drive
    var body: some View {
        HStack(spacing: 12) {
            Thumb(item: item, bucket: bucket, drive: drive)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name).lineLimit(2)
                if !item.isFolder { Text([item.size.bytes, item.modified?.formatted(date: .numeric, time: .shortened)].compactMap { $0 }.joined(separator: ", ")).font(.caption).foregroundColor(.secondary) }
            }
            Spacer(minLength: 0)
        }.contentShape(Rectangle())
    }
}

/// Ảnh nhỏ của file ảnh dưới 8 MB, còn lại là biểu tượng.
struct Thumb: View {
    let item: Item, bucket: String, drive: Drive
    @State private var image: UIImage?
    private static let cache = NSCache<NSString, UIImage>()

    init(item: Item, bucket: String, drive: Drive) {
        self.item = item
        self.bucket = bucket
        self.drive = drive
    }

    var body: some View {
        Group {
            if let i = image { Image(uiImage: i).resizable().scaledToFill() } else { Image(systemName: item.isFolder ? "folder.fill" : icon(item.name)).font(.title3).foregroundColor(item.isFolder ? .brand : .secondary) }
        }
        .frame(width: 42, height: 42)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .task(id: item) {
            guard item.isPicture, item.size < 8 << 20 else { return }
            let id = "\(bucket)/\(item.key)/\(item.tag)" as NSString
            if let i = Thumb.cache.object(forKey: id) { image = i; return }
            image = nil
            guard let u = try? await drive.link(bucket, item.key), let (d, r) = try? await Net.send(URLRequest(url: u)), r.statusCode == 200, let full = UIImage(data: d), full.size.width > 0, full.size.height > 0 else { return }
            let k = 126 / min(full.size.width, full.size.height)
            guard let i = await full.byPreparingThumbnail(ofSize: CGSize(width: full.size.width * k, height: full.size.height * k)), !Task.isCancelled else { return }
            Thumb.cache.setObject(i, forKey: id)
            image = i
        }
    }
}

/// Mở file: video và nhạc phát ngay, loại khác tải về chỗ tạm rồi xem.
struct OpenView: View {
    let drive: Drive, bucket: String, item: Item
    @EnvironmentObject var transfers: Transfers
    @Environment(\.dismiss) private var dismiss
    @State private var file: URL?
    @State private var player: AVPlayer?
    @State private var part = 0.0
    @State private var error = ""
    @State private var go = false

    init(drive: Drive, bucket: String, item: Item) {
        self.drive = drive
        self.bucket = bucket
        self.item = item
    }

    var body: some View {
        NavigationView {
            Group {
                if let p = player { VideoPlayer(player: p) } else if let f = file { QuickView(url: f) } else if !error.isEmpty {
                    Blank(icon: "exclamationmark.triangle", title: "Chưa mở được file", note: error)
                } else if item.size > 100 << 20 && !go && !media {
                    Blank(icon: icon(item.name), title: item.name, note: "File \(item.size.bytes), xem thì phải tải hết về trước.", button: "Tải để xem") { go = true }
                } else { VStack(spacing: 12) { ProgressView(value: part).frame(maxWidth: 220); Text("Đang mở \(item.size.bytes)…").font(.footnote).foregroundColor(.secondary) } }
            }
            .navigationTitle(item.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
        .navigationViewStyle(.stack)
        .task(id: go) { if item.size <= 100 << 20 || go || media { await open() } }
        .onDisappear {
            player?.pause()
            if let f = file { try? FileManager.default.removeItem(at: f.deletingLastPathComponent()) }
        }
    }

    private var media: Bool { ["mp4", "mov", "m4v", "mp3", "m4a", "wav", "aac"].contains((item.name as NSString).pathExtension.lowercased()) }

    private func open() async {
        guard file == nil, player == nil else { return }
        do {
            if media {
                let u = try await drive.link(bucket, item.key)
                try Net.safe(u)
                try? AVAudioSession.sharedInstance().setCategory(.playback)
                player = AVPlayer(url: u)
                player?.play()
                return
            }
            let f = try await Transfers.fetch(drive, bucket, item.key) { p in Task { @MainActor in part = p } }
            let to = try Staging.spot(item.name)
            try FileManager.default.moveItem(at: f, to: to)
            file = to
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}
