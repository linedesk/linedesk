import SwiftUI

/// Sign-in, or the app: the tabs (Inbox, Contacts, Settings, Search) in the glass tab bar.
struct RootView: View {
    @Environment(Store.self) private var store

    var body: some View {
        Group {
            switch store.phase {
            case .starting:
                ProgressView().controlSize(.large)
            case .signedOut:
                SignInView()
            case .noWorkspace:
                NoWorkspaceView()
            case .offline:
                ContentUnavailableView {
                    Label(L("offline.title"), systemImage: "wifi.slash")
                } description: {
                    Text(L("error.offline"))
                } actions: {
                    Button(L("offline.retry")) { Task { await store.start() } }
                        .buttonStyle(.glassProminent)
                }
            case .ready:
                MainTabs()
            }
        }
        .alert(
            L("common.error"),
            isPresented: Binding(get: { store.notice != nil }, set: { if !$0 { store.notice = nil } })
        ) {
            Button(L("common.ok"), role: .cancel) {}
        } message: {
            Text(store.notice ?? "")
        }
    }
}

struct NoWorkspaceView: View {
    @Environment(Store.self) private var store
    @State private var web: WebPage?

    var body: some View {
        ContentUnavailableView {
            Label(L("noWorkspace.title"), systemImage: "building.2")
        } description: {
            Text(L("noWorkspace.line"))
        } actions: {
            Button(L("noWorkspace.openWeb")) { web = WebPage(path: "/") }
                .buttonStyle(.glassProminent)
            Button(L("settings.signOut"), role: .destructive) { Task { await store.signOut() } }
        }
        .sheet(item: $web) { WebSheet(page: $0) }
    }
}

struct MainTabs: View {
    enum Tab: Hashable { case inbox, contacts, settings, search }
    @Environment(Store.self) private var store
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var tab: Tab = .inbox
    @State private var inboxPath: [String] = []

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab(L("tab.inbox"), systemImage: "tray.fill", value: Tab.inbox) {
                InboxScreen(path: $inboxPath)
            }
            .badge(Inbox.unreadNeedsYou(store.calls))
            SwiftUI.Tab(L("tab.contacts"), systemImage: "person.2.fill", value: Tab.contacts) {
                NavigationStack { ContactsScreen() }
            }
            SwiftUI.Tab(L("tab.settings"), systemImage: "gearshape.fill", value: Tab.settings) {
                NavigationStack { SettingsScreen() }
            }
            SwiftUI.Tab(L("tab.search"), systemImage: "magnifyingglass", value: Tab.search, role: .search) {
                NavigationStack { SearchScreen() }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        // The live call shows while a list is on screen, never over an open call and its actions.
        .modifier(LiveCallPlace(enabled: sizeClass == .regular || !(tab == .inbox && !inboxPath.isEmpty)) { call in
            tab = .inbox
            inboxPath = [call.id]
        })
        .onChange(of: store.openCallId) { _, id in
            guard let id else { return }
            store.openCallId = nil
            tab = .inbox
            inboxPath = [id]
        }
        .task {
            Push.shared.ready { id in store.openCallId = id }
            await Push.shared.registerAgain(api: store.api)
        }
    }
}
