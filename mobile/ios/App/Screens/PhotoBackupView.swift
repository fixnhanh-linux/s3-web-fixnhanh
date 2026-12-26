import Photos
import SwiftUI

/// Bật và xem tình trạng tự sao lưu ảnh của kho đang mở.
struct PhotoBackupView: View {
    let account: Account, drive: Drive
    @ObservedObject private var backup = PhotoBackup.shared
    @Environment(\.openURL) private var openURL
    @State private var buckets: [Bucket] = []
    @State private var ready = false
    @State private var bucket = ""
    @State private var denied = false
    @State private var error = ""

    init(account: Account, drive: Drive) {
        self.account = account
        self.drive = drive
    }

    /// Mỗi lúc chỉ sao lưu tới một kho.
    private var mine: Bool { backup.plan.on && backup.plan.owner == PhotoBackup.sign(account) }
    private var limited: Bool { PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited }

    var body: some View {
        Form {
            Section {
                Toggle("Tự sao lưu ảnh", isOn: Binding(get: { mine }, set: { $0 ? turnOn() : change { $0.on = false } })).disabled(!mine && bucket.isEmpty).accessibilityIdentifier("sao-luu-bat")
                if ready, buckets.isEmpty { Text("Chưa có kho nào ghi được. Hãy tạo kho trước.").foregroundColor(.secondary) } else {
                    Picker("Gửi vào kho", selection: Binding(get: { bucket }, set: { b in bucket = b; if mine { change { $0.bucket = b } } })) { ForEach(buckets) { Text($0.name).tag($0.name) } }.pickerStyle(.menu).accessibilityIdentifier("sao-luu-kho")
                }
            } footer: {
                if !error.isEmpty { Text(error).foregroundColor(.red) } else if denied { Text("App chưa được phép đọc ảnh.").foregroundColor(.red) } else if backup.plan.on, !mine { Text("Đang sao lưu tới một tài khoản khác. Bật ở đây thì chuyển sang kho này.") } else { Text("Ảnh nằm trong thư mục \(PhotoBackup.folder.dropLast()) của kho, chia theo năm và tháng. Xoá ảnh trên iPhone thì bản trên kho vẫn còn.") }
            }
            if denied || (mine && limited) {
                Section { Button("Mở Cài đặt để cho phép đọc ảnh") { if let u = URL(string: UIApplication.openSettingsURLString) { openURL(u) } } } footer: { if limited { Text("App chỉ thấy những ảnh bạn đã chọn. Muốn sao lưu hết, chọn Toàn quyền truy cập.") } }
            }
            if mine {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack { Text(state).font(.headline); Spacer(); Text("\(backup.done) / \(backup.total)").foregroundColor(.secondary).accessibilityIdentifier("sao-luu-dem") }
                        ProgressView(value: Double(min(backup.done, backup.total)), total: Double(max(backup.total, 1)))
                        if !backup.name.isEmpty { Text(backup.name).font(.caption).foregroundColor(.secondary).lineLimit(1) }
                        if !backup.note.isEmpty { Text(backup.note).font(.caption).foregroundColor(.orange) }
                    }.padding(.vertical, 4)
                    if backup.busy { Button("Tạm dừng") { backup.stop() } } else { Button("Sao lưu ngay") { backup.start() }.accessibilityIdentifier("sao-luu-ngay") }
                } footer: { Text("Lần đầu nên cắm sạc và để app mở. Rời app thì iPhone tự chọn lúc cho chạy tiếp, thường là khi đang sạc.") }
                Section {
                    Toggle("Gửi cả video", isOn: Binding(get: { backup.plan.video }, set: { v in change { $0.video = v } }))
                    Toggle("Chỉ dùng Wi-Fi", isOn: Binding(get: { backup.plan.wifi }, set: { v in change { $0.wifi = v } }))
                    Toggle("Gửi cả ảnh cũ", isOn: Binding(get: { backup.plan.since == nil }, set: { v in change { $0.since = v ? nil : Date() } }))
                } footer: { Text("Ảnh Zalo chỉ lên kho khi Zalo đã lưu ảnh đó vào ứng dụng Ảnh.") }
            }
        }
        .navigationTitle("Sao lưu ảnh")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private var state: String { backup.busy ? "Đang sao lưu" : backup.total > 0 && backup.done >= backup.total ? "Đã sao lưu hết" : backup.total == 0 && backup.note.isEmpty ? "Chưa có ảnh nào" : "Đang tạm dừng" }

    private func change(_ edit: (inout PhotoBackup.Plan) -> Void) {
        var p = backup.plan
        edit(&p)
        backup.set(p)
    }

    private func load() async {
        do {
            buckets = try await drive.buckets().filter { $0.canWrite }
            ready = true
            if mine, buckets.contains(where: { $0.name == backup.plan.bucket }) { bucket = backup.plan.bucket } else if bucket.isEmpty, !mine { bucket = buckets.first?.name ?? "" }
        } catch { self.error = error.localizedDescription }
    }

    private func turnOn() {
        Task {
            let s = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
            denied = s != .authorized && s != .limited
            if !denied { change { $0.on = true; $0.owner = PhotoBackup.sign(account); $0.bucket = bucket } }
        }
    }
}
