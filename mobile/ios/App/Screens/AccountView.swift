import SwiftUI

struct AccountView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var transfers: Transfers
    @State private var add = false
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
            if let a = store.current { Section { Button("Đăng xuất \(a.title)", role: .destructive) { out = a }.accessibilityIdentifier("dang-xuat") } }
            Section { HStack { Text("Phiên bản"); Spacer(); Text(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "").foregroundColor(.secondary) } }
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
