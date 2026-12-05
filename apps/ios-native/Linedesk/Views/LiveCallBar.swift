import SwiftUI

/// "Maya is on a call": the newest call in progress, in the tab bar's accessory above the glass tab bar, with a green
/// dot and its running time. A tap opens the call (its transcript follows as it is spoken). Hidden without a live call
/// and while a call is open.
struct LiveCallPlace: ViewModifier {
    @Environment(Store.self) private var store
    let enabled: Bool
    let open: (Call) -> Void

    @ViewBuilder
    func body(content: Content) -> some View {
        let live = Inbox.live(store.calls).first
        if #available(iOS 26.1, *) {
            content.tabViewBottomAccessory(isEnabled: enabled && live != nil) {
                if let live { LiveCallBar(call: live, open: open) }
            }
        } else {
            if enabled, let live {
                content.tabViewBottomAccessory { LiveCallBar(call: live, open: open) }
            } else {
                content
            }
        }
    }
}

struct LiveCallBar: View {
    @Environment(Store.self) private var store
    let call: Call
    let open: (Call) -> Void

    var body: some View {
        Button {
            open(call)
        } label: {
            HStack(spacing: 10) {
                UnreadDot(size: 8)
                VStack(alignment: .leading, spacing: 0) {
                    Text(L("live.onACall", store.assistantName(of: call)))
                        .font(.subheadline.weight(.semibold))
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(L(
                            "live.callerAndTime", Inbox.callerName(call, contact: store.contact(of: call)),
                            Format.duration(Int(context.date.timeIntervalSince(call.startedAt)))))
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
            }
            .padding(.trailing, store.canWrite ? 80 : 0)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("liveCallBar")
        .overlay(alignment: .trailing) {
            if store.canWrite { LiveControls(call: call, compact: true) }
        }
        .padding(.horizontal, 16)
    }
}
