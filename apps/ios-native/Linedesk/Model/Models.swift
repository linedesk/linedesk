import Foundation

// The synced rows the app shows, with the columns of packages/db/src/schema.ts (snake_case there, camelCase here).
// Each is read from a read-sync row; a row without its required columns is skipped.

struct ActionItem: Hashable {
    var text: String
    var done: Bool
    /// `message`: a message the assistant took for the business; nil for any other next step.
    var kind: String?
}

struct CallField: Hashable {
    var label: String
    var value: String
}

struct Call: Identifiable, Hashable {
    var id: String
    var contactId: String?
    var fromNumber: String
    var toNumber: String
    /// `in` or `out`.
    var direction: String
    /// `phone`, `test`, `sample` or `simulated`.
    var source: String
    var startedAt: Date
    var endedAt: Date?
    var durationSec: Int?
    /// `live` or `completed`.
    var status: String
    /// booked, rescheduled, cancelled, callback, message, answered, transferred, hangup, spam; nil while live.
    var outcome: String?
    /// `urgent`, `normal` or `low`.
    var urgency: String
    var title: String?
    var summary: String?
    var actionItems: [ActionItem]
    var fields: [CallField]
    /// What a message or call back lacks for the team to act on it (`reason`, `callback_number`); empty when nothing is
    /// missing or the call is no message (the agent's after-call check).
    var missingInfo: [String]
    /// `ai` or `human`.
    var answeredBy: String
    var recordingKey: String?
    /// `open` or `done`.
    var inboxState: String
    var reminderAt: Date?
    var reminderLabel: String?
    var unread: Bool
    var spamLikely: Bool
    var assistantId: String?
    /// The member the call is assigned to (their user id), nil while nobody has it.
    var assigneeId: String?
    var deletedAt: Date?

    var isLive: Bool { status == "live" }
    var isUrgent: Bool { urgency == "urgent" }
    var isDone: Bool { inboxState == "done" }
    var hasRecording: Bool { recordingKey != nil && !isLive }
    /// The first open action item: what to do next.
    var nextStep: String? { actionItems.first { !$0.done }?.text }
}

extension Call {
    init?(row: Row) {
        guard let id = row.string("id"), let from = row.string("from_number"), let started = row.date("started_at") else {
            return nil
        }
        self.id = id
        contactId = row.string("contact_id")
        fromNumber = from
        toNumber = row.string("to_number") ?? ""
        direction = row.string("direction") ?? "in"
        source = row.string("source") ?? "phone"
        startedAt = started
        endedAt = row.date("ended_at")
        durationSec = row.int("duration_sec")
        status = row.string("status") ?? "completed"
        outcome = row.string("outcome")
        urgency = row.string("urgency") ?? "normal"
        title = row.string("title")
        summary = row.string("summary")
        actionItems = (row.json("action_items")?.arrayValue ?? []).compactMap { item in
            guard let text = item["text"]?.stringValue else { return nil }
            return ActionItem(text: text, done: item["done"]?.boolValue ?? false, kind: item["kind"]?.stringValue)
        }
        fields = (row.json("fields")?.arrayValue ?? []).compactMap { field in
            guard let label = field["label"]?.stringValue, let value = field["value"]?.stringValue else { return nil }
            return CallField(label: label, value: value)
        }
        missingInfo = (row.json("missing_info")?.arrayValue ?? []).compactMap(\.stringValue)
        answeredBy = row.string("answered_by") ?? "ai"
        recordingKey = row.string("recording_key")
        inboxState = row.string("inbox_state") ?? "open"
        reminderAt = row.date("reminder_at")
        reminderLabel = row.string("reminder_label")
        unread = row.bool("unread") ?? false
        spamLikely = row.bool("spam_likely") ?? false
        assistantId = row.string("assistant_id")
        assigneeId = row.string("assignee_id")
        deletedAt = row.date("deleted_at")
    }
}

struct Contact: Identifiable, Hashable {
    var id: String
    var name: String?
    var company: String?
    var phone: String
    var email: String?
    var address: String?
    var note: String?
    var blockedAt: Date?
    var deletedAt: Date?
    var mergedInto: String?

    /// The name, else the number.
    var displayName: String { (name?.isEmpty == false ? name : nil) ?? Format.phone(phone) }
}

extension Contact {
    init?(row: Row) {
        guard let id = row.string("id"), let phone = row.string("phone") else { return nil }
        self.id = id
        name = row.string("name")
        company = row.string("company")
        self.phone = phone
        email = row.string("email")
        address = row.string("address")
        note = row.string("note")
        blockedAt = row.date("blocked_at")
        deletedAt = row.date("deleted_at")
        mergedInto = row.string("merged_into")
    }
}

/// A member of the workspace (workspace_members): who calls can be assigned to. No emails reach the app.
struct Member: Identifiable, Hashable {
    var id: String
    var userId: String
    var name: String
    /// `owner`, `admin` or `member`.
    var role: String
    /// Disabled by an instance admin: still named on calls they had, never offered to assign.
    var disabled: Bool

    /// The name, else "A teammate" (apps/web/src/team/members.ts memberLabel).
    var label: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? L("team.aTeammate") : trimmed
    }
}

extension Member {
    init?(row: Row) {
        guard let id = row.string("id"), let userId = row.string("user_id") else { return nil }
        self.init(
            id: id, userId: userId, name: row.string("name") ?? "", role: row.string("role") ?? "member",
            disabled: row.bool("disabled") ?? false)
    }
}

/// One line of a transcript.
struct Segment: Identifiable, Hashable {
    var id: String
    var callId: String
    /// `agent` (the assistant), `caller`, `human` (a member who took over) or `system`.
    var speaker: String
    var text: String
    var atMs: Int
}

extension Segment {
    init?(row: Row) {
        guard let id = row.string("id"), let callId = row.string("call_id"), let speaker = row.string("speaker"),
              let text = row.string("text")
        else { return nil }
        self.init(id: id, callId: callId, speaker: speaker, text: text, atMs: row.int("at_ms") ?? 0)
    }
}

struct Booking: Identifiable, Hashable {
    var id: String
    var callId: String?
    var contactId: String?
    var startAt: Date
    var endAt: Date
    /// `confirmed`, `rescheduled` or `cancelled`.
    var status: String
    /// The event's title ("Repair visit · Sam Patel") and the calendar's name, as they were when booked.
    var title: String?
    var calendarName: String?
}

extension Booking {
    init?(row: Row) {
        guard let id = row.string("id"), let start = row.date("start_at") else { return nil }
        self.init(
            id: id, callId: row.string("call_id"), contactId: row.string("contact_id"), startAt: start,
            endAt: row.date("end_at") ?? start, status: row.string("status") ?? "confirmed", title: row.string("title"),
            calendarName: row.string("calendar_name"))
    }
}

/// A text the assistant sent (or tried to send) the caller on a call (text_messages). Written by the server only.
struct TextMessage: Identifiable, Hashable {
    var id: String
    var callId: String
    var toNumber: String
    /// The text's name on the assistant ("Online booking") and the exact words that went out (or would have).
    var templateName: String
    var body: String
    /// `pending`, `sent`, `failed`, `opted_out` or `limited`.
    var status: String
    var createdAt: Date
}

extension TextMessage {
    init?(row: Row) {
        guard let id = row.string("id"), let callId = row.string("call_id"), let body = row.string("body") else {
            return nil
        }
        self.init(
            id: id, callId: callId, toNumber: row.string("to_number") ?? "", templateName: row.string("template_name") ?? "",
            body: body, status: row.string("status") ?? "pending", createdAt: row.date("created_at") ?? .distantPast)
    }
}

/// A workspace the member belongs to (`GET /v1/me/workspaces`, and in `/v1/me`).
struct Workspace: Codable, Identifiable, Hashable {
    var id: String
    var name: String
    var disabled: Bool?
}

/// What the app needs from `GET /v1/me`.
struct Me: Codable, Equatable {
    struct Current: Codable, Equatable {
        var id: String
        var name: String
    }
    var actorId: String
    var permissions: [String]
    var workspace: Current?
    var workspaces: [Workspace]
}

/// The member's own notifications in this workspace, as `notifications.get` reads them (packages/actions/src/
/// notifications.ts): the fields the app shows and changes with `notifications.update`.
struct NotificationSettings: Decodable, Equatable {
    struct Push: Decodable, Equatable {
        /// Push notifications say what the call was about (one line), not only who called.
        var summary: Bool
    }
    var push: Push
    /// Setup emails while the workspace gets set up; nil when the member is no owner or the server sends none.
    var setupEmails: Bool?
}
