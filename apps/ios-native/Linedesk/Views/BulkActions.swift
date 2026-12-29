import SwiftUI

/// Several calls at once (the inbox's Select, apps/web/src/inbox/BulkBar.tsx): each call still goes through its own
/// action of the registry.
extension Store {
    /// Deletes the calls (live ones stay) with one Undo for all of them.
    func delete(_ calls: [Call]) {
        let gone = calls.filter { !$0.isLive }
        guard canWrite, !gone.isEmpty else { return }
        if gone.count == 1 { return delete(gone[0]) }
        let entries: [(Call, String)] = gone.compactMap { call in apply(Triage.delete(call)).map { (call, $0) } }
        guard !entries.isEmpty else { return }
        undoOffer = UndoOffer(label: L("inbox.change.deletedMany", entries.count)) { [weak self] in
            guard let self else { return }
            for (call, entry) in entries where !self.outbox.cancel(entry) {
                self.apply(Triage.restore(call))
            }
        }
    }
}

/// "Remind me" for the picked calls: the preset times.
struct BulkRemindSheet: ViewModifier {
    @Environment(Store.self) private var store
    @Binding var calls: [Call]?
    var finish: () -> Void

    func body(content: Content) -> some View {
        content.confirmationDialog(
            L("inbox.remind.title"),
            isPresented: Binding(get: { calls != nil }, set: { if !$0 { calls = nil } }),
            titleVisibility: .visible,
            presenting: calls
        ) { calls in
            ForEach(Reminders.options()) { option in
                Button(option.label) {
                    calls.forEach { store.remind($0, at: option.at) }
                    finish()
                }
            }
            Button(L("common.cancel"), role: .cancel) {}
        } message: { _ in
            Text(L("inbox.bulk.remindGroup"))
        }
    }
}

/// "Assign to" for the picked calls.
struct BulkAssignSheet: ViewModifier {
    @Environment(Store.self) private var store
    @Binding var calls: [Call]?
    var finish: () -> Void

    func body(content: Content) -> some View {
        content.confirmationDialog(
            L("inbox.assign.title"),
            isPresented: Binding(get: { calls != nil }, set: { if !$0 { calls = nil } }),
            titleVisibility: .visible,
            presenting: calls
        ) { calls in
            ForEach(store.assignableMembers) { member in
                Button(memberName(member, store: store)) {
                    calls.forEach { store.assign($0, to: member.userId) }
                    finish()
                }
            }
            if calls.contains(where: { $0.assigneeId != nil }) {
                Button(L("inbox.assign.noOne")) {
                    calls.forEach { store.assign($0, to: nil) }
                    finish()
                }
            }
            Button(L("common.cancel"), role: .cancel) {}
        }
    }
}

extension View {
    func bulkRemindSheet(for calls: Binding<[Call]?>, finish: @escaping () -> Void) -> some View {
        modifier(BulkRemindSheet(calls: calls, finish: finish))
    }

    func bulkAssignSheet(for calls: Binding<[Call]?>, finish: @escaping () -> Void) -> some View {
        modifier(BulkAssignSheet(calls: calls, finish: finish))
    }
}
