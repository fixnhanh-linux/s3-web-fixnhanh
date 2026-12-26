import SwiftUI

struct LoginView: View {
    /// Có giá trị khi mở từ mục Tài khoản để thêm kho hoặc đăng nhập lại.
    let again: Account?, closable: Bool
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var kind = Account.Kind.web
    @State private var root = ""
    @State private var user = ""
    @State private var secret = ""
    @State private var bucket = ""
    @State private var region = ""
    @State private var code = ""
    @State private var askCode = false
    @State private var more = false
    @State private var busy = false
    @State private var error = ""
    @State private var join = false
    /// Trang đã đăng nhập lần trước, hoặc trang điền sẵn khi dựng app.
    private static var home: String { Updates.site }

    init(again: Account? = nil, closable: Bool = false) {
        self.again = again
        self.closable = closable
    }

    var body: some View {
        NavigationView {
            Form {
                Section {
                    VStack(spacing: 8) {
                        Image("Logo").resizable().frame(width: 62, height: 62).padding(9).background(Color.brand, in: RoundedRectangle(cornerRadius: 18))
                        Text("FixNhanh S3").font(.title2.bold())
                    }.frame(maxWidth: .infinity)
                }.listRowBackground(Color.clear)
                Section {
                    Picker("Loại", selection: $kind) {
                        Text("Tài khoản FixNhanh").tag(Account.Kind.web)
                        Text("Khoá S3").tag(Account.Kind.s3)
                    }.pickerStyle(.segmented)
                } footer: { Text(kind == .s3 ? "Nối thẳng tới Long Vân, Amazon, Cloudflare R2, MinIO và các kho chuẩn S3." : "Dùng email và mật khẩu đã đăng ký trên trang FixNhanh S3.") }
                Section {
                    field(kind == .s3 ? "Địa chỉ, ví dụ s3-hn1-api.longvan.vn" : "Địa chỉ trang", $root, "dia-chi").keyboardType(.URL)
                    if kind == .s3 {
                        field("Access key", $user, "tai-khoan")
                        SecureField("Secret key", text: $secret).textContentType(.oneTimeCode) // để iPhone không hỏi lưu mật khẩu
                            .accessibilityIdentifier("mat-khau")
                    } else {
                        field("Email", $user, "tai-khoan").keyboardType(.emailAddress).textContentType(.username)
                        SecureField("Mật khẩu", text: $secret).textContentType(.password).accessibilityIdentifier("mat-khau")
                        if askCode { field("Mã xác thực 2 bước", $code, "ma").keyboardType(.numberPad).textContentType(.oneTimeCode) }
                    }
                } footer: { if !error.isEmpty { Text(error).foregroundColor(.red).accessibilityIdentifier("loi") } }
                if kind == .s3 {
                    Section {
                        DisclosureGroup("Tuỳ chọn thêm", isExpanded: $more) {
                            field("Tên kho, khi khoá chỉ mở được một kho", $bucket, "ten-kho")
                            field("Khu vực, bỏ trống để app tự tìm", $region, "khu-vuc")
                        }
                    }
                }
                Section {
                    Button(action: go) {
                        HStack { Spacer(); if busy { ProgressView() } else { Text("Đăng nhập").bold() }; Spacer() }
                    }.disabled(busy || root.isEmpty || user.isEmpty || secret.isEmpty).accessibilityIdentifier("dang-nhap")
                } footer: { Text("Khoá đăng nhập được cất trong Chuỗi khoá của iPhone, chỉ có trên máy này.") }
                if kind == .web { Section { Button("Chưa có tài khoản? Tạo tài khoản") { join = true }.frame(maxWidth: .infinity).accessibilityIdentifier("dang-ky") } }
            }
            .navigationTitle(closable ? "Thêm kho" : "Đăng nhập")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { if closable { Button("Đóng") { dismiss() }.disabled(busy) } } }
        }
        .navigationViewStyle(.stack)
        .sheet(isPresented: $join) { SignUpView(root: root) { dismiss() } }
        .onAppear {
            if let a = again, root.isEmpty { kind = a.kind; root = a.root; user = a.user; bucket = a.bucket ?? ""; region = a.region }
            if root.isEmpty { root = LoginView.home }
        }
        .onChange(of: kind) { k in
            error = ""
            secret = ""
            if k == .web, root.isEmpty { root = LoginView.home } else if k == .s3, root == LoginView.home { root = "" }
        }
    }

    private func field(_ hint: String, _ text: Binding<String>, _ id: String) -> some View {
        TextField(hint, text: text).textInputAutocapitalization(.never).disableAutocorrection(true).accessibilityIdentifier(id)
    }

    private func go() {
        func trim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
        guard let at = S3Drive.address(root) else { error = "Địa chỉ chưa đúng. Ngoài mạng nội bộ, địa chỉ phải có HTTPS."; return }
        busy = true
        error = ""
        Task {
            do {
                if kind == .s3 {
                    let b = trim(bucket).isEmpty ? at.bucket : trim(bucket)
                    // Xoá ô khoá trước khi rời màn hình, nếu không iPhone hỏi lưu nó như mật khẩu. Vào không được thì trả lại.
                    let key = trim(secret)
                    secret = ""
                    do { try await store.add(Account(kind: .s3, root: at.root, user: trim(user), secret: key, bucket: b, region: trim(region))) } catch { secret = key; throw error }
                    dismiss()
                } else {
                    guard let root = Site.clean(root) else { throw Fault(text: "Địa chỉ chưa đúng.") }
                    if let s = try await WebDrive.enter(root, email: trim(user), password: secret, code: trim(code)) {
                        try await store.add(Account(kind: .web, root: root, user: trim(user).lowercased(), secret: s))
                        UserDefaults.standard.set(root, forKey: "trang")
                        dismiss()
                    } else { askCode = true; error = "Nhập mã 6 số trong ứng dụng xác thực rồi bấm Đăng nhập." }
                }
            } catch let e as Fault where kind == .s3 && e.code == "AccessDenied" && trim(bucket).isEmpty && at.bucket == nil {
                more = true
                error = "Khoá này không được xem danh sách kho. Hãy nhập tên kho ở mục Tuỳ chọn thêm."
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}
