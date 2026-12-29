import SwiftUI

/// One thing a key does with a hardware keyboard: an item of the menu bar (and of the overlay iPadOS shows while ⌘ is
/// held) and a row of the command menu (⌘K). The keys are the web inbox's (apps/web/src/shell/keys.ts).
struct KeyCommand: Identifiable {
    let id: String
    let title: String
    let symbol: String
    var key: KeyEquivalent?
    var modifiers: EventModifiers = []
    var enabled = true
    var destructive = false
    let run: () -> Void

    /// How the key reads in the command menu: "J", "⌘K", "↩".
    var hint: String { key.map { KeyHint.text($0.character, modifiers) } ?? "" }
}

/// Equal when the menu item would look and act the same: the action itself is left out (a closure), so a list rebuilt
/// with every redraw compares equal and the menu bar is not rebuilt each time (which redraws again: a busy loop).
extension KeyCommand: Equatable {
    static func == (a: KeyCommand, b: KeyCommand) -> Bool {
        a.id == b.id && a.title == b.title && a.symbol == b.symbol && a.key?.character == b.key?.character
            && a.modifiers == b.modifiers && a.enabled == b.enabled && a.destructive == b.destructive
    }
}

/// A key written the way Apple's menus write it.
enum KeyHint {
    private static let glyphs: [Character: String] = [
        KeyEquivalent.return.character: "↩",
        KeyEquivalent.escape.character: "⎋",
        KeyEquivalent.upArrow.character: "↑",
        KeyEquivalent.downArrow.character: "↓",
        KeyEquivalent.leftArrow.character: "←",
        KeyEquivalent.rightArrow.character: "→",
        KeyEquivalent.delete.character: "⌫",
        KeyEquivalent.tab.character: "⇥",
    ]

    static func text(_ key: Character, _ modifiers: EventModifiers) -> String {
        var text = ""
        if modifiers.contains(.control) { text += "⌃" }
        if modifiers.contains(.option) { text += "⌥" }
        if modifiers.contains(.shift) { text += "⇧" }
        if modifiers.contains(.command) { text += "⌘" }
        return text + (glyphs[key] ?? String(key).uppercased())
    }
}

/// Moving through a list of calls with J and K (or the arrows), as the web's cursor does.
enum KeyNav {
    /// The id `by` steps away from `id` in `ids`. From nothing: the first going down, the last going up. Nil past
    /// either end.
    static func step(from id: String?, in ids: [String], by: Int) -> String? {
        guard !ids.isEmpty else { return nil }
        guard let id, let i = ids.firstIndex(of: id) else { return by > 0 ? ids.first : ids.last }
        let j = i + by
        return ids.indices.contains(j) ? ids[j] : nil
    }

    /// The list to step through: the view as it is now, or, once the current call has left it (marked done, filed as
    /// spam), the list as it was, so J still goes on from where it was.
    static func base(live: [String], snapshot: [String], current: String?) -> [String] {
        guard let current, !live.contains(current), snapshot.contains(current) else { return live }
        return snapshot
    }

    /// Where to go once `id` is gone: the next call, else the one before, else nowhere.
    static func after(removing id: String, from ids: [String]) -> String? {
        guard let i = ids.firstIndex(of: id) else { return nil }
        if ids.indices.contains(i + 1) { return ids[i + 1] }
        return i > 0 ? ids[i - 1] : nil
    }
}

/// The inbox's keys for the call under the cursor (or the calls picked in Select): the Call menu.
struct InboxKeys: Equatable {
    var commands: [KeyCommand]
    /// The calls the commands act on: with other calls the actions differ even where the menu looks the same.
    var targets: [String]
}

/// The app's keys that work on every tab: the Go menu (tabs, the inbox views, search, the command menu).
struct AppKeys: Equatable {
    var go: [KeyCommand]
    var views: [KeyCommand]
    /// Opens the command menu with these commands and the Go menu's.
    var openPalette: ([KeyCommand]) -> Void

    static func == (a: AppKeys, b: AppKeys) -> Bool { a.go == b.go && a.views == b.views }
}

private struct InboxKeysKey: FocusedValueKey { typealias Value = InboxKeys }
private struct AppKeysKey: FocusedValueKey { typealias Value = AppKeys }

extension FocusedValues {
    var inboxKeys: InboxKeys? {
        get { self[InboxKeysKey.self] }
        set { self[InboxKeysKey.self] = newValue }
    }

    var appKeys: AppKeys? {
        get { self[AppKeysKey.self] }
        set { self[AppKeysKey.self] = newValue }
    }
}

extension InboxView {
    /// The views 1 to 6 open, as on the web (apps/web/src/inbox-model.ts viewByKey).
    static let byKey: [InboxView] = [.all, .you, .ai, .spam, .reminders, .done]
}

/// The Call and Go menus of the menu bar. Their items carry the keys, so iPadOS lists them while ⌘ is held; they reach
/// the inbox through the focused scene values it sets.
struct AppCommands: Commands {
    @FocusedValue(\.appKeys) private var app
    @FocusedValue(\.inboxKeys) private var inbox

    var body: some Commands {
        CommandMenu(L("menu.call")) {
            if let inbox {
                KeyButtons(commands: inbox.commands)
            }
        }
        CommandMenu(L("menu.go")) {
            if let app {
                KeyButtons(commands: app.go)
                Divider()
                KeyButtons(commands: app.views)
                Divider()
                Button(L("command.commands"), systemImage: "command") { app.openPalette(inbox?.commands ?? []) }
                    .keyboardShortcut("k", modifiers: .command)
            }
        }
    }
}

/// Menu items for commands, each with its key.
struct KeyButtons: View {
    let commands: [KeyCommand]

    var body: some View {
        ForEach(commands) { command in
            Button(role: command.destructive ? .destructive : nil, action: command.run) {
                Label(command.title, systemImage: command.symbol)
            }
            .keyboardShortcut(command.key.map { KeyboardShortcut($0, modifiers: command.modifiers) })
            .disabled(!command.enabled)
        }
    }
}

/// A key with no item of its own in the menus (the arrows next to J and K, the G chords): an invisible button.
struct HiddenKey: View {
    let key: KeyEquivalent
    let run: () -> Void

    var body: some View {
        Button(action: run) { EmptyView() }
            .keyboardShortcut(key, modifiers: [])
            .opacity(0)
            .frame(width: 0, height: 0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// What the command menu was opened with.
struct PaletteRequest: Identifiable {
    let id = UUID()
    let commands: [KeyCommand]
}

/// ⌘K: every command of the menus that can run now, found by typing; Return runs the first. The chosen one runs once
/// the sheet has gone (so a command that opens a sheet of its own can).
struct CommandPalette: View {
    let commands: [KeyCommand]
    @Binding var chosen: KeyCommand?
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @FocusState private var searching: Bool

    private var shown: [KeyCommand] {
        let ready = commands.filter(\.enabled)
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return ready }
        return ready.filter { $0.title.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        NavigationStack {
            List(shown) { command in
                Button {
                    choose(command)
                } label: {
                    HStack {
                        Label(command.title, systemImage: command.symbol)
                        Spacer()
                        Text(command.hint)
                            .font(.subheadline.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("command-\(command.id)")
            }
            .listStyle(.plain)
            .overlay {
                if shown.isEmpty { ContentUnavailableView.search(text: query) }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always),
                        prompt: L("commandMenu.placeholder"))
            .searchFocused($searching)
            .onSubmit(of: .search) {
                if let first = shown.first { choose(first) }
            }
            .navigationTitle(L("command.commands"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L("common.cancel"), role: .cancel) { dismiss() }
                }
            }
        }
        .onAppear { searching = true }
    }

    private func choose(_ command: KeyCommand) {
        chosen = command
        dismiss()
    }
}
