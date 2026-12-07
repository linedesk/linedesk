import SwiftUI

/// Who has the call: you first, then the team by name, and No one while someone has it, the current one ticked
/// (apps/web/src/inbox/assign.ts). Used inside a menu: the call page's More menu, the header, the list's context menu.
struct AssignPicker: View {
    @Environment(Store.self) private var store
    let call: Call

    var body: some View {
        Picker(L("inbox.action.assign"), selection: Binding<String?>(
            get: { call.assigneeId },
            set: { store.assign(call, to: $0) }
        )) {
            ForEach(store.assignableMembers) { member in
                Text(memberName(member, store: store)).tag(Optional(member.userId))
            }
            if call.assigneeId != nil {
                Text(L("inbox.assign.noOne")).tag(String?.none)
            }
        }
    }
}

/// "Mike Brennan (you)" for the signed-in member, else the name.
@MainActor
func memberName(_ member: Member, store: Store) -> String {
    member.userId == store.myId ? L("inbox.assign.you", member.label) : member.label
}

/// "Assign to" as a sheet of names, for a swipe (a swipe action cannot hold a menu).
struct AssignSheet: ViewModifier {
    @Environment(Store.self) private var store
    @Binding var call: Call?

    func body(content: Content) -> some View {
        content.confirmationDialog(
            L("inbox.assign.title"),
            isPresented: Binding(get: { call != nil }, set: { if !$0 { call = nil } }),
            titleVisibility: .visible,
            presenting: call
        ) { call in
            ForEach(store.assignableMembers) { member in
                Button(memberName(member, store: store)) { store.assign(call, to: member.userId) }
            }
            if call.assigneeId != nil {
                Button(L("inbox.assign.noOne")) { store.assign(call, to: nil) }
            }
            Button(L("common.cancel"), role: .cancel) {}
        }
    }
}

extension View {
    func assignSheet(for call: Binding<Call?>) -> some View { modifier(AssignSheet(call: call)) }
}

/// The call's next steps as a checklist; a tap ticks one off or on (call.setActionItems), as on the web's summary.
struct NextSteps: View {
    @Environment(Store.self) private var store
    let call: Call

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L("call.nextSteps"))
                .font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
            ForEach(Array(call.actionItems.enumerated()), id: \.offset) { index, item in
                Button {
                    store.toggleStep(call, at: index)
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(item.done ? Brand.ink : Color.secondary)
                            .imageScale(.large)
                        Text(item.text)
                            .font(.headline)
                            .strikethrough(item.done)
                            .foregroundStyle(item.done ? Color.secondary : Color.primary)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(!store.canWrite)
                .accessibilityIdentifier("step-\(index)")
                .accessibilityAddTraits(item.done ? .isSelected : [])
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
    }
}

/// "Deleted." with Undo at the bottom for a few seconds, over whatever is on screen.
struct UndoToast: View {
    @Environment(Store.self) private var store

    var body: some View {
        if let offer = store.undoOffer {
            HStack(spacing: 14) {
                Text(offer.label)
                    .font(.subheadline)
                    .lineLimit(2)
                Button(L("common.undo")) {
                    store.undoOffer = nil
                    offer.undo()
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Brand.ink)
                .accessibilityIdentifier("undo")
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .glassEffect(.regular, in: .capsule)
            .padding(.horizontal, 16)
            .padding(.bottom, 64)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .task(id: offer.id) {
                try? await Task.sleep(for: .seconds(6))
                if store.undoOffer?.id == offer.id { store.undoOffer = nil }
            }
        }
    }
}
