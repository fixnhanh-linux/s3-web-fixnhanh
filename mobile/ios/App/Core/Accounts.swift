import Foundation
import Security

/// Một kho đã đăng nhập. Khoá nằm trong Chuỗi khoá của iPhone, không nằm trong bản sao lưu.
struct Account: Codable, Identifiable, Hashable {
    enum Kind: String, Codable { case s3, web }
    var id = UUID()
    var kind: Kind
    var root: String
    var user: String
    var secret: String
    var bucket: String?
    var region = ""
    var host: String { URLComponents(string: root)?.host ?? root }
    var title: String { kind == .s3 ? bucket ?? host : user }
    var detail: String { kind == .s3 ? "\(host), khoá \(user.prefix(4))…" : host }
    func drive() -> Drive { kind == .s3 ? S3Drive(root: root, key: user, secret: secret, region: region, only: bucket) : WebDrive(root: root, session: secret) }
    func same(_ a: Account) -> Bool { kind == a.kind && root == a.root && user == a.user && bucket == a.bucket }
}

enum Vault {
    private static let ask: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "vn.fixnhanh.s3", kSecAttrAccount as String: "tai-khoan"]
    static func load() -> [Account] {
        var q = ask, out: AnyObject?
        q[kSecReturnData as String] = true
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return [] }
        return (try? JSONDecoder().decode([Account].self, from: d)) ?? []
    }
    @discardableResult static func save(_ l: [Account]) -> Bool {
        if l.isEmpty { SecItemDelete(ask as CFDictionary); return true }
        guard let d = try? JSONEncoder().encode(l) else { return false }
        let v: [String: Any] = [kSecValueData as String: d, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let s = SecItemUpdate(ask as CFDictionary, v as CFDictionary)
        return s == errSecSuccess || (s == errSecItemNotFound && SecItemAdd(ask.merging(v) { $1 } as CFDictionary, nil) == errSecSuccess)
    }
}
