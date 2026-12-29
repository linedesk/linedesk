import SwiftUI

/// A Mail-like list of calls. The view (Needs you, Handled by Maya, Spam, Assigned to me, Unassigned, Reminders, Done)
/// is the title menu; a swipe marks a call done, reminds later, deletes or assigns it; pull to refresh. On a wide
/// screen (iPad, a large or foldable display) the list stays on the left and the open call shows on the right.
/// Select (or a two-finger swipe on a wide screen) picks several calls for the bar at the bottom. With a hardware
/// keyboard the web inbox's keys work (the Call menu, `inboxKeys`): J and K move, E done, H remind, and so on.
struct InboxScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Binding var path: [String]
    @Binding var view: InboxView
    /// Whether the inbox's keys are on: the inbox is the tab on screen and no sheet takes the typing.
    var keysOn = true
    /// Opens another tab (G C, G S).
    var go: (MainTabs.Tab) -> Void = { _ in }
    @State private var reminding: Call?
    @State private var assigning: Call?
    @State private var bulkReminding: [Call]?
    @State private var bulkAssigning: [Call]?
    @State private var editMode: EditMode = .inactive
    @State private var picked: Set<String> = []
    /// The call J and K stand on in the phone's list (no call open): Return opens it.
    @State private var cursor: String?
    /// The list as it was at the last step, so J goes on after the call it stood on left the view.
    @State private var order: [String] = []
    /// G was pressed: the next key until then goes somewhere (G I, G E, G H, G C, G S).
    @State private var chordUntil: Date?

    private var editing: Bool { editMode.isEditing }
    private var wide: Bool { sizeClass == .regular }

    var body: some View {
        Group {
            if wide {
                NavigationSplitView {
                    list(selection: wideSelection)
                        // Wide enough for the view menu, Select and the sidebar button side by side (narrower, Select
                        // goes into the toolbar's overflow menu).
                        .navigationSplitViewColumnWidth(min: 360, ideal: 380, max: 460)
                        .remindSheet(for: $reminding)
                        .assignSheet(for: $assigning)
                } detail: {
                    if let id = path.last {
                        NavigationStack {
                            CallPage(callId: id, view: view, path: $path)
                        }
                        .id(view)
                    } else {
                        EmptyNote(title: L("inbox.noCallOpen"), symbol: "phone")
                    }
                }
            } else {
                // The stack writes an empty path while it goes away (the Duo unfolds): only a change on one page counts,
                // so the open call stays open across a fold.
                NavigationStack(path: Binding(get: { path }, set: { if sizeClass != .regular { path = $0 } })) {
                    list(selection: editing ? $picked : nil)
                        .navigationDestination(for: String.self) { id in
                            CallPage(callId: id, view: view, path: $path)
                        }
                }
                // Here and not on the list: H and A also work while a call is open over it.
                .remindSheet(for: $reminding)
                .assignSheet(for: $assigning)
            }
        }
        .background {
            if keysOn { hiddenKeys }
        }
        .focusedSceneValue(\.inboxKeys, keysOn ? InboxKeys(commands: keyCommands, targets: targets.map(\.id)) : nil)
        .onChange(of: view) { _, _ in
            setEditing(false)
            cursor = nil
        }
    }

    /// The split view's selection: the open call, or the picked calls while selecting. A two-finger swipe over several
    /// rows starts selecting. Likewise the split view's list clears its selection while it goes away (the Duo folds).
    private var wideSelection: Binding<Set<String>> {
        Binding(get: { editing ? picked : Set(path.suffix(1)) }, set: { ids in
            if editing {
                picked = ids
            } else if ids.count > 1 {
                picked = ids
                editMode = .active
            } else if sizeClass == .regular {
                path = ids.first.map { [$0] } ?? []
            }
        })
    }

    private func list(selection: Binding<Set<String>>?) -> some View {
        let calls = store.list(view)
        return List(selection: selection) {
                // The views side by side above the calls, with their counts, as on the web (InboxHead's tabs). A row
                // of the list, so it scrolls away with it (a bar over the list stayed empty after the Duo unfolded).
                if !editing {
                    ViewChips(view: $view)
                        .listRowInsets(EdgeInsets())
                        .listRowSeparator(.hidden)
                }
                ForEach(calls) { call in
                    NavigationLink(value: call.id) {
                        CallRow(call: call, repeats: Inbox.repeats(of: call, in: store.calls))
                    }
                    .accessibilityIdentifier("call-\(call.id)")
                    .listRowBackground(!wide && path.isEmpty && cursor == call.id ? Color(.systemGray5) : nil)
                    .swipeActions(edge: .leading) {
                        if call.unread {
                            Button(L("inbox.row.markRead"), systemImage: "envelope.open") { store.markRead(call) }
                                .tint(.gray)
                        } else {
                            Button(L("inbox.row.markUnread"), systemImage: "envelope.badge") { store.markUnread(call) }
                                .tint(Brand.live)
                        }
                        if store.canAssign, store.canWrite {
                            Button(L("inbox.action.assign"), systemImage: "person.crop.circle") { assigning = call }
                                .tint(Brand.ink)
                        }
                    }
                    .swipeActions(edge: .trailing) {
                        if call.isDone {
                            Button(L("inbox.action.notDone"), systemImage: "tray.and.arrow.up") { store.markNotDone(call) }
                                .tint(Brand.ink)
                        } else {
                            Button(L("inbox.action.done"), systemImage: "checkmark") { store.markDone(call) }
                                .tint(Brand.ink)
                        }
                        Button(L("inbox.action.remind"), systemImage: "clock") { reminding = call }
                            .tint(.gray)
                        if store.canWrite, !call.isLive {
                            Button(L("inbox.action.delete"), systemImage: "trash", role: .destructive) { delete(call) }
                        }
                    }
                    .contextMenu { menu(for: call) }
                }
            }
            .listStyle(.plain)
            .environment(\.editMode, $editMode)
            .overlay {
                if !store.loaded {
                    ProgressView()
                } else if calls.isEmpty {
                    EmptyNote(title: view.empty(assistant: store.assistantName), symbol: view.symbol)
                }
            }
            .refreshable { await store.refresh() }
            .navigationTitle(editing ? L("inbox.bulk.selected", picked.count) : view.title(assistant: store.assistantName))
            .navigationSubtitle(editing ? "" : subtitle)
            .toolbarTitleMenu {
                Picker(L("inbox.views"), selection: $view) {
                    ForEach(InboxView.allCases.filter { !$0.byAssignee || store.canAssign }) { v in
                        Label(v.title(assistant: store.assistantName), systemImage: v.symbol).tag(v)
                    }
                }
            }
            .toolbar {
                if store.canWrite, !calls.isEmpty || editing {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(editing ? L("common.done") : L("inbox.bulk.select")) { setEditing(!editing) }
                            .accessibilityIdentifier("select")
                    }
                }
                if editing {
                    bulkBar(calls.filter { picked.contains($0.id) })
                }
            }
            // While selecting on a phone the bar at the bottom takes the tab bar's place, as in Mail.
            .toolbar(editing && !wide ? .hidden : .automatic, for: .tabBar)
            .bulkRemindSheet(for: $bulkReminding) { setEditing(false) }
            .bulkAssignSheet(for: $bulkAssigning) { setEditing(false) }
            // Assigned to me and Unassigned go away with the team's second member.
            .onChange(of: store.canAssign) { _, can in
                if !can, view.byAssignee { view = .all }
            }
    }

    /// Done, Remind, Assign, Mark read and Delete for the picked calls (apps/web/src/inbox/BulkBar.tsx).
    @ToolbarContentBuilder private func bulkBar(_ chosen: [Call]) -> some ToolbarContent {
        ToolbarItemGroup(placement: .bottomBar) {
            Button(L("inbox.action.done"), systemImage: "checkmark") { each(chosen, store.markDone) }
                .disabled(chosen.isEmpty)
                .accessibilityIdentifier("bulkDone")
            Button(L("inbox.action.remind"), systemImage: "clock") { bulkReminding = chosen }
                .disabled(chosen.isEmpty)
            if store.canAssign {
                Button(L("inbox.action.assign"), systemImage: "person.crop.circle") { bulkAssigning = chosen }
                    .disabled(chosen.isEmpty)
            }
            if chosen.isEmpty || chosen.contains(where: \.unread) {
                Button(L("inbox.row.markRead"), systemImage: "envelope.open") { each(chosen, store.markRead) }
                    .disabled(chosen.isEmpty)
            } else {
                Button(L("inbox.row.markUnread"), systemImage: "envelope.badge") { each(chosen, store.markUnread) }
            }
        }
        ToolbarSpacer(.flexible, placement: .bottomBar)
        ToolbarItem(placement: .bottomBar) {
            Button(L("inbox.action.delete"), systemImage: "trash", role: .destructive) {
                store.delete(chosen)
                if let open = path.last, chosen.contains(where: { $0.id == open }) { path = [] }
                setEditing(false)
            }
            .disabled(chosen.isEmpty || chosen.allSatisfy(\.isLive))
        }
    }

    private func each(_ calls: [Call], _ act: (Call) -> Void) {
        calls.forEach(act)
        setEditing(false)
    }

    private func setEditing(_ on: Bool) {
        editMode = on ? .active : .inactive
        if !on { picked = [] }
    }

    // MARK: Keys

    /// The call the keys act on: the open one (on a wide screen the selected one), else the cursor's in the list.
    private var target: String? { path.last ?? (wide ? nil : cursor) }

    /// The calls a call key acts on: the picked ones while selecting, else the target.
    private var targets: [Call] {
        if editing { return store.list(view).filter { picked.contains($0.id) } }
        return target.flatMap { store.call($0) }.map { [$0] } ?? []
    }

    /// The Call menu: the web's keys where iPadOS has them (apps/web/src/shell/keys.ts). # deletes and ! files as spam,
    /// as on the web.
    private var keyCommands: [KeyCommand] {
        let calls = targets
        let some = !calls.isEmpty && store.canWrite
        let allDone = some && calls.allSatisfy(\.isDone)
        let anyUnread = calls.contains(where: \.unread)
        let allSpam = some && calls.allSatisfy { $0.outcome == "spam" }
        var list = [
            KeyCommand(id: "next", title: L("call.next"), symbol: "chevron.down", key: "j", enabled: !editing) { move(1) },
            KeyCommand(id: "previous", title: L("call.previous"), symbol: "chevron.up", key: "k", enabled: !editing) {
                move(-1)
            },
            KeyCommand(id: "open", title: L("command.openCall"), symbol: "arrow.right", key: .return,
                       enabled: !wide && !editing && path.isEmpty && cursor != nil) { open() },
            KeyCommand(id: "back", title: L("command.back"), symbol: "chevron.left", key: .escape,
                       enabled: editing || !path.isEmpty) { back() },
            KeyCommand(id: "done", title: L(allDone ? "inbox.action.notDone" : "inbox.action.done"),
                       symbol: allDone ? "tray.and.arrow.up" : "checkmark", key: "e") {
                if consumeChord() {
                    view = .done
                    return
                }
                guard some else { return }
                each(calls, allDone ? store.markNotDone : store.markDone)
            },
            KeyCommand(id: "remind", title: L("inbox.remind.title"), symbol: "clock", key: "h") {
                if consumeChord() {
                    view = .reminders
                    return
                }
                guard some else { return }
                if editing { bulkReminding = calls } else { reminding = calls.first }
            },
        ]
        if store.canAssign {
            list.append(KeyCommand(id: "assign", title: L("inbox.action.assign"), symbol: "person.crop.circle", key: "a",
                                   enabled: some) {
                if editing { bulkAssigning = calls } else { assigning = calls.first }
            })
        }
        list += [
            KeyCommand(id: "read", title: L(anyUnread ? "inbox.row.markRead" : "inbox.row.markUnread"),
                       symbol: anyUnread ? "envelope.open" : "envelope.badge", key: "u", enabled: some) {
                each(calls, anyUnread ? store.markRead : store.markUnread)
            },
            KeyCommand(id: "spam", title: L(allSpam ? "inbox.action.notSpam" : "inbox.action.spam"),
                       symbol: allSpam ? "arrow.uturn.backward" : "xmark.bin", key: "#", enabled: some) {
                each(calls, allSpam ? store.markNotSpam : store.markSpam)
            },
            KeyCommand(id: "delete", title: L("inbox.action.delete"), symbol: "trash", key: "!",
                       enabled: some && calls.contains { !$0.isLive }, destructive: true) { remove(calls) },
            KeyCommand(id: "select", title: L("command.selectCall"), symbol: "checkmark.circle", key: "x",
                       enabled: store.canWrite && target != nil) { toggleSelect() },
        ]
        return list
    }

    /// The arrows next to J and K, and G with the keys that follow it.
    @ViewBuilder private var hiddenKeys: some View {
        HiddenKey(key: .downArrow) { if !editing { move(1) } }
        HiddenKey(key: .upArrow) { if !editing { move(-1) } }
        HiddenKey(key: .rightArrow) { if !wide, !editing, path.isEmpty { open() } }
        HiddenKey(key: .leftArrow) { if editing || !path.isEmpty { back() } }
        HiddenKey(key: "g") { chordUntil = Date().addingTimeInterval(1.2) }
        HiddenKey(key: "i") { if consumeChord() { view = .all } }
        HiddenKey(key: "c") { if consumeChord() { go(.contacts) } }
        HiddenKey(key: "s") { if consumeChord() { go(.settings) } }
    }

    /// True once, right after G.
    private func consumeChord() -> Bool {
        guard let until = chordUntil else { return false }
        chordUntil = nil
        return until > Date()
    }

    /// J and K: the next or previous call. An open call (a phone) or the selected one (a wide screen) moves on; in the
    /// phone's list the cursor does.
    private func move(_ by: Int) {
        let ids = KeyNav.base(live: store.list(view).map(\.id), snapshot: order, current: target)
        guard let next = KeyNav.step(from: target, in: ids, by: by) else { return }
        order = ids
        if !path.isEmpty {
            path[path.count - 1] = next
        } else if wide {
            path = [next]
        } else {
            cursor = next
        }
    }

    private func open() {
        guard let cursor else { return }
        path = [cursor]
    }

    /// Esc: stop selecting, else close the open call (back to the list, the cursor on it).
    private func back() {
        if editing {
            setEditing(false)
            return
        }
        guard let id = path.popLast() else { return }
        cursor = id
    }

    /// X: pick the call under the cursor, or let it go; picking starts Select.
    private func toggleSelect() {
        guard let id = target else { return }
        if picked.contains(id) { picked.remove(id) } else { picked.insert(id) }
        editMode = .active
    }

    /// #: deletes the picked calls, or the open one and moves on to the next (as the call page's Delete does).
    private func remove(_ calls: [Call]) {
        if editing {
            store.delete(calls)
            if let open = path.last, calls.contains(where: { $0.id == open }) { path = [] }
            setEditing(false)
            return
        }
        guard let call = calls.first else { return }
        let ids = KeyNav.base(live: store.list(view).map(\.id), snapshot: order, current: call.id)
        let next = KeyNav.after(removing: call.id, from: ids)
        store.delete(call)
        order = ids.filter { $0 != call.id }
        if !path.isEmpty {
            if let next { path[path.count - 1] = next } else { path.removeLast() }
        } else {
            cursor = next
        }
    }

    /// Deletes from the list; on a wide screen the call open on the right closes with it.
    private func delete(_ call: Call) {
        store.delete(call)
        if path.last == call.id { path = [] }
    }

    private var subtitle: String {
        L("inbox.answeredToday", store.assistantName, Inbox.answeredToday(store.calls))
    }

    @ViewBuilder private func menu(for call: Call) -> some View {
        if let number = Inbox.callBackNumber(call, contact: store.contact(of: call)), let url = Dialer.url(number) {
            Button(L("inbox.row.callBack"), systemImage: "phone") { openURL(url) }
        }
        Button(L("inbox.remind.title"), systemImage: "clock") { reminding = call }
        if store.canAssign, store.canWrite {
            Menu {
                AssignPicker(call: call)
            } label: {
                Label(L("inbox.action.assign"), systemImage: "person.crop.circle")
            }
        }
        if call.unread {
            Button(L("inbox.row.markRead"), systemImage: "envelope.open") { store.markRead(call) }
        } else {
            Button(L("inbox.row.markUnread"), systemImage: "envelope.badge") { store.markUnread(call) }
        }
        Divider()
        if call.outcome == "spam" {
            Button(L("inbox.action.notSpam"), systemImage: "arrow.uturn.backward") { store.markNotSpam(call) }
        } else {
            Button(L("inbox.action.spam"), systemImage: "xmark.bin", role: .destructive) { store.markSpam(call) }
        }
        if store.canWrite, !call.isLive {
            Button(L("inbox.action.delete"), systemImage: "trash", role: .destructive) { delete(call) }
        }
    }
}

struct CallRow: View {
    @Environment(Store.self) private var store
    let call: Call
    var repeats = 1

    var body: some View {
        let contact = store.contact(of: call)
        let status = Inbox.status(call, segments: store.segments[call.id] ?? [])
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Group {
                if call.unread { UnreadDot() } else { Color.clear.frame(width: 9, height: 9) }
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(Inbox.callerName(call, contact: contact)).font(.headline).lineLimit(1)
                    if repeats > 1 {
                        Text(repeats.formatted()).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text(rowTime)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                HStack(spacing: 6) {
                    CallTags(call: call, status: status)
                    Text(Inbox.title(call)).font(.subheadline.weight(.medium)).lineLimit(1)
                }
                if let summary = call.summary, !summary.isEmpty {
                    Text(summary)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private var rowTime: String {
        if let at = call.reminderAt, Inbox.hasReminder(call) { return Format.listTime(at) }
        return Format.listTime(call.startedAt)
    }
}

/// "Remind me": the preset times as a sheet.
struct RemindSheet: ViewModifier {
    @Environment(Store.self) private var store
    @Binding var call: Call?

    func body(content: Content) -> some View {
        content.confirmationDialog(
            L("inbox.remind.title"),
            isPresented: Binding(get: { call != nil }, set: { if !$0 { call = nil } }),
            titleVisibility: .visible,
            presenting: call
        ) { call in
            ForEach(Reminders.options()) { option in
                Button(option.label) { store.remind(call, at: option.at) }
            }
            if Inbox.hasReminder(call) {
                Button(L("inbox.remind.clear"), role: .destructive) { store.clearReminder(call) }
            }
            Button(L("common.cancel"), role: .cancel) {}
        } message: { _ in
            Text(L("inbox.remind.group"))
        }
    }
}

extension View {
    func remindSheet(for call: Binding<Call?>) -> some View { modifier(RemindSheet(call: call)) }
}

/// All, Needs you, Handled by the assistant and Spam (only while there is spam) as chips with the number of calls in
/// each; 1 to 4 on a keyboard (the Go menu, with 5 Reminders and 6 Done). Assigned to me, Unassigned, Reminders and
/// Done stay in the title menu (apps/web/src/inbox-model.ts visibleSplits).
struct ViewChips: View {
    @Environment(Store.self) private var store
    @Binding var view: InboxView

    private var shown: [InboxView] {
        [.all, .you, .ai, .spam].filter { $0 != .spam || view == .spam || !store.list(.spam).isEmpty }
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            GlassEffectContainer {
                HStack(spacing: 8) {
                    ForEach(shown) { v in
                        chip(v)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
        // Clipped to the list's width: on the closed iPhone Duo the strip at the side keeps the clock and the tabs.
        .scrollClipDisabled(false)
        .clipped()
    }

    private func chip(_ v: InboxView) -> some View {
        let count = store.list(v).count
        let on = v == view
        return Button {
            view = v
        } label: {
            HStack(spacing: 5) {
                Text(v.title(assistant: store.assistantName)).lineLimit(1)
                if count > 0 {
                    Text(count, format: .number).monospacedDigit().foregroundStyle(on ? Brand.onInk.opacity(0.7) : .secondary)
                }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(on ? Brand.onInk : .primary)
            .padding(.horizontal, 14)
            .frame(height: 34)
            .background(on ? Brand.ink : .clear, in: .capsule)
            .glassEffect(on ? .identity : .regular.interactive(), in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("view-\(v.rawValue)")
    }
}
