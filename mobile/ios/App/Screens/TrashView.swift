import SwiftUI

/// Thùng rác của một bucket. Có khi bucket bật lưu phiên bản.
struct TrashView: View {
    let web: WebDrive, bucket: String, changed: () -> Void
    @Binding var on: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var turn = 0
    @State private var busy = false
    @State private var note = ""
    @State private var kill: [String] = []

    init(web: WebDrive, bucket: String, on: Binding<Bool>, changed: @escaping () -> Void) {
        self.web = web
        self.bucket = bucket
        self.changed = changed
        _on = on
    }

    var body: some View {
        NavigationView {
            Group {
                if !on {
                    Blank(icon: "trash.slash", title: "Thùng rác đang tắt", note: "Bật lên thì file xoá từ lúc này trở đi sẽ nằm trong thùng rác và lấy lại được, file ghi đè giữ lại bản cũ. File đã xoá trước đó thì không lấy lại được. File trong thùng rác và bản cũ vẫn tính vào dung lượng.", button: "Bật thùng rác") {
                        run { _ = try await web.ask("PATCH", "/buckets/\(bucket)", [:], ["versioning": true]); on = true }
                    }
                } else {
                    Load(turn: turn, { try await web.rows("/buckets/\(bucket)/trash") }) { l in content(l) }
                }
            }
            .disabled(busy)
            .navigationTitle("Thùng rác")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
        .navigationViewStyle(.stack)
        .confirmationDialog(kill.count == 1 ? "Xoá hẳn \(Item.name(of: kill[0]))?" : "Xoá hẳn \(kill.count) file?", isPresented: Binding(get: { !kill.isEmpty }, set: { if !$0 { kill = [] } }), titleVisibility: .visible, presenting: kill) { l in
            Button("Xoá hẳn", role: .destructive) {
                run {
                    for at in stride(from: 0, to: l.count, by: 1000) { _ = try await web.ask("POST", "/buckets/\(bucket)/purge", [:], ["keys": Array(l[at..<min(at + 1000, l.count)])]) }
                }
            }
            Button("Huỷ", role: .cancel) {}
        } message: { _ in Text("Mọi bản cũ của file cũng mất và không lấy lại được.") }
        .oops($note)
    }

    @ViewBuilder private func content(_ l: [WebDrive.Row]) -> some View {
        if l.isEmpty { Blank(icon: "trash", title: "Thùng rác trống", note: "File bạn xoá sẽ nằm ở đây để lấy lại khi cần.") } else {
            List {
                Section {
                    ForEach(l) { f in
                        HStack(spacing: 14) {
                            Badge(icon: f.text("key").hasSuffix("/") ? "folder.fill" : icon(f.text("key")))
                            VStack(alignment: .leading, spacing: 3) {
                                Text(Item.name(of: f.text("key"))).font(.headline).lineLimit(2)
                                if !Item.parent(of: f.text("key")).isEmpty { Text("Trong \(Item.parent(of: f.text("key")))").font(.caption).foregroundColor(.secondary).lineLimit(1) }
                                Text("Xoá lúc " + (When.iso(f.text("deleted"))?.formatted(date: .numeric, time: .shortened) ?? "không rõ")).font(.caption).foregroundColor(.secondary)
                            }
                            Spacer(minLength: 0)
                            Button("Khôi phục") { run { _ = try await web.ask("POST", "/buckets/\(bucket)/restore", [:], ["key": f.text("key"), "marker": f.text("marker")]); changed() } }.buttonStyle(.bordered).font(.footnote.bold())
                        }
                        .swipeActions(allowsFullSwipe: false) { Button("Xoá hẳn") { kill = [f.text("key")] }.tint(.red) }
                    }
                }
                Section { Button("Dọn sạch thùng rác", role: .destructive) { kill = l.map { $0.text("key") } } }
            }
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        Task {
            do { try await work() } catch { note = error.localizedDescription }
            busy = false
            turn += 1
        }
    }
}
