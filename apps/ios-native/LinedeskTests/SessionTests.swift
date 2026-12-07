import XCTest
@testable import Linedesk

/// The session only ever goes to the server that set it (security review of #2079, M1).
@MainActor
final class SessionTests: XCTestCase {
    private func client(_ base: String, _ vault: MemoryVault) -> APIClient {
        APIClient(base: URL(string: base)!, session: .shared, vault: vault)
    }

    func testCookiesOnlyForTheirOrigin() {
        let vault = MemoryVault()
        vault.session = SavedSession(origin: "https://app.linedesk.ai", cookies: [
            SavedCookie(name: "__Secure-linedesk.session_token", value: "abc"),
        ])
        let cloud = client("https://app.linedesk.ai", vault)
        XCTAssertTrue(cloud.hasSession)
        XCTAssertEqual(cloud.cookieHeader, "__Secure-linedesk.session_token=abc")

        let other = client("https://desk.example.com", vault)
        XCTAssertFalse(other.hasSession)
        XCTAssertEqual(other.cookieHeader, "")
        XCTAssertTrue(other.cookies.isEmpty)

        let otherPort = client("https://app.linedesk.ai:8443", vault)
        XCTAssertFalse(otherPort.hasSession)
    }

    func testExpiredCookiesAreNotSent() {
        let vault = MemoryVault()
        vault.session = SavedSession(origin: "https://app.linedesk.ai", cookies: [
            SavedCookie(name: "linedesk.session_token", value: "old", expires: Date().addingTimeInterval(-60)),
        ])
        XCTAssertFalse(client("https://app.linedesk.ai", vault).hasSession)
    }

    func testForgetSession() {
        let vault = MemoryVault()
        vault.session = SavedSession(origin: "https://app.linedesk.ai", cookies: [SavedCookie(name: "a.session_token", value: "x")])
        let api = client("https://app.linedesk.ai", vault)
        api.workspaceId = "ws"
        api.forgetSession()
        XCTAssertNil(vault.session)
        XCTAssertNil(api.workspaceId)
    }

    func testOrigin() {
        XCTAssertEqual(APIClient.origin(of: URL(string: "https://app.linedesk.ai/v1/me?x=1")!), "https://app.linedesk.ai")
        XCTAssertEqual(APIClient.origin(of: URL(string: "http://localhost:3100/")!), "http://localhost:3100")
    }

    func testPKCEVerifierIsAToken() {
        for _ in 0..<20 { XCTAssertTrue(PKCE.isToken(PKCE.verifier())) }
    }

    /// A self-hoster's address: with or without https://, never plain http.
    func testServerAddress() {
        XCTAssertEqual(Server.parse(" linedesk.example.com ")?.absoluteString, "https://linedesk.example.com")
        XCTAssertEqual(Server.parse("https://desk.example.com:8443")?.absoluteString, "https://desk.example.com:8443")
        XCTAssertNil(Server.parse("http://desk.example.com"))
        XCTAssertNil(Server.parse(""))
    }
}
