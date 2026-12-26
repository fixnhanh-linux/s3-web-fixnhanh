import SwiftUI

struct TransfersView: View {
    @EnvironmentObject var transfers: Transfers
    var body: some View {
        Group {
            if transfers.jobs.isEmpty { Blank(icon: "arrow.up.arrow.down", title: "Chưa có file nào", note: "File đang gửi lên hoặc tải về hiện ở đây.") } else {
                List {
                    Section { ForEach(transfers.jobs) { JobRow(job: $0) } } footer: { Text("Giữ app mở tới khi xong. Rời app quá nửa phút thì iPhone có thể dừng việc gửi, khi đó bấm Thử lại.") }
                }
            }
        }
        .navigationTitle("Gửi & tải")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button("Dừng tất cả", role: .destructive) { transfers.stopAll() }.disabled(transfers.busy == 0)
                    Button("Dọn mục đã xong") { transfers.tidy() }.disabled(transfers.jobs.count == transfers.busy)
                } label: { Label("Khác", systemImage: "ellipsis.circle") }
            }
        }
    }
}

struct JobRow: View {
    @ObservedObject var job: Job
    @EnvironmentObject var transfers: Transfers
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: mark).foregroundColor(tone).font(.title3)
            VStack(alignment: .leading, spacing: 3) {
                Text(job.name).lineLimit(1)
                if job.state == .run { ProgressView(value: min(max(job.part, 0), 1)) }
                Text(text).font(.caption).foregroundColor(.secondary)
            }
            Spacer(minLength: 0)
            switch job.state {
            case .run, .wait: Button { transfers.stop(job) } label: { Image(systemName: "xmark.circle.fill") }.accessibilityLabel("Dừng")
            case .stop, .fail: Button("Thử lại") { transfers.retry(job) }
            case .done: EmptyView()
            }
        }
        .buttonStyle(.borderless)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("viec-" + job.name)
    }

    private var mark: String {
        switch job.state {
        case .done: return "checkmark.circle.fill"
        case .fail: return "exclamationmark.circle.fill"
        case .stop: return "stop.circle"
        default: return job.up ? "arrow.up.circle" : "arrow.down.circle"
        }
    }
    private var tone: Color {
        switch job.state {
        case .done: return .brand
        case .fail: return .red
        default: return .secondary
        }
    }
    private var text: String {
        switch job.state {
        case .wait: return "Đang chờ, \(job.size.bytes)"
        case .run: return "\(Int(job.part * 100))% của \(job.size.bytes)"
        case .done: return job.up ? "Đã gửi vào \(job.bucket)" : "Đã tải, xem ở mục Đã tải"
        case .stop: return "Đã dừng"
        case .fail(let e): return e
        }
    }
}

/// File đã tải về, cũng thấy được trong ứng dụng Tệp.
struct SavedView: View {
    @EnvironmentObject var transfers: Transfers
    @State private var files: [URL] = []
    @State private var open: Local?
    @State private var share: Shared?
    @State private var kill: URL?
    struct Local: Identifiable { var url: URL; var id: URL { url } }

    var body: some View {
        Group {
            if files.isEmpty { Blank(icon: "tray", title: "Chưa tải file nào", note: "File tải về nằm ở đây và trong ứng dụng Tệp, mục Trên iPhone, FixNhanh S3.") } else {
                List(files, id: \.self) { f in
                    Button { open = Local(url: f) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: icon(f.lastPathComponent)).frame(width: 30).foregroundColor(.secondary)
                            VStack(alignment: .leading) {
                                Text(f.lastPathComponent).lineLimit(2)
                                Text(Int64((try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0).bytes).font(.caption).foregroundColor(.secondary)
                            }
                            Spacer(minLength: 0)
                        }.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("tep-" + f.lastPathComponent)
                    .swipeActions(allowsFullSwipe: false) {
                        Button { kill = f } label: { Label("Xoá", systemImage: "trash") }.tint(.red)
                        Button { share = Shared(items: [f]) } label: { Label("Gửi đi", systemImage: "square.and.arrow.up") }.tint(.brand)
                    }
                }
            }
        }
        .navigationTitle("Đã tải")
        .onAppear(perform: read)
        .onChange(of: transfers.busy) { _ in read() }
        .sheet(item: $open) { l in
            NavigationView {
                QuickView(url: l.url).navigationTitle(l.url.lastPathComponent).navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { open = nil } } }
            }.navigationViewStyle(.stack)
        }
        .sheet(item: $share) { ShareSheet(items: $0.items) }
        .confirmationDialog("Xoá khỏi iPhone?", isPresented: Binding(get: { kill != nil }, set: { if !$0 { kill = nil } }), titleVisibility: .visible, presenting: kill) { f in
            Button("Xoá", role: .destructive) { try? FileManager.default.removeItem(at: f); read() }
            Button("Huỷ", role: .cancel) {}
        } message: { _ in Text("File trên kho vẫn còn.") }
    }

    private func read() {
        func day(_ u: URL) -> Date { (try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
        files = ((try? FileManager.default.contentsOfDirectory(at: Transfers.docs, includingPropertiesForKeys: [.fileSizeKey, .contentModificationDateKey], options: .skipsHiddenFiles)) ?? []).filter { !$0.hasDirectoryPath }.sorted { day($0) > day($1) }
    }
}
