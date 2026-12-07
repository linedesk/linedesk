import SwiftUI

@main
struct LinedeskApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var store = Store(api: Server.client())

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .tint(Brand.ink)
                .task { await store.start() }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { store.open(url) }
                }
                .onOpenURL { store.open($0) }
        }
        // The Call and Go menus: what the keys do, listed while ⌘ is held.
        .commands { AppCommands() }
    }
}

/// Which server the app talks to: the build's (Linedesk Cloud), or another one a self-hoster typed at sign-in. In
/// debug builds `-stubServer` runs the app against the demo server inside it (UI tests and screenshots).
enum Server {
    static let key = "linedesk.server"

    static var builtIn: URL {
        #if DEBUG
        // The demo server stands in for Linedesk Cloud (its providers show, as on the real one).
        if ProcessInfo.processInfo.arguments.contains("-stubServer") { return StubServer.base }
        #endif
        let value = Bundle.main.object(forInfoDictionaryKey: "LinedeskServer") as? String
        return value.flatMap(URL.init(string:)) ?? URL(string: "https://app.linedesk.ai")!
    }

    static var current: URL {
        UserDefaults.standard.string(forKey: key).flatMap(URL.init(string:)) ?? builtIn
    }

    /// The address a self-hoster typed ("linedesk.example.com" or "https://linedesk.example.com"): https only.
    static func parse(_ text: String) -> URL? {
        var text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.contains("://") { text = "https://" + text }
        guard let url = URL(string: text), url.scheme == "https", let host = url.host, !host.isEmpty
        else { return nil }
        return url
    }

    @MainActor
    static func client() -> APIClient {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-stubServer") {
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [StubServer.self]
            return APIClient(base: StubServer.base, session: URLSession(configuration: config), vault: MemoryVault())
        }
        #endif
        KeychainVault.forgetAfterReinstall()
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return APIClient(base: current, session: URLSession(configuration: config), vault: KeychainVault())
    }
}

extension Store {
    /// A link to a call (`…/#call/<id>`, `…/calls/<id>`, `?call=<id>`) opens it; anything else is ignored.
    func open(_ url: URL) {
        let text = url.absoluteString
        guard let range = text.range(of: #"call[s]?[/=]([A-Za-z0-9_-]{6,})"#, options: .regularExpression) else { return }
        let id = text[range].split(whereSeparator: { $0 == "/" || $0 == "=" }).last.map(String.init)
        if let id { openCallId = id }
    }
}
