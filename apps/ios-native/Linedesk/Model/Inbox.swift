import Foundation

/// The inbox's views, derived from each call, never stored (docs/architecture.md §9; apps/web/src/inbox-model.ts).
enum InboxView: String, CaseIterable, Identifiable, Hashable {
    /// Every open call: Needs you and Handled together (the default).
    case all
    /// Needs you: urgent, live, or the assistant left something for a person (callback, message, hang-up).
    case you
    /// Handled by the assistant.
    case ai
    case spam
    /// Assigned to the signed-in member and still open (not done, not spam). Shown while the team has a second member.
    case mine
    /// Needs you and nobody has taken it.
    case unassigned
    case reminders
    case done

    var id: String { rawValue }

    /// The views that list calls by who has them; offered only once there is someone to assign to.
    var byAssignee: Bool { self == .mine || self == .unassigned }

    var symbol: String {
        switch self {
        case .all: return "tray.2"
        case .you: return "tray.full"
        case .ai: return "checkmark.circle"
        case .spam: return "xmark.bin"
        case .mine: return "person.crop.circle"
        case .unassigned: return "person.crop.circle.badge.questionmark"
        case .reminders: return "clock"
        case .done: return "checkmark.seal"
        }
    }

    /// The title of the list.
    func title(assistant: String) -> String {
        switch self {
        case .all: return L("inbox.view.all")
        case .you: return L("inbox.view.you")
        case .ai: return L("inbox.view.ai", assistant)
        case .spam: return L("inbox.view.spam")
        case .mine: return L("inbox.view.mine")
        case .unassigned: return L("inbox.view.unassigned")
        case .reminders: return L("inbox.view.reminders")
        case .done: return L("inbox.view.done")
        }
    }

    func empty(assistant: String) -> String {
        switch self {
        case .all: return L("inbox.empty.all")
        case .you: return L("inbox.empty.you")
        case .ai: return L("inbox.empty.ai", assistant)
        case .spam: return L("inbox.empty.spam")
        case .mine: return L("inbox.empty.mine")
        case .unassigned: return L("inbox.empty.unassigned")
        case .reminders: return L("inbox.empty.reminders")
        case .done: return L("inbox.empty.done")
        }
    }
}

/// How a call went: the row's tag and the call page's header.
enum CallStatus: Equatable {
    case live, missed, hungUp, spam, outbound, answered
}

enum Inbox {
    private static let needsPerson: Set<String> = ["callback", "message", "hangup"]

    static func view(of call: Call, now: Date = Date()) -> InboxView {
        if call.inboxState == "done" { return .done }
        if hasReminder(call, now: now) { return .reminders }
        if call.outcome == "spam" { return .spam }
        // A test call from the app never needs a person (us-44, apps/web/src/inbox-model.ts tabOf).
        if call.source == "test" { return .ai }
        if call.isLive || call.isUrgent || needsPerson.contains(call.outcome ?? "") { return .you }
        return .ai
    }

    static func hasReminder(_ call: Call, now: Date = Date()) -> Bool {
        guard let at = call.reminderAt else { return false }
        return at > now
    }

    /// All lists the calls of Needs you and Handled; every other view only its own.
    static func contains(_ view: InboxView, _ own: InboxView) -> Bool {
        view == .all ? (own == .you || own == .ai) : own == view
    }

    /// Whether a view lists a call. Assigned to me cuts across the views: every call of `me` that is still open
    /// (not done, not spam); Unassigned: Needs you calls nobody has (apps/web/src/inbox-model.ts listFor).
    static func shows(_ view: InboxView, _ call: Call, me: String?, now: Date = Date()) -> Bool {
        let own = self.view(of: call, now: now)
        switch view {
        case .mine:
            guard let me, call.assigneeId == me else { return false }
            return own != .done && own != .spam
        case .unassigned:
            return call.assigneeId == nil && own == .you
        default:
            return contains(view, own)
        }
    }

    /// The calls of a view: a live call on top, then newest first; Reminders by when they come back. `me`: the
    /// signed-in member's user id, for Assigned to me.
    static func list(_ calls: [Call], _ view: InboxView, me: String? = nil, now: Date = Date()) -> [Call] {
        let shown = calls.filter { $0.deletedAt == nil && Self.shows(view, $0, me: me, now: now) }
        if view == .reminders { return shown.sorted { ($0.reminderAt ?? now) < ($1.reminderAt ?? now) } }
        return shown.sorted { a, b in
            if a.isLive != b.isLive { return a.isLive }
            return a.startedAt > b.startedAt
        }
    }

    /// The inbox tab's badge: unread calls in Needs you.
    static func unreadNeedsYou(_ calls: [Call], now: Date = Date()) -> Int {
        list(calls, .you, now: now).filter(\.unread).count
    }

    /// Calls in progress now (the live-call bar), newest first. Test calls from the app too: they are live calls.
    static func live(_ calls: [Call]) -> [Call] {
        calls.filter { $0.isLive && $0.deletedAt == nil && $0.source != "sample" }.sorted { $0.startedAt > $1.startedAt }
    }

    /// Calls the assistant answered today (the inbox's subtitle).
    static func answeredToday(_ calls: [Call], now: Date = Date(), calendar: Calendar = .current) -> Int {
        calls.filter {
            $0.deletedAt == nil && $0.direction == "in" && $0.answeredBy == "ai" && $0.outcome != "hangup"
                && $0.source == "phone" && calendar.isDate($0.startedAt, inSameDayAs: now)
        }.count
    }

    /// `missed`: nobody picked up; `hungUp`: answered, and the caller left without a word. Needs the transcript; without
    /// it a hang-up counts as missed.
    static func status(_ call: Call, segments: [Segment] = []) -> CallStatus {
        if call.isLive { return .live }
        if call.direction == "out" { return .outbound }
        if call.outcome == "spam" { return .spam }
        if call.outcome != "hangup" { return .answered }
        return segments.contains { $0.speaker == "agent" || $0.speaker == "human" } ? .hungUp : .missed
    }

    /// The number Call back dials: the caller's, when known; never for spam or a blocked number
    /// (apps/web/src/inbox-model.ts callBackNumber).
    static func callBackNumber(_ call: Call, contact: Contact?) -> String? {
        guard call.fromNumber.hasPrefix("+"), call.outcome != "spam", !call.spamLikely, contact?.blockedAt == nil else {
            return nil
        }
        return call.fromNumber
    }

    /// Who called: a test call says so; then the contact's name; else the number.
    static func callerName(_ call: Call, contact: Contact?) -> String {
        if call.source == "test" { return L("inbox.caller.testCall") }
        if let contact, contact.deletedAt == nil, let name = contact.name, !name.isEmpty { return name }
        return Format.phone(call.fromNumber)
    }

    static func title(_ call: Call) -> String {
        call.title ?? (call.isLive ? L("inbox.status.inProgress") : L("inbox.status.call"))
    }

    /// Calls from the same number in the 24 hours before this one (the "3" next to a name).
    static func repeats(of call: Call, in calls: [Call]) -> Int {
        let since = call.startedAt.addingTimeInterval(-24 * 3600)
        return calls.filter {
            $0.fromNumber == call.fromNumber && $0.deletedAt == nil && $0.startedAt <= call.startedAt && $0.startedAt >= since
        }.count
    }
}

/// The times "Remind me" offers (apps/web/src/inbox/remind.ts): mornings at 8:00, "Later today" only while it still
/// lands before 19:00.
struct ReminderOption: Identifiable, Hashable {
    var id: String
    var label: String
    var at: Date
}

enum Reminders {
    static func options(now: Date = Date(), calendar: Calendar = .current) -> [ReminderOption] {
        func morning(_ days: Int) -> Date {
            let day = calendar.date(byAdding: .day, value: days, to: calendar.startOfDay(for: now))!
            return calendar.date(bySettingHour: 8, minute: 0, second: 0, of: day)!
        }
        var out: [ReminderOption] = []
        let later = now.addingTimeInterval(3 * 3600)
        if calendar.isDate(later, inSameDayAs: now), calendar.component(.hour, from: later) < 19 {
            out.append(ReminderOption(id: "laterToday", label: L("inbox.remind.option.laterToday"), at: later))
        }
        out.append(ReminderOption(id: "tomorrowMorning", label: L("inbox.remind.option.tomorrowMorning"), at: morning(1)))
        out.append(ReminderOption(id: "inTwoDays", label: L("inbox.remind.option.inTwoDays"), at: morning(2)))
        // Next Monday (a week ahead on a Monday). Weekday 1 is Sunday in the Gregorian calendar.
        let weekday = calendar.component(.weekday, from: now)
        let toMonday = (9 - weekday) % 7 == 0 ? 7 : (9 - weekday) % 7
        out.append(ReminderOption(id: "nextWeek", label: L("inbox.remind.option.nextWeek"), at: morning(toMonday)))
        let month = calendar.date(byAdding: .month, value: 1, to: calendar.startOfDay(for: now))!
        out.append(ReminderOption(
            id: "inAMonth", label: L("inbox.remind.option.inAMonth"),
            at: calendar.date(bySettingHour: 8, minute: 0, second: 0, of: month)!))
        return out
    }
}
