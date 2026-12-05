import SwiftUI

/// One call, opened like a message: header, summary, next step, details, recording, transcript. Done and Remind sit
/// bottom-left, Call back bottom-right; up and down step through the list it was opened from ("1 of 4").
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
            if order.isEmpty, let view { order = Inbox.list(store.calls, view).map(\.id) }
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

    @ViewBuilder private func content(_ call: Call) -> some View {
        let contact = store.contact(of: call)
        let segments = store.segments[call.id] ?? []
        let status = Inbox.status(call, segments: segments)
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                header(call, contact: contact, status: status)
                Divider()
                if let summary = call.summary, !summary.isEmpty {
                    Text(summary).font(.body)
                } else if call.isLive {
                    Text(L("call.liveNote", store.assistantName(of: call))).foregroundStyle(.secondary)
                }
                if call.isLive, store.canWrite {
                    LiveControls(call: call)
                }
                if let next = call.nextStep {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(L("inbox.column.nextStep"))
                            .font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
                        Text(next).font(.headline)
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
                }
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
            }
            .padding(.top, 4)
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
        let booking = store.bookings.first { $0.callId == call.id && $0.status != "cancelled" }
        let earlier = store.calls.filter { $0.fromNumber == call.fromNumber && $0.deletedAt == nil }.count
        if !call.fields.isEmpty || booking != nil || contact?.address != nil || earlier > 1 {
            VStack(spacing: 8) {
                if let booking {
                    LabeledContent(L("call.booked"), value: booking.startAt.formatted(date: .abbreviated, time: .shortened))
                    Divider()
                }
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
