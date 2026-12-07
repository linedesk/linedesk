import SwiftUI

/// A Mail-like list of calls. The view (Needs you, Handled by Maya, Spam, Assigned to me, Unassigned, Reminders, Done)
/// is the title menu; a swipe marks a call done, reminds later, deletes or assigns it; pull to refresh. On a wide
/// screen (iPad, a large or foldable display) the list stays on the left and the open call shows on the right.
struct InboxScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Binding var path: [String]
    @Binding var view: InboxView
    @State private var reminding: Call?
    @State private var assigning: Call?

    var body: some View {
        if sizeClass == .regular {
            NavigationSplitView {
                // Likewise the split view's list clears its selection while it goes away (the Duo folds).
                list(selection: Binding(get: { path.last }, set: { id in
                    if sizeClass == .regular { path = id.map { [$0] } ?? [] }
                }))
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
                list(selection: nil)
                    .navigationDestination(for: String.self) { id in
                        CallPage(callId: id, view: view, path: $path)
                    }
            }
        }
    }

    private func list(selection: Binding<String?>?) -> some View {
        let calls = store.list(view)
        return List(selection: selection) {
                // The views side by side above the calls, with their counts, as on the web (InboxHead's tabs). A row
                // of the list, so it scrolls away with it (a bar over the list stayed empty after the Duo unfolded).
                ViewChips(view: $view)
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
                ForEach(calls) { call in
                    NavigationLink(value: call.id) {
                        CallRow(call: call, repeats: Inbox.repeats(of: call, in: store.calls))
                    }
                    .accessibilityIdentifier("call-\(call.id)")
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
            .overlay {
                if !store.loaded {
                    ProgressView()
                } else if calls.isEmpty {
                    EmptyNote(title: view.empty(assistant: store.assistantName), symbol: view.symbol)
                }
            }
            .refreshable { await store.refresh() }
            .navigationTitle(view.title(assistant: store.assistantName))
            .navigationSubtitle(subtitle)
            .toolbarTitleMenu {
                Picker(L("inbox.views"), selection: $view) {
                    ForEach(InboxView.allCases.filter { !$0.byAssignee || store.canAssign }) { v in
                        Label(v.title(assistant: store.assistantName), systemImage: v.symbol).tag(v)
                    }
                }
            }
            .remindSheet(for: $reminding)
            .assignSheet(for: $assigning)
            // Assigned to me and Unassigned go away with the team's second member.
            .onChange(of: store.canAssign) { _, can in
                if !can, view.byAssignee { view = .all }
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
/// each; 1 to 4 on a keyboard. Assigned to me, Unassigned, Reminders and Done stay in the title menu
/// (apps/web/src/inbox-model.ts visibleSplits).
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
                    ForEach(Array(shown.enumerated()), id: \.element) { i, v in
                        chip(v, key: Character(String(i + 1)))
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

    private func chip(_ v: InboxView, key: Character) -> some View {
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
        .keyboardShortcut(KeyEquivalent(key), modifiers: [])
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("view-\(v.rawValue)")
    }
}
