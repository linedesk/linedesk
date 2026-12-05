import Foundation
import Security

/// One cookie the server set, with what the browser would keep of it (the in-app web view gets it back as it was).
struct SavedCookie: Codable, Equatable {
    var name: String
    var value: String
    var expires: Date?
    var secure: Bool
    var httpOnly: Bool
    /// `lax`, `strict`, or nil (the browser's default).
    var sameSite: String?

    init(name: String, value: String, expires: Date? = nil, secure: Bool = true, httpOnly: Bool = true, sameSite: String? = "lax") {
        self.name = name
        self.value = value
        self.expires = expires
        self.secure = secure
        self.httpOnly = httpOnly
        self.sameSite = sameSite
    }

    init(_ cookie: HTTPCookie) {
        name = cookie.name
        value = cookie.value
        expires = cookie.expiresDate
        secure = cookie.isSecure
        httpOnly = cookie.isHTTPOnly
        sameSite = cookie.sameSitePolicy.map { $0.rawValue.lowercased() }
    }

    var expired: Bool { expires.map { $0 <= Date() } ?? false }
}

/// The session of one server: its origin (`https://app.linedesk.ai`) and the cookies it set. The cookies only ever go
/// back to that origin (security review of #2079, M1).
struct SavedSession: Codable, Equatable {
    var origin: String
    var cookies: [SavedCookie]
}

/// Where the session lives between starts of the app.
protocol CookieVault {
    var session: SavedSession? { get set }
}

/// The Keychain, for this device only (never in a backup), readable after the first unlock (a push may wake the app).
struct KeychainVault: CookieVault {
    private let service = "ai.linedesk.app.session"
    private let account = "session"

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    var session: SavedSession? {
        get {
            var q = query
            q[kSecReturnData as String] = true
            q[kSecMatchLimit as String] = kSecMatchLimitOne
            var item: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
            return try? JSONDecoder.outbox.decode(SavedSession.self, from: data)
        }
        nonmutating set {
            guard let newValue, !newValue.cookies.isEmpty, let data = try? JSONEncoder.outbox.encode(newValue) else {
                SecItemDelete(query as CFDictionary)
                return
            }
            let attributes: [String: Any] = [
                kSecValueData as String: data,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]
            var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
            if status == errSecItemNotFound {
                status = SecItemAdd(query.merging(attributes) { $1 } as CFDictionary, nil)
            }
            // A Keychain that refuses to keep it: forget the old one rather than send a stale session.
            if status != errSecSuccess { SecItemDelete(query as CFDictionary) }
        }
    }

    /// The Keychain outlives a deleted app; a new install starts signed out (security review of #2079, L3).
    static func forgetAfterReinstall() {
        let key = "linedesk.installed"
        guard !UserDefaults.standard.bool(forKey: key) else { return }
        KeychainVault().session = nil
        UserDefaults.standard.set(true, forKey: key)
    }
}

/// Kept in memory only: tests and the demo server.
final class MemoryVault: CookieVault {
    var session: SavedSession?
}
