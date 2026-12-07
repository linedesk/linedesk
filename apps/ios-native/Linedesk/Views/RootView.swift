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
    @State private var inboxView: InboxView = .all
    @State private var contact: Contact?
    /// Bumped shortly after the iPhone Duo folds or unfolds (or an iPad window changes between one and two columns):
    /// the tabs are built again for the new width, so no bar button stays behind from the old layout. What is open
    /// (the tab, the inbox view, the open call or contact) lives here and stays.
    @State private var poseGen = 0
    /// The command menu (⌘K) while it is open, and the command picked in it (run once it has closed).
    @State private var palette: PaletteRequest?
    @State private var paletteChoice: KeyCommand?

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab(L("tab.inbox"), systemImage: "tray.fill", value: Tab.inbox) {
                InboxScreen(path: $inboxPath, view: $inboxView, keysOn: tab == .inbox && palette == nil) { tab = $0 }
            }
            .badge(Inbox.unreadNeedsYou(store.calls))
            SwiftUI.Tab(L("tab.contacts"), systemImage: "person.2.fill", value: Tab.contacts) {
                ContactsTab(selected: $contact)
            }
            SwiftUI.Tab(L("tab.settings"), systemImage: "gearshape.fill", value: Tab.settings) {
                NavigationStack { SettingsScreen() }
            }
            SwiftUI.Tab(L("tab.search"), systemImage: "magnifyingglass", value: Tab.search, role: .search) {
                NavigationStack { SearchScreen() }
            }
        }
        .id(poseGen)
        // The tab bar does not shrink on scroll: on the closed iPhone Duo it lives in the side strip, where a shrunk
        // bar leaves empty glass capsules behind.
        .onChange(of: sizeClass) { _, _ in
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(400))
                poseGen += 1
            }
        }
        // The live call shows while a list is on screen, never over an open call and its actions. On a wide screen
        // the inbox already lists it on top, and the bar there would cover the open call's Call back (open Duo).
        .modifier(LiveCallPlace(enabled: sizeClass == .regular ? tab != .inbox : !(tab == .inbox && !inboxPath.isEmpty)) { call in
            tab = .inbox
            inboxPath = [call.id]
        })
        // Undo after a delete, over the list or the call alike.
        .overlay(alignment: .bottom) { UndoToast().animation(.default, value: store.undoOffer?.id) }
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
        .focusedSceneValue(\.appKeys, appKeys)
        .sheet(item: $palette, onDismiss: {
            paletteChoice?.run()
            paletteChoice = nil
        }) { request in
            CommandPalette(commands: request.commands, chosen: $paletteChoice)
        }
    }

    /// The Go menu: the tabs (⌘1, ⌘2, ⌘, and ⌘F, as Apple's apps have them) and the inbox views 1 to 6.
    private var appKeys: AppKeys {
        let go = [
            KeyCommand(id: "goInbox", title: L("command.goToInbox"), symbol: "tray", key: "1", modifiers: .command) {
                tab = .inbox
            },
            KeyCommand(id: "goContacts", title: L("command.goToContacts"), symbol: "person.2", key: "2",
                       modifiers: .command) { tab = .contacts },
            KeyCommand(id: "goSettings", title: L("command.goToSettings"), symbol: "gearshape", key: ",",
                       modifiers: .command) { tab = .settings },
            KeyCommand(id: "search", title: L("command.searchCalls"), symbol: "magnifyingglass", key: "f",
                       modifiers: .command) { tab = .search },
        ]
        // Plain digits only while the inbox is on screen: on the other tabs they are typing.
        let inboxOn = tab == .inbox && palette == nil
        let views = InboxView.byKey.enumerated().map { i, v in
            KeyCommand(id: "view-\(v.rawValue)", title: v.title(assistant: store.assistantName), symbol: v.symbol,
                       key: KeyEquivalent(Character(String(i + 1))), enabled: inboxOn) { inboxView = v }
        }
        return AppKeys(go: go, views: views) { inboxCommands in
            palette = PaletteRequest(commands: inboxCommands + go + views)
        }
    }
}
