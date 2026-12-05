import AuthenticationServices
import CryptoKit
import Foundation
import UIKit

/// What `GET /v1/auth-methods` says this server offers (apps/api/src/auth-types.ts).
struct AuthMethods: Decodable, Equatable {
    struct Provider: Decodable, Equatable, Identifiable {
        var id: String
        var label: String
    }
    var password: Bool
    var emailCode: Bool
    var sso: [Provider]
}

/// Who is signed in (`GET /api/auth/get-session`).
struct SessionUser: Codable, Equatable {
    var id: String
    var name: String
    var email: String
}

/// Sign-in through the server's own endpoints, as the web app signs in: an email code or a password (Better Auth),
/// or a provider (Google, Apple, Microsoft, GitHub, single sign-on) in the system's sign-in browser with the app
/// sign-in hand-back (apps/api/src/app-sign-in.ts): a one-use code that comes back on the server's own https address,
/// which only this app receives, redeemed with the PKCE verifier only this app knows. Each sets the session cookie.
@MainActor
final class Auth {
    private let api: APIClient
    private var webSession: ASWebAuthenticationSession?
    private let presenter = WebAuthPresenter()

    init(api: APIClient) { self.api = api }

    func methods() async throws -> AuthMethods {
        try await api.json("GET", "/v1/auth-methods")
    }

    func sendCode(email: String) async throws {
        try await authPost("/api/auth/email-otp/send-verification-otp", ["email": .string(email), "type": .string("sign-in")])
    }

    func signIn(email: String, code: String) async throws {
        try await authPost("/api/auth/sign-in/email-otp", ["email": .string(email), "otp": .string(code)])
    }

    func signIn(email: String, password: String) async throws {
        try await authPost("/api/auth/sign-in/email", ["email": .string(email), "password": .string(password)])
    }

    /// A provider sign-in in the system's sign-in browser, then the hand-back.
    func signIn(provider: String) async throws {
        let verifier = PKCE.verifier()
        let start = api.url("/app-sign-in", query: [
            URLQueryItem(name: "provider", value: provider),
            URLQueryItem(name: "challenge", value: PKCE.challenge(of: verifier)),
        ])
        // Only the app's own https server: its address is the one only this app receives (associated domains).
        guard api.base.scheme == "https", let host = api.base.host else { throw APIError.refused(nil, code: nil) }
        let back = try await browserSignIn(start: start, host: host, path: "/app-sign-in/back")
        let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard let code = items.first(where: { $0.name == "code" })?.value, PKCE.isToken(code) else {
            let error = items.first(where: { $0.name == "error" })?.value
            throw APIError.refused(error == nil ? nil : L("auth.appSignInFailed"), code: error ?? "cancelled")
        }
        try await authPost("/api/auth/app-sign-in/redeem", ["code": .string(code), "verifier": .string(verifier)])
    }

    func currentUser() async throws -> SessionUser? {
        struct Answer: Decodable { var user: SessionUser? }
        let (data, http) = try await api.send("GET", "/api/auth/get-session")
        guard (200..<300).contains(http.statusCode) else { throw api.refusal(data) }
        return (try? JSONDecoder().decode(Answer?.self, from: data))??.user
    }

    func signOut() async {
        _ = try? await api.send("POST", "/api/auth/sign-out", json: .object([:]))
        api.forgetSession()
    }

    func setActiveWorkspace(_ id: String) async throws {
        try await authPost("/api/auth/organization/set-active", ["organizationId": .string(id)])
    }

    /// A Better Auth endpoint: its errors come as `{ code, message }`, said in the app's own words where known.
    private func authPost(_ path: String, _ body: [String: JSONValue]) async throws {
        let (data, http) = try await api.send("POST", path, json: .object(body))
        guard (200..<300).contains(http.statusCode) else {
            let answer = try? JSONDecoder().decode(JSONValue.self, from: data)
            let code = answer?["code"]?.stringValue
            throw APIError.refused(Self.words(for: code), code: code)
        }
    }

    static func words(for code: String?) -> String? {
        switch code {
        case "INVALID_EMAIL_OR_PASSWORD": return L("auth.error.invalidEmailOrPassword")
        case "INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS": return L("auth.error.badCode")
        case "INVALID_EMAIL": return L("auth.error.invalidEmail")
        case "APP_SIGN_IN_REFUSED": return L("auth.appSignInFailed")
        case "ACCOUNT_DISABLED": return L("auth.error.disabled")
        default: return nil
        }
    }

    private func browserSignIn(start: URL, host: String, path: String) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: start, callback: .https(host: host, path: path)) { url, _ in
                if let url {
                    continuation.resume(returning: url)
                } else {
                    continuation.resume(throwing: APIError.refused(nil, code: "cancelled"))
                }
            }
            session.presentationContextProvider = presenter
            // Shares Safari's cookies: someone signed in to Google or Apple there does not type it again. The Linedesk
            // session the page makes there ends when the app redeems its code.
            session.prefersEphemeralWebBrowserSession = false
            webSession = session
            if !session.start() {
                continuation.resume(throwing: APIError.refused(nil, code: "cancelled"))
            }
        }
    }
}

private final class WebAuthPresenter: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            if let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) { return window }
            if let scene = scenes.first { return UIWindow(windowScene: scene) }
            return ASPresentationAnchor()
        }
    }
}

/// PKCE (RFC 7636, S256), as apps/web/src/native/appSignIn.ts: 32 random bytes in base64url.
enum PKCE {
    static func verifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        if SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) != errSecSuccess {
            // The system's generator is cryptographically secure too (security review of #2079, L4).
            var generator = SystemRandomNumberGenerator()
            bytes = (0..<32).map { _ in UInt8.random(in: .min ... .max, using: &generator) }
        }
        return base64url(Data(bytes))
    }

    static func challenge(of verifier: String) -> String {
        base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// A code, verifier or challenge: 43 characters of base64url.
    static func isToken(_ s: String) -> Bool {
        s.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) != nil
    }
}
