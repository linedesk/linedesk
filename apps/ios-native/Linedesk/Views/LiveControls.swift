import SwiftUI

/// Listen / Take over on a live call, then Mute and Hang up (or Stop listening), as the web app's live-call controls.
/// `compact` is the live-call bar: icons only. The call page shows labels and the state in words.
struct LiveControls: View {
    @Environment(Store.self) private var store
    let call: Call
    var compact = false

    var body: some View {
        let live = store.live
        let on = live.isOn(call)
        if compact {
            HStack(spacing: 6) { buttons(live, on: on) }
                .labelStyle(.iconOnly)
                .buttonStyle(.bordered)
                .buttonBorderShape(.circle)
                .controlSize(.small)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) { buttons(live, on: on) }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                if let text = state(live, on: on) {
                    Text(text).font(.subheadline).foregroundStyle(.secondary)
                }
                if let problem = live.problem, live.callId == call.id || live.callId == nil {
                    Text(problem).font(.subheadline).foregroundStyle(.red)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private func buttons(_ live: LiveCall, on: Bool) -> some View {
        if !on {
            Button { Task { await live.listen(call, api: store.api) } } label: {
                Label(L("live.listen"), systemImage: "headphones")
            }
            .accessibilityIdentifier("listen")
            Button { Task { await live.takeOver(call, api: store.api) } } label: {
                Label(L("live.takeOver"), systemImage: "phone.arrow.down.left")
            }
            .tint(.primary)
            .accessibilityIdentifier("takeOver")
        } else {
            switch live.phase {
            case .talking:
                Button { live.toggleMute() } label: {
                    Label(live.muted ? L("live.unmute") : L("live.mute"), systemImage: live.muted ? "mic.slash.fill" : "mic.fill")
                }
                Button(role: .destructive) { Task { await live.leave() } } label: {
                    Label(L("live.hangUp"), systemImage: "phone.down.fill")
                }
                .tint(.red)
            case .listening:
                Button { Task { await live.takeOver(call, api: store.api) } } label: {
                    Label(L("live.takeOver"), systemImage: "phone.arrow.down.left")
                }
                .tint(.primary)
                Button { Task { await live.leave() } } label: {
                    Label(L("live.stopListening"), systemImage: "xmark")
                }
            default:
                ProgressView().controlSize(.small)
                Button { Task { await live.leave() } } label: {
                    Label(L("common.cancel"), systemImage: "xmark")
                }
            }
        }
    }

    private func state(_ live: LiveCall, on: Bool) -> String? {
        guard on else { return nil }
        switch live.phase {
        case .joining: return L("live.joining")
        case .listening: return L("live.listening")
        case .handingOff: return L("live.handingOff", store.assistantName(of: call))
        case .talking: return L("live.talking") + " " + L("live.notRecorded")
        case .idle: return nil
        }
    }
}
