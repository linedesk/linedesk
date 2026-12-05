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
}
