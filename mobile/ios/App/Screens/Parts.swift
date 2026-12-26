import QuickLook
import SwiftUI

extension Int64 {
    var bytes: String { ByteCountFormatter.string(fromByteCount: self, countStyle: .binary) }
}

/// Hiện lỗi hoặc danh sách trống ở giữa màn hình.
struct Blank: View {
    var icon: String, title: String, note = ""
    var button: String?
    var action: () -> Void = {}
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 44)).foregroundColor(.secondary)
            Text(title).font(.headline).multilineTextAlignment(.center)
            if !note.isEmpty { Text(note).font(.subheadline).foregroundColor(.secondary).multilineTextAlignment(.center) }
            if let b = button { Button(b, action: action).buttonStyle(.borderedProminent).padding(.top, 4) }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Hỏi một cái tên: thư mục mới, kho mới, đổi tên.
struct NameSheet: View {
    var title: String, hint: String, button: String
    var note: String
    /// Câu chữ thường, không phải tên file nên được chứa dấu /.
    var plain: Bool
    @State private var name: String
    let done: (String) async throws -> Void
    @State private var busy = false
    @State private var error = ""
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focus: Bool

    init(title: String, hint: String, button: String, note: String = "", name: String = "", plain: Bool = false, done: @escaping (String) async throws -> Void) {
        self.title = title
        self.hint = hint
        self.button = button
        self.note = note
        self.plain = plain
        self.done = done
        _name = State(initialValue: name)
    }

    private var clean: String { name.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping }

    var body: some View {
        NavigationView {
            Form {
                Section {
                    TextField(hint, text: $name).focused($focus).textInputAutocapitalization(.never).disableAutocorrection(true).submitLabel(.done).onSubmit(go).accessibilityIdentifier("ten")
                } footer: { if error.isEmpty { Text(note) } else { Text(error).foregroundColor(.red) } }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Huỷ") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { if busy { ProgressView() } else { Button(button, action: go).disabled(clean.isEmpty) } }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(busy)
        .onAppear { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { focus = true } }
    }

    private func go() {
        guard !busy, !clean.isEmpty else { return }
        if !plain, clean.contains("/") || [".", ".."].contains(clean) { error = "Tên không được chứa dấu /."; return }
        busy = true
        Task {
            do { try await done(clean); dismiss() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Ô biểu tượng màu như trên trang web.
struct Badge: View {
    var icon: String
    var body: some View { Image(systemName: icon).foregroundColor(.brand).frame(width: 42, height: 42).background(Color.mark.opacity(0.35), in: RoundedRectangle(cornerRadius: 12)) }
}

/// Báo có file đang gửi hoặc tải, bấm vào để xem.
struct BusyBar: View {
    @EnvironmentObject var transfers: Transfers
    @State private var open = false
    var body: some View {
        if transfers.busy > 0 {
            Button { open = true } label: { HStack(spacing: 10) { ProgressView().tint(.white); Text("Đang gửi, tải \(transfers.busy) file") }.font(.subheadline.bold()).foregroundColor(.white).padding(.horizontal, 18).padding(.vertical, 10).background(Color.brand, in: Capsule()) }
                .padding(.bottom, 8)
                .sheet(isPresented: $open) { NavigationView { TransfersView().toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { open = false } } } }.navigationViewStyle(.stack) }
        }
    }
}

struct Shared: Identifiable {
    let id = UUID()
    var items: [Any]
}

/// Bảng chia sẻ của iPhone: gửi Zalo, AirDrop, lưu vào Ảnh...
struct ShareSheet: UIViewControllerRepresentable {
    var items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ v: UIActivityViewController, context: Context) {}
}

/// Xem file đã có trong máy bằng trình xem của iPhone.
struct QuickView: UIViewControllerRepresentable {
    var url: URL
    func makeCoordinator() -> Source { Source(url) }
    func makeUIViewController(context: Context) -> QLPreviewController {
        let v = QLPreviewController()
        v.dataSource = context.coordinator
        return v
    }
    func updateUIViewController(_ v: QLPreviewController, context: Context) {}
    final class Source: NSObject, QLPreviewControllerDataSource {
        let url: URL
        init(_ url: URL) { self.url = url }
        func numberOfPreviewItems(in c: QLPreviewController) -> Int { 1 }
        func previewController(_ c: QLPreviewController, previewItemAt i: Int) -> QLPreviewItem { url as NSURL }
    }
}

func icon(_ name: String) -> String {
    switch (name as NSString).pathExtension.lowercased() {
    case "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "svg", "tiff": return "photo"
    case "mp4", "mov", "m4v", "mkv", "avi", "webm": return "film"
    case "mp3", "m4a", "wav", "aac", "flac", "ogg": return "music.note"
    case "zip", "rar", "7z", "gz", "tar": return "doc.zipper"
    case "pdf": return "doc.richtext"
    case "xls", "xlsx", "csv", "numbers": return "tablecells"
    case "doc", "docx", "txt", "md", "rtf", "pages": return "doc.text"
    default: return "doc"
    }
}
