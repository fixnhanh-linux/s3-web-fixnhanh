import SwiftUI

/// Tạo tài khoản trên trang, xong thì vào thẳng app hoặc chờ duyệt.
struct SignUpView: View {
    let done: () -> Void
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var root: String
    @State private var name = ""
    @State private var mail = ""
    @State private var secret = ""
    @State private var show = false
    @State private var site: WebDrive.Row?
    @State private var busy = false
    @State private var error = ""
    @State private var wait = ""

    init(root: String, done: @escaping () -> Void) {
        self.done = done
        _root = State(initialValue: root)
    }

    private var closed: Bool { site.map { !$0.on("registration") } ?? false }

    var body: some View {
        NavigationView {
            Group {
                if !wait.isEmpty { Blank(icon: "envelope.badge", title: "Đã gửi đăng ký", note: wait, button: "Về đăng nhập") { dismiss() } } else {
                    Form {
                        Section {
                            field("Địa chỉ trang", $root, "dk-dia-chi").keyboardType(.URL)
                        } footer: { if closed { Text("Trang này đang tạm đóng đăng ký.").foregroundColor(.red) } }
                        Section {
                            TextField("Tên của bạn", text: $name).textContentType(.name).disableAutocorrection(true).accessibilityIdentifier("dk-ten")
                            field("Email", $mail, "dk-email").keyboardType(.emailAddress).textContentType(.username)
                            HStack {
                                Group {
                                    if show { field("Mật khẩu", $secret, "dk-mat-khau") } else { SecureField("Mật khẩu", text: $secret).textContentType(.password).accessibilityIdentifier("dk-mat-khau") }
                                }
                                Button { show.toggle() } label: { Image(systemName: show ? "eye.slash" : "eye") }.buttonStyle(.borderless).accessibilityLabel(show ? "Ẩn mật khẩu" : "Hiện mật khẩu")
                            }
                        } footer: { if error.isEmpty { Text("Mật khẩu ít nhất 8 ký tự.") } else { Text(error).foregroundColor(.red) } }
                        Section {
                            Button(action: go) { HStack { Spacer(); if busy { ProgressView() } else { Text("Tạo tài khoản").bold() }; Spacer() } }
                                .disabled(busy || closed || root.isEmpty || name.isEmpty || mail.isEmpty || secret.count < 8).accessibilityIdentifier("dk-tao")
                        } footer: {
                            if let s = site, !s.text("terms").isEmpty, let r = Site.clean(root), let u = URL(string: r + "/dieu-khoan") { Link("Tạo tài khoản nghĩa là bạn đồng ý với điều khoản sử dụng. Bấm để đọc.", destination: u).font(.footnote) }
                        }
                    }
                }
            }
            .navigationTitle("Tạo tài khoản")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() }.disabled(busy) } }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(busy)
        .task(id: root) {
            // Chờ gõ xong địa chỉ rồi mới hỏi trang.
            site = nil
            try? await Task.sleep(nanoseconds: 700_000_000)
            guard !Task.isCancelled, let r = Site.clean(root) else { return }
            let s = try? await WebDrive.about(r)
            if !Task.isCancelled { site = s }
        }
    }

    private func field(_ hint: String, _ text: Binding<String>, _ id: String) -> some View {
        TextField(hint, text: text).textInputAutocapitalization(.never).disableAutocorrection(true).accessibilityIdentifier(id)
    }

    private func go() {
        guard let r = Site.clean(root) else { error = "Địa chỉ chưa đúng. Ngoài mạng nội bộ, địa chỉ phải có HTTPS."; return }
        let to = mail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        busy = true
        error = ""
        Task {
            do {
                let answer = try await WebDrive.signUp(r, name: name, email: to, password: secret)
                switch answer {
                case .entered(let sid):
                    UserDefaults.standard.set(r, forKey: "trang")
                    try await store.add(Account(kind: .web, root: r, user: to, secret: sid))
                    dismiss()
                    done()
                case .waiting(let mailed, let approval):
                    UserDefaults.standard.set(r, forKey: "trang")
                    wait = (mailed ? "Hãy mở email \(to) và bấm liên kết kích hoạt. " : "") + (approval ? "Quản trị viên sẽ duyệt tài khoản, duyệt xong thì bạn đăng nhập được." : "Kích hoạt xong thì bạn đăng nhập được.")
                }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}
