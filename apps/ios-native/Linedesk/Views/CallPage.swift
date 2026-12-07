import SwiftUI

/// One call, opened like a message: header, what is missing, summary, next steps, the caller, bookings, texts sent,
/// details, recording, transcript; on a wide screen the caller's contact in a column at the right. Done and Remind sit
/// bottom-left, Call back bottom-right; up and down step through the list it was opened from ("1 of 4"). More (top
/// right, where Mail keeps its own) holds Assign, Mark urgent, Block number and Delete.
struct CallPage: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    let callId: String
    /// The list it steps through; nil: no stepping (opened from a contact or search).
    var view: InboxView?
    @Binding var path: [String]
    @State private var reminding: Call?
    /// The list as it was when the call opened: a call marked done stays steppable until the page closes.
    @State private var order: [String] = []

    var body: some View {
        Group {
            if let call = store.call(callId) {
                content(call)
            } else {
                EmptyNote(title: L("call.notFound"), symbol: "phone.badge.waveform")
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        // On a phone the call takes the whole screen; on a wide screen the tab bar stays.
        .toolbar(sizeClass == .regular ? .automatic : .hidden, for: .tabBar)
        .onAppear {
            if order.isEmpty, let view { order = store.list(view).map(\.id) }
            if let call = store.call(callId) { store.markRead(call) }
        }
        .onChange(of: callId) { _, id in
            if let call = store.call(id) { store.markRead(call) }
        }
    }

    private var position: Int? { order.firstIndex(of: callId) }

    private func step(_ by: Int) {
        guard let i = position, order.indices.contains(i + by), !path.isEmpty else { return }
        path[path.count - 1] = order[i + by]
    }

    /// Deletes the call and moves on to the next one of the list (else the one before, else back to the list).
    private func delete(_ call: Call) {
        let i = position
        store.delete(call)
        guard !path.isEmpty else { return }
        if let i, order.indices.contains(i + 1) {
            path[path.count - 1] = order[i + 1]
        } else if let i, i > 0 {
            path[path.count - 1] = order[i - 1]
        } else {
            path.removeLast()
        }
        order.removeAll { $0 == call.id }
    }

    @ViewBuilder private func content(_ call: Call) -> some View {
        let contact = store.contact(of: call)
        let segments = store.segments[call.id] ?? []
        let status = Inbox.status(call, segments: segments)
        let wide = sizeClass == .regular
        HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    header(call, contact: contact, status: status)
                    Divider()
                    MissingInfoNote(call: call)
                    if let summary = call.summary, !summary.isEmpty {
                        Text(summary).font(.body)
                    } else if call.isLive {
                        Text(L("call.liveNote", store.assistantName(of: call))).foregroundStyle(.secondary)
                    }
                    if call.isLive, store.canWrite {
                        LiveControls(call: call)
                    }
                    if !call.actionItems.isEmpty {
                        NextSteps(call: call)
                    }
                    // On a phone the caller sits under the summary; on a wide screen in the column at the right.
                    if !wide {
                        ContactSummary(call: call)
                    }
                    BookingCards(callId: call.id)
                    SentTextCards(callId: call.id)
                    details(call, contact: contact)
                    if call.hasRecording {
                        RecordingPlayer(call: call).padding(.vertical, 4)
                    }
                    if !segments.isEmpty {
                        Text(L("call.transcript")).font(.headline)
                        Transcript(segments: segments, assistant: store.assistantName(of: call))
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 24)
                // A readable line length on a wide screen.
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
            .accessibilityIdentifier("callPage")
            if wide {
                Divider().ignoresSafeArea(edges: .bottom)
                ScrollView {
                    ContactColumn(call: call, open: path.isEmpty ? nil : { id in path[path.count - 1] = id })
                }
                .frame(width: 320)
            }
        }
        .navigationTitle(position.map { L("call.position", $0 + 1, order.count) } ?? "")
        .toolbar {
            if view != nil, order.count > 1 {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button(L("call.previous"), systemImage: "chevron.up") { step(-1) }
                        .disabled((position ?? 0) == 0)
                    Button(L("call.next"), systemImage: "chevron.down") { step(1) }
                        .disabled((position ?? order.count) >= order.count - 1)
                }
            }
            if store.canWrite {
                ToolbarItem(placement: .topBarTrailing) {
                    moreMenu(call)
                }
            }
            if store.canWrite {
                ToolbarItem(placement: .bottomBar) {
                    if call.isDone {
                        Button(L("inbox.action.notDone"), systemImage: "tray.and.arrow.up") { store.markNotDone(call) }
                    } else {
                        Button(L("inbox.action.done"), systemImage: "checkmark") { store.markDone(call) }
                            .accessibilityIdentifier("done")
                    }
                }
                ToolbarItem(placement: .bottomBar) {
                    Button(L("inbox.action.remind"), systemImage: "clock") { reminding = call }
                }
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            if let number = Inbox.callBackNumber(call, contact: contact), let url = Dialer.url(number) {
                ToolbarPrimary(title: L("inbox.row.callBack"), symbol: "phone.fill") { openURL(url) }
            }
        }
        .remindSheet(for: $reminding)
    }

    /// Assign, Mark urgent, Block number, Delete: what Mail keeps behind its own "More".
    private func moreMenu(_ call: Call) -> some View {
        Menu {
            if store.canAssign {
                Menu {
                    AssignPicker(call: call)
                } label: {
                    Label(L("inbox.action.assign"), systemImage: "person.crop.circle")
                }
            }
            if call.isUrgent {
                Button(L("inbox.action.notUrgent"), systemImage: "flag.slash") { store.setUrgent(call, false) }
            } else {
                Button(L("inbox.action.markUrgent"), systemImage: "flag") { store.setUrgent(call, true) }
            }
            if store.canBlock(call) {
                if store.isBlocked(call) {
                    Button(L("inbox.action.unblockNumber"), systemImage: "hand.raised.slash") { store.toggleBlock(call) }
                } else {
                    Button(L("inbox.action.blockNumber"), systemImage: "hand.raised") { store.toggleBlock(call) }
                }
            }
            if !call.isLive {
                Divider()
                Button(L("inbox.action.delete"), systemImage: "trash", role: .destructive) { delete(call) }
            }
        } label: {
            Label(L("call.more"), systemImage: "ellipsis")
        }
        .accessibilityIdentifier("more")
    }

    @ViewBuilder private func header(_ call: Call, contact: Contact?, status: CallStatus) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(meta(call))
                .font(.subheadline)
                .foregroundStyle(.secondary)
            HStack(spacing: 6) { CallTags(call: call, status: status) }
            Text(Inbox.title(call)).font(.title.bold())
            HStack(spacing: 10) {
                Avatar(name: contact?.name, size: 32)
                VStack(alignment: .leading, spacing: 0) {
                    Text(Inbox.callerName(call, contact: contact)).font(.subheadline.weight(.semibold))
                    if contact?.name?.isEmpty == false {
                        Text(Format.phone(call.fromNumber)).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 8)
                if store.canAssign, let assignee = store.member(call.assigneeId) {
                    assigneeBadge(call, assignee)
                }
            }
            .padding(.top, 4)
        }
    }

    /// Who has the call, next to the caller; a tap reassigns it.
    @ViewBuilder private func assigneeBadge(_ call: Call, _ assignee: Member) -> some View {
        let label = HStack(spacing: 6) {
            Avatar(name: assignee.label, size: 24)
            Text(assignee.label).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L("call.assignedTo", assignee.label))
        if store.canWrite {
            Menu {
                AssignPicker(call: call)
            } label: {
                label
            }
            .accessibilityIdentifier("assignee")
        } else {
            label
        }
    }

    /// "Today, 9:38 AM · 2:14 · Maya answered".
    private func meta(_ call: Call) -> String {
        var parts = [Format.callTime(call.startedAt)]
        if let seconds = call.durationSec, !call.isLive { parts.append(Format.duration(seconds)) }
        if call.direction == "out" {
            parts.append(L("call.outbound"))
        } else if call.answeredBy == "ai" {
            parts.append(L("call.answeredBy", store.assistantName(of: call)))
        }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder private func details(_ call: Call, contact: Contact?) -> some View {
        let earlier = store.calls.filter { $0.fromNumber == call.fromNumber && $0.deletedAt == nil }.count
        if !call.fields.isEmpty || contact?.address != nil || earlier > 1 {
            VStack(spacing: 8) {
                if let address = contact?.address, !address.isEmpty {
                    LabeledContent(L("contacts.address"), value: address)
                    Divider()
                }
                ForEach(call.fields, id: \.self) { field in
                    LabeledContent(field.label, value: field.value)
                    Divider()
                }
                if earlier > 1 {
                    LabeledContent(L("call.calls"), value: earlier.formatted())
                }
            }
            .font(.subheadline)
        }
    }
}

/// The transcript as messages: the assistant on the right in ink, the caller on the left in grey; events centred.
struct Transcript: View {
    let segments: [Segment]
    let assistant: String

    var body: some View {
        VStack(spacing: 10) {
            ForEach(segments) { line in
                switch line.speaker {
                case "agent", "human":
                    HStack {
                        Spacer(minLength: 48)
                        Text(line.text)
                            .font(.subheadline)
                            .foregroundStyle(Brand.onInk)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(Brand.ink, in: .rect(cornerRadius: 18))
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel(L("call.said", line.speaker == "agent" ? assistant : L("call.you"), line.text))
                case "caller":
                    HStack {
                        Text(line.text)
                            .font(.subheadline)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(Color(.systemGray5), in: .rect(cornerRadius: 18))
                        Spacer(minLength: 48)
                    }
                default:
                    Text(line.text)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
            }
        }
    }
}
