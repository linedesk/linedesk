import Foundation

/// What the person does with a call. Each is one action of the registry (packages/actions/src/calls.ts), shown at once
/// with the same column values the action's `patch` writes on the server, and sent through the outbox.
extension Store {
    func markDone(_ call: Call) {
        run("call.markDone", call, ["inbox_state": .string("done"), "unread": .bool(false)])
    }

    func markNotDone(_ call: Call) {
        run("call.markNotDone", call, ["inbox_state": .string("open")])
    }

    func markRead(_ call: Call) {
        guard call.unread else { return }
        run("call.markRead", call, ["unread": .bool(false)])
    }

    func markUnread(_ call: Call) {
        run("call.markUnread", call, ["unread": .bool(true)])
    }

    func remind(_ call: Call, at date: Date) {
        let at = Timestamp.iso(date)
        run("call.remind", call, ["reminder_at": .string(at), "reminder_label": .null], input: ["at": .string(at)])
    }

    func clearReminder(_ call: Call) {
        run("call.clearReminder", call, ["reminder_at": .null, "reminder_label": .null])
    }

    func markSpam(_ call: Call) {
        run("call.markSpam", call, ["outcome": .string("spam"), "unread": .bool(false)])
    }

    func markNotSpam(_ call: Call) {
        run("call.markNotSpam", call, ["outcome": .string("callback"), "inbox_state": .string("open")])
    }

    private func run(_ action: String, _ call: Call, _ patch: [String: JSONValue], input: [String: JSONValue] = [:]) {
        guard canWrite else { return }
        var body = input
        body["callId"] = .string(call.id)
        change(action, body, table: "calls", rowId: call.id, patch: patch)
    }
}

/// One action of the registry with the change it makes on a synced row: what `Store.apply` sends through the outbox.
struct RowChange: Equatable {
    var action: String
    var input: [String: JSONValue]
    var table: String
    var rowId: String
    /// The same column values as the action's `patch` on the server.
    var patch: [String: JSONValue]
}

/// The triage actions of the call page and the list (packages/actions/src/calls.ts and settings.ts), each with its
/// input and patch, as apps/web/src/inbox/changes.ts sends them.
enum Triage {
    /// `call.assign`: to a member (their user id), or to nobody with nil.
    static func assign(_ call: Call, to userId: String?) -> RowChange {
        let user: JSONValue = userId.map { .string($0) } ?? .null
        return RowChange(
            action: "call.assign", input: ["callId": .string(call.id), "userId": user], table: "calls", rowId: call.id,
            patch: ["assignee_id": user])
    }

    /// `call.setActionItems` with one next step ticked or unticked; the others as they are. Nil for a step not there.
    static func toggleStep(_ call: Call, at index: Int) -> RowChange? {
        guard call.actionItems.indices.contains(index) else { return nil }
        var items = call.actionItems
        items[index].done.toggle()
        let list: JSONValue = .array(items.map { item in
            var object: [String: JSONValue] = ["text": .string(item.text), "done": .bool(item.done)]
            // The action takes only `message` as a kind.
            if item.kind == "message" { object["kind"] = .string("message") }
            return .object(object)
        })
        return RowChange(
            action: "call.setActionItems", input: ["callId": .string(call.id), "items": list], table: "calls",
            rowId: call.id, patch: ["action_items": list])
    }

    /// `call.setUrgency`: urgent puts it at the top of Needs you; normal takes the flag off.
    static func urgency(_ call: Call, urgent: Bool) -> RowChange {
        let urgency: JSONValue = .string(urgent ? "urgent" : "normal")
        return RowChange(
            action: "call.setUrgency", input: ["callId": .string(call.id), "urgency": urgency], table: "calls",
            rowId: call.id, patch: ["urgency": urgency])
    }

    /// `contact.block`: the number's calls are not answered and go to Spam.
    static func block(_ contact: Contact, now: Date = Date()) -> RowChange {
        RowChange(
            action: "contact.block", input: ["contactId": .string(contact.id)], table: "contacts", rowId: contact.id,
            patch: ["blocked_at": .string(Timestamp.iso(now))])
    }

    static func unblock(_ contact: Contact) -> RowChange {
        RowChange(
            action: "contact.unblock", input: ["contactId": .string(contact.id)], table: "contacts", rowId: contact.id,
            patch: ["blocked_at": .null])
    }

    /// `call.delete`: restorable for 30 days (`call.restore`).
    static func delete(_ call: Call, now: Date = Date()) -> RowChange {
        RowChange(
            action: "call.delete", input: ["callId": .string(call.id)], table: "calls", rowId: call.id,
            patch: ["deleted_at": .string(Timestamp.iso(now))])
    }

    static func restore(_ call: Call) -> RowChange {
        RowChange(
            action: "call.restore", input: ["callId": .string(call.id)], table: "calls", rowId: call.id,
            patch: ["deleted_at": .null])
    }
}

/// Assigning, next steps, the urgent flag, blocking and deleting (the call page's More menu and the list).
extension Store {
    @discardableResult
    func apply(_ change: RowChange) -> String? {
        self.change(change.action, change.input, table: change.table, rowId: change.rowId, patch: change.patch)
    }

    func assign(_ call: Call, to userId: String?) {
        guard canWrite, call.assigneeId != userId else { return }
        apply(Triage.assign(call, to: userId))
    }

    func toggleStep(_ call: Call, at index: Int) {
        guard canWrite, let change = Triage.toggleStep(call, at: index) else { return }
        apply(change)
    }

    func setUrgent(_ call: Call, _ urgent: Bool) {
        guard canWrite, call.isUrgent != urgent else { return }
        apply(Triage.urgency(call, urgent: urgent))
    }

    /// Whether the caller's number can be blocked or unblocked from this call: a known contact, a finished call, and
    /// the right to edit contacts (contact.block's permission).
    func canBlock(_ call: Call) -> Bool {
        canEditContacts && canWrite && !call.isLive && contact(of: call) != nil
    }

    func isBlocked(_ call: Call) -> Bool { contact(of: call)?.blockedAt != nil }

    /// Blocks the caller's number and files this call in Spam, as the web does (blockChange); or unblocks it.
    func toggleBlock(_ call: Call) {
        guard canBlock(call), let contact = contact(of: call) else { return }
        if contact.blockedAt != nil {
            apply(Triage.unblock(contact))
        } else {
            apply(Triage.block(contact))
            if call.outcome != "spam" { markSpam(call) }
        }
    }

    /// Deletes a call (not while it is live) and offers Undo: taken back before it is sent, else restored.
    func delete(_ call: Call) {
        guard canWrite, !call.isLive, let entry = apply(Triage.delete(call)) else { return }
        undoOffer = UndoOffer(label: L("inbox.change.deleted")) { [weak self] in
            guard let self else { return }
            if !self.outbox.cancel(entry) { self.apply(Triage.restore(call)) }
        }
    }
}

/// Editing a contact: `contact.update` (packages/actions/src/settings.ts), the action the web app's contact page uses.
extension Store {
    var canEditContacts: Bool { me?.permissions.contains("contact:write") ?? false }

    /// Only the fields that changed are sent; an emptied field becomes null, as on the web.
    func updateContact(_ contact: Contact, name: String, company: String, email: String, address: String, note: String) {
        guard canEditContacts else { return }
        let before = ["name": contact.name, "company": contact.company, "email": contact.email,
                      "address": contact.address, "note": contact.note]
        let after = ["name": name, "company": company, "email": email, "address": address, "note": note]
        var patch: [String: JSONValue] = [:]
        for (key, value) in after {
            let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard text != (before[key] ?? nil ?? "") else { continue }
            patch[key] = text.isEmpty ? .null : .string(text)
        }
        guard !patch.isEmpty else { return }
        var input = patch
        input["contactId"] = .string(contact.id)
        // A name a member writes is the team's (contacts.name_source), as the action's patch sets it.
        if let name = patch["name"] { patch["name_source"] = name == .null ? .null : .string("member") }
        change("contact.update", input, table: "contacts", rowId: contact.id, patch: patch)
    }

    /// Keep: saves a key fact of a call into the contact's empty field (contact.update with that one field).
    func keep(_ field: SuggestedField, value: String, for contact: Contact) {
        guard canEditContacts else { return }
        apply(FactSuggestions.keep(field, value: value, contact: contact))
    }
}

/// The member's own notifications in this workspace: `notifications.update` (packages/actions/src/notifications.ts),
/// the action the web app's Preferences use. Not a synced table: the screen shows the change itself.
extension Store {
    func updateNotifications(pushSummary: Bool? = nil, setupEmails: Bool? = nil) {
        var input: [String: JSONValue] = [:]
        if let pushSummary { input["pushSummary"] = .bool(pushSummary) }
        if let setupEmails { input["setupEmails"] = .bool(setupEmails) }
        guard !input.isEmpty else { return }
        change("notifications.update", input, table: nil, rowId: nil, patch: [:])
    }
}
