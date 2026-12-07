import SwiftUI
import WebKit

/// The account, the workspace, this phone's notifications and sign-out. Everything deeper (the assistant, numbers,
/// team, billing) opens the web app inside the app, signed in. Nothing to buy here (App Store rule 3.1.1).
struct SettingsScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var web: WebPage?
    @State private var push = false
    @State private var pushBusy = false
    @State private var pushDenied = false
    @State private var confirmSignOut = false

    var body: some View {
        Form {
            Section {
                Button { web = WebPage(path: "/#account/profile") } label: {
                    HStack(spacing: 14) {
                        Avatar(name: store.user?.name, size: 56)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(store.user?.name ?? "").font(.title3.weight(.semibold)).foregroundStyle(.primary)
                            Text(store.user?.email ?? "").font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }
                .accessibilityIdentifier("profile")
            }
            Section(L("settings.workspace")) {
                if let me = store.me, me.workspaces.count > 1 {
                    Picker(
                        selection: Binding(
                            get: { me.workspace?.id ?? "" },
                            set: { id in Task { await store.switchWorkspace(id) } })
                    ) {
                        ForEach(me.workspaces.filter { $0.disabled != true }) { Text($0.name).tag($0.id) }
                    } label: {
                        Label(L("settings.workspace"), systemImage: "building.2")
                    }
                } else {
                    LabeledContent {
                        Text(store.workspaceName)
                    } label: {
                        Label(L("settings.workspace"), systemImage: "building.2")
                    }
                }
                link(L("settings.assistant", store.assistantName), "waveform", "/#assistant")
                link(L("settings.phoneNumbers"), "phone", "/#workspace/phone")
                link(L("settings.team"), "person.2", "/#workspace/team")
                link(L("settings.workspaceSettings"), "gearshape.2", "/#workspace/general")
            }
            Section {
                Toggle(isOn: Binding(get: { push }, set: { on in Task { await setPush(on) } })) {
                    Label(L("settings.notifications"), systemImage: "bell.badge")
                }
                .disabled(pushBusy)
                .accessibilityIdentifier("notifications")
            } header: {
                Text(L("settings.thisPhone"))
            } footer: {
                Text(L(pushDenied ? "settings.notificationsDenied" : "settings.notificationsLine"))
            }
            Section(L("settings.account")) {
                link(L("settings.profile"), "person.crop.circle", "/#account/profile")
                link(L("settings.security"), "lock", "/#account/security")
                Button(L("settings.signOut"), role: .destructive) { confirmSignOut = true }
                    .accessibilityIdentifier("signOut")
            }
            Section {
                Button(L("settings.deleteAccount"), role: .destructive) { web = WebPage(path: "/#workspace/team") }
            } footer: {
                Text(L("settings.deleteAccountLine"))
            }
            Section {
            } footer: {
                Text(L("settings.version", appVersion, store.api.base.host ?? ""))
                    .frame(maxWidth: .infinity)
            }
        }
        .readableWidth()
        .navigationTitle(L("tab.settings"))
        .sheet(item: $web) { WebSheet(page: $0) }
        .confirmationDialog(L("settings.signOutQuestion"), isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button(L("settings.signOut"), role: .destructive) { Task { await store.signOut() } }
        }
        .task { await readPush() }
        .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await readPush() } } }
    }

    private var appVersion: String {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? ""
    }

    private func link(_ title: String, _ symbol: String, _ path: String) -> some View {
        Button { web = WebPage(path: path) } label: {
            HStack {
                Label(title, systemImage: symbol).foregroundStyle(.primary)
                Spacer()
                Image(systemName: "arrow.up.right").font(.footnote).foregroundStyle(.tertiary)
            }
        }
    }

    private func readPush() async {
        let status = await Push.shared.status()
        pushDenied = status == .denied
        push = status == .authorized && Push.shared.token != nil
    }

    private func setPush(_ on: Bool) async {
        pushBusy = true
        defer { pushBusy = false }
        do {
            if on {
                push = try await Push.shared.enable(api: store.api)
                pushDenied = !push
            } else {
                try await Push.shared.disable(api: store.api)
                push = false
            }
        } catch {
            store.notice = error.localizedDescription
            await readPush()
        }
    }
}

/// A page of the web app to open inside the app.
struct WebPage: Identifiable {
    var id: String { path }
    var path: String
}

/// The web app in a sheet, signed in with the app's session, for the settings that live there.
struct WebSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let page: WebPage

    var body: some View {
        NavigationStack {
            WebView(url: URL(string: page.path, relativeTo: store.api.base)!.absoluteURL, base: store.api.base,
                    cookies: store.api.cookies)
                .ignoresSafeArea(edges: .bottom)
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(L("common.done")) { dismiss() }
                    }
                }
                .navigationBarTitleDisplayMode(.inline)
        }
        // Changes made there (an assistant's name, a new number) come back through read sync.
        .onDisappear { Task { await store.refresh() } }
    }
}

private struct WebView: UIViewRepresentable {
    let url: URL
    let base: URL
    let cookies: [SavedCookie]

    func makeCoordinator() -> WebPolicy { WebPolicy(origin: APIClient.origin(of: base)) }

    func makeUIView(context: Context) -> WKWebView {
        let origin = APIClient.origin(of: base)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // The web app treats this view as the Linedesk app (isNativeApp in apps/web/src/native/mobile/platform.ts):
        // no buying here (App Store rule 3.1.1). Only on the server's own pages (security review of #2079, M3).
        let marker = "if (location.origin === \(Self.jsString(origin))) window.CapacitorCustomPlatform = { name: 'ios', plugins: {} };"
        config.userContentController.addUserScript(WKUserScript(
            source: marker, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        let store = config.websiteDataStore.httpCookieStore
        let group = DispatchGroup()
        for saved in cookies {
            // The cookie as the server set it: HttpOnly, Secure, SameSite and expiry kept (security review, M2).
            var props: [HTTPCookiePropertyKey: Any] = [
                .domain: base.host ?? "", .path: "/", .name: saved.name, .value: saved.value,
                HTTPCookiePropertyKey("HttpOnly"): saved.httpOnly ? "TRUE" : "FALSE",
            ]
            if saved.secure || base.scheme == "https" { props[.secure] = "TRUE" }
            if let expires = saved.expires { props[.expires] = expires }
            if let sameSite = saved.sameSite {
                props[.sameSitePolicy] = sameSite == "strict" ? HTTPCookieStringPolicy.sameSiteStrict : .sameSiteLax
            }
            if let cookie = HTTPCookie(properties: props) {
                group.enter()
                store.setCookie(cookie) { group.leave() }
            }
        }
        group.notify(queue: .main) { view.load(URLRequest(url: url)) }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    private static func jsString(_ s: String) -> String {
        let data = try? JSONEncoder().encode(s)
        return data.flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
    }
}

/// Only the server's own pages open in the in-app web view; any other link (a provider's site, docs, mail, phone)
/// opens outside it, in Safari or its app (security review of #2079, M3).
@MainActor
final class WebPolicy: NSObject, WKNavigationDelegate, WKUIDelegate {
    let origin: String

    init(origin: String) { self.origin = origin }

    private func ours(_ url: URL?) -> Bool {
        guard let url else { return false }
        if url.scheme == "about" { return true }
        return APIClient.origin(of: url) == origin
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // Frames inside a page (a captcha, a provider's widget) load where they are; only the page itself is limited.
        if ours(action.request.url) || action.targetFrame.map({ !$0.isMainFrame }) == true { return .allow }
        if let url = action.request.url { await UIApplication.shared.open(url) }
        return .cancel
    }

    // A link that opens a new window: the server's own page in this view, anything else outside.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url {
            if ours(url) { webView.load(URLRequest(url: url)) } else { UIApplication.shared.open(url) }
        }
        return nil
    }
}
