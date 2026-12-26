import SwiftUI

struct AccountView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var transfers: Transfers
    @EnvironmentObject var updates: Updates
    @State private var add = false
    @State private var asked = false
    @State private var out: Account?

    var body: some View {
        List {
            Section("Kho đã đăng nhập") {
                ForEach(store.accounts) { a in
                    Button { store.open(a) } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) { Text(a.title); Text(a.detail).font(.caption).foregroundColor(.secondary) }
                            Spacer()
                            if a.id == store.current?.id { Image(systemName: "checkmark").foregroundColor(.brand) }
                        }.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .swipeActions(allowsFullSwipe: false) { Button("Đăng xuất") { out = a }.tint(.red) }
                }
                Button { add = true } label: { Label("Thêm kho", systemImage: "plus") }
            }
            if let a = store.current, a.kind == .s3 { Section { NavigationLink { PhotoBackupView(account: a, drive: store.drive(a)) } label: { Label("Sao lưu ảnh", systemImage: "photo.on.rectangle.angled") } } }
            if let a = store.current { Section { Button("Đăng xuất \(a.title)", role: .destructive) { out = a }.accessibilityIdentifier("dang-xuat") } }
            Section {
                HStack { Text("Phiên bản"); Spacer(); Text(Updates.mine).foregroundColor(.secondary) }
                Button { Task { await updates.check(now: true); asked = true } } label: { HStack { Text("Kiểm tra bản mới"); Spacer(); if updates.busy { ProgressView() } } }.disabled(updates.busy)
            } footer: { if asked, updates.news == nil { Text("Chưa thấy bản mới.") } }
        }
        .navigationTitle("Tài khoản")
        .sheet(isPresented: $add) { LoginView(closable: true) }
        .confirmationDialog("Đăng xuất khỏi kho này?", isPresented: Binding(get: { out != nil }, set: { if !$0 { out = nil } }), titleVisibility: .visible, presenting: out) { a in
            Button("Đăng xuất", role: .destructive) {
                for j in transfers.jobs where j.account == a.id { transfers.stop(j) }
                store.remove(a)
            }
            Button("Huỷ", role: .cancel) {}
        } message: { _ in Text("File trên kho và file đã tải về vẫn còn. File đang gửi dở sẽ dừng.") }
    }
}
