import Foundation

/// What went wrong with a request, in the reader's words.
enum APIError: LocalizedError, Equatable {
    /// The session is gone (signed out elsewhere, expired, revoked): back to sign-in.
    case signedOut
    /// The server refused, with its own words (an action's error) or a known code.
    case refused(String?, code: String?)
    case offline
    /// The server failed (a 5xx): nothing was refused, try again later.
    case unavailable

    var errorDescription: String? {
        switch self {
        case .signedOut: return L("error.signedOut")
        case .refused(let message, _): return message ?? L("error.generic")
        case .offline: return L("error.offline")
        case .unavailable: return L("error.unavailable")
        }
    }

    var code: String? {
        if case .refused(_, let code) = self { return code }
        return nil
    }
}

/// The Linedesk API as the web app uses it: the session cookie Better Auth sets, the workspace of every request in
/// `x-workspace-id`, reads through `GET /v1/shape/<table>` and other GET routes, writes only through
/// `POST /v1/actions/<name>` (core rule 1). Cookie-signed writes carry the server's own origin and JSON, as the
/// server's CSRF check asks (apps/api/src/csrf.ts).
@MainActor
final class APIClient {
    var base: URL
    private let session: URLSession
    private var vault: CookieVault
    /// The workspace the app shows; sent with every /v1 request.
    var workspaceId: String?

    init(base: URL, session: URLSession, vault: CookieVault) {
        self.base = base
        self.session = session
        self.vault = vault
    }

    /// A session cookie of this server is kept (it may still have expired on the server: the first request tells).
    var hasSession: Bool { cookies.contains { $0.name.hasSuffix("session_token") } }

    /// This server's cookies, never another's (security review of #2079, M1); also for the in-app web view.
    var cookies: [SavedCookie] {
        guard let saved = vault.session, saved.origin == origin else { return [] }
        return saved.cookies.filter { !$0.expired }
    }

    /// The `Cookie` header for this server.
    var cookieHeader: String {
        cookies.map { "\($0.name)=\($0.value)" }.sorted().joined(separator: "; ")
    }

    var origin: String { Self.origin(of: base) }

    func url(_ path: String, query: [URLQueryItem] = []) -> URL {
        var c = URLComponents()
        c.scheme = base.scheme
        c.host = base.host
        c.port = base.port
        c.path = path
        c.queryItems = query.isEmpty ? nil : query
        return c.url!
    }

    func forgetSession() {
        vault.session = nil
        workspaceId = nil
    }

    /// One request; keeps the cookies the answer sets. Throws `.signedOut` on 401, `.offline` without a connection.
    func send(
        _ method: String, _ path: String, query: [URLQueryItem] = [], json: JSONValue? = nil,
        headers: [String: String] = [:]
    ) async throws -> (Data, HTTPURLResponse) {
        let target = url(path, query: query)
        var request = URLRequest(url: target)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(origin, forHTTPHeaderField: "Origin")
        if let json {
            request.httpBody = try JSONEncoder().encode(json)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let cookie = cookieHeader
        if !cookie.isEmpty { request.setValue(cookie, forHTTPHeaderField: "Cookie") }
        if path.hasPrefix("/v1/"), let workspaceId { request.setValue(workspaceId, forHTTPHeaderField: "x-workspace-id") }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request, delegate: SameOriginRedirects.shared)
        } catch {
            throw APIError.offline
        }
        guard let http = response as? HTTPURLResponse else { throw APIError.offline }
        keepCookies(from: http, for: http.url ?? target)
        if http.statusCode == 401 { throw APIError.signedOut }
        return (data, http)
    }

    /// A GET or POST whose answer is JSON; a 4xx or 5xx becomes `.refused` with the server's words.
    func json<T: Decodable>(
        _ method: String, _ path: String, query: [URLQueryItem] = [], body: JSONValue? = nil, as type: T.Type = T.self
    ) async throws -> T {
        let (data, http) = try await send(method, path, query: query, json: body)
        guard (200..<300).contains(http.statusCode) else { throw refusal(data) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Runs an action of the registry (`POST /v1/actions/<name>`), the one write path. Returns its `data`. The key
    /// makes a retry safe: the server answers a key it saw with the first result instead of running it again.
    /// A 5xx throws `.unavailable` (try again), any other refusal `.refused` (do not).
    @discardableResult
    func action(_ name: String, _ input: [String: JSONValue], key: String = UUID().uuidString) async throws -> JSONValue? {
        let (data, http) = try await send(
            "POST", "/v1/actions/\(name)", json: .object(input), headers: ["Idempotency-Key": key])
        if http.statusCode >= 500 || http.statusCode == 408 || http.statusCode == 429 { throw APIError.unavailable }
        let body = try? JSONDecoder().decode(JSONValue.self, from: data)
        guard (200..<300).contains(http.statusCode), body?["ok"]?.boolValue != false else { throw refusal(data) }
        return body?["data"]
    }

    /// Runs a read-only action of the registry (`insights.get`, `notifications.get`) and decodes its `data`. It changes
    /// nothing, so it goes straight to the server, not through the outbox.
    func read<T: Decodable>(_ name: String, _ input: [String: JSONValue] = [:], as type: T.Type = T.self) async throws -> T {
        let answer: ActionAnswer<T> = try await json("POST", "/v1/actions/\(name)", body: .object(input))
        guard answer.ok != false, let data = answer.data else {
            throw APIError.refused(answer.error, code: answer.code)
        }
        return data
    }

    func refusal(_ data: Data) -> APIError {
        let body = try? JSONDecoder().decode(JSONValue.self, from: data)
        return .refused(
            body?["error"]?.stringValue ?? body?["message"]?.stringValue,
            code: body?["code"]?.stringValue)
    }

    /// Keeps what this server's answer set (also a removal), only for this server's own address.
    private func keepCookies(from response: HTTPURLResponse, for url: URL) {
        guard Self.origin(of: url) == origin else { return }
        var fields: [String: String] = [:]
        for (key, value) in response.allHeaderFields {
            if let k = key as? String, let v = value as? String { fields[k] = v }
        }
        let set = HTTPCookie.cookies(withResponseHeaderFields: fields, for: url)
        guard !set.isEmpty else { return }
        var kept = cookies
        for cookie in set {
            kept.removeAll { $0.name == cookie.name }
            let saved = SavedCookie(cookie)
            if !saved.expired, !saved.value.isEmpty { kept.append(saved) }
        }
        vault.session = SavedSession(origin: origin, cookies: kept)
    }

    nonisolated static func origin(of url: URL) -> String {
        var s = "\(url.scheme ?? "https")://\(url.host ?? "")"
        if let port = url.port { s += ":\(port)" }
        return s
    }
}

/// The answer of an action: `{ ok, data }`, or `{ ok: false, error, code }`.
struct ActionAnswer<T: Decodable>: Decodable {
    var ok: Bool?
    var data: T?
    var error: String?
    var code: String?
}

/// Follows a redirect only on the same origin: a session cookie never goes to another host (an object store, a
/// proxy's sign-in page) with the request (security review of #2079, L2).
final class SameOriginRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    static let shared = SameOriginRedirects()

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        guard let from = task.originalRequest?.url, let to = request.url,
              APIClient.origin(of: from) == APIClient.origin(of: to)
        else { return completionHandler(nil) }
        completionHandler(request)
    }
}
