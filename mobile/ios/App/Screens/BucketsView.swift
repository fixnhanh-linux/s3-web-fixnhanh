import SwiftUI

struct BucketsView: View {
    let account: Account, drive: Drive
    @State private var list: [Bucket]?
    @State private var error = ""
    @State private var expired = false
    @State private var make = false
    @State private var login = false

    init(account: Account, drive: Drive) {
        self.account = account
        self.drive = drive
    }

    var body: some View {
        Group {
            if let l = list, !l.isEmpty {
                List(l) { b in
                    NavigationLink { FilesView(account: account, drive: drive, bucket: b, prefix: "") } label: {
                        HStack(spacing: 14) {
                            Badge(icon: "externaldrive.fill")
                            VStack(alignment: .leading, spacing: 2) {
                                Text(b.name).font(.headline)
                                if let n = b.bytes { Text(n.bytes + (b.canWrite ? "" : ", chỉ xem")).font(.caption).foregroundColor(.secondary) }
                            }
                        }.padding(.vertical, 6)
                    }.accessibilityIdentifier("kho-" + b.name)
                }
                .refreshable { await load() }
            } else if !error.isEmpty {
                Blank(icon: "wifi.exclamationmark", title: "Chưa đọc được danh sách kho", note: error, button: expired ? "Đăng nhập lại" : "Thử lại") { if expired { login = true } else { Task { await load() } } }
            } else if list != nil {
                Blank(icon: "externaldrive", title: "Chưa có kho nào", note: "Tạo kho đầu tiên để bắt đầu gửi file.", button: "Tạo kho") { make = true }
            } else { ProgressView() }
        }
        .navigationTitle(account.kind == .web ? "Bucket" : account.title)
        .toolbar {
            if account.bucket == nil { ToolbarItem(placement: .primaryAction) { Button { make = true } label: { Label("Tạo kho", systemImage: "plus") } } }
        }
        .task { await load() }
        .sheet(isPresented: $make) {
            NameSheet(title: "Tạo kho", hint: "ten-kho-cua-ban", button: "Tạo", note: "Chữ thường, số và dấu gạch ngang, 3 đến 63 ký tự.") { n in
                try await drive.makeBucket(n)
                await load()
            }
        }
        .sheet(isPresented: $login) { LoginView(again: account, closable: true) }
    }

    private func load() async {
        do {
            list = try await drive.buckets()
            error = ""
        } catch is CancellationError {} catch {
            // Mất mạng lúc kéo để làm mới thì giữ danh sách cũ.
            self.error = error.localizedDescription
            expired = (error as? Fault)?.status == 401 || (account.kind == .s3 && (error as? Fault)?.status == 403)
            if expired { list = nil }
        }
    }
}
