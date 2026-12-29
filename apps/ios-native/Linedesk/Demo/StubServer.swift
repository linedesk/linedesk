#if DEBUG
import Foundation

/// A Linedesk server inside the app, for UI tests and screenshots (`-stubServer`, debug builds only): the same
/// endpoints the app uses, answered with the demo business (Brightwater Plumbing & Heating, Portland; assistant Maya;
/// owner Mike Brennan). Any email signs in with any six-digit code.
final class StubServer: URLProtocol {
    static let base = URL(string: "https://demo.linedesk.test")!
    nonisolated(unsafe) private static var signedIn = false

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == base.host }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        guard let url = request.url else { return }
        let path = url.path
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let method = request.httpMethod ?? "GET"
        let cookie = "__Secure-linedesk.session_token"

        switch (method, path) {
        case ("GET", "/v1/auth-methods"):
            json(["password": true, "emailCode": true, "sso": [
                ["id": "google", "label": "Google"], ["id": "apple", "label": "Apple"],
                ["id": "microsoft", "label": "Microsoft"], ["id": "github", "label": "GitHub"],
            ]])
        case ("POST", "/api/auth/email-otp/send-verification-otp"):
            json(["success": true])
        case ("POST", "/api/auth/sign-in/email-otp"), ("POST", "/api/auth/sign-in/email"):
            Self.signedIn = true
            json(["token": "demo"], headers: ["Set-Cookie": "\(cookie)=demo; Path=/; Secure; HttpOnly"])
        case ("POST", "/api/auth/sign-out"):
            Self.signedIn = false
            json(["success": true], headers: ["Set-Cookie": "\(cookie)=; Path=/; Max-Age=0"])
        case ("GET", "/api/auth/get-session"):
            let user: [String: Any] = ["id": "u_mike", "name": "Mike Brennan", "email": "mike@brightwaterplumbing.com"]
            json(Self.signedIn ? ["user": user] as Any : NSNull())
        case ("POST", "/api/auth/organization/set-active"):
            json(["ok": true])
        case ("GET", "/v1/me"):
            guard Self.signedIn else { return json(["ok": false], status: 401) }
            let workspace = ["id": "ws_brightwater", "name": "Brightwater Plumbing & Heating", "disabled": false] as [String: Any]
            json([
                "actorId": "u_mike", "permissions": ["call:read", "call:write", "contact:write"], "workspace": workspace,
                "workspaces": [workspace],
            ])
        case ("GET", _) where path.hasPrefix("/v1/shape/"):
            let table = String(path.dropFirst("/v1/shape/".count))
            let headers = ["electric-handle": "demo-\(table)", "electric-offset": "1_0", "electric-up-to-date": "",
                           "electric-cursor": "1"]
            if query.contains(where: { $0.name == "live" }) {
                // Nothing changes on the demo server: answer like Electric's long poll after a while.
                DispatchQueue.global().asyncAfter(deadline: .now() + 5) { [self] in
                    json([["headers": ["control": "up-to-date"]]], headers: headers)
                }
                return
            }
            let rows = DemoData.rows(table)
            var messages: [Any] = rows.enumerated().map { i, row in
                ["key": "\"public\".\"\(table)\"/\"\(row["id"] as? String ?? String(i))\"", "value": row,
                 "headers": ["operation": "insert"]] as [String: Any]
            }
            messages.append(["headers": ["control": "up-to-date"]])
            json(messages, headers: headers)
        case ("POST", "/v1/actions/insights.get"):
            json(["ok": true, "data": DemoData.insights(input: body())])
        case ("POST", "/v1/actions/notifications.get"):
            json(["ok": true, "data": DemoData.notifications])
        case ("POST", _) where path.hasPrefix("/v1/actions/"):
            json(["ok": true, "result": NSNull()])
        default:
            json(["ok": false, "error": "not found"], status: 404)
        }
    }

    /// The request's JSON body (a URLProtocol gets it as a stream).
    private func body() -> [String: Any] {
        var data = request.httpBody ?? Data()
        if data.isEmpty, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let read = stream.read(&buffer, maxLength: buffer.count)
                if read <= 0 { break }
                data.append(buffer, count: read)
            }
        }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }

    private func json(_ body: Any, status: Int = 200, headers: [String: String] = [:]) {
        let data = (try? JSONSerialization.data(withJSONObject: body, options: [.fragmentsAllowed])) ?? Data()
        var all = headers
        all["Content-Type"] = "application/json"
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: all)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
}
#endif
