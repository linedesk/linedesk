#if DEBUG
import Foundation

/// The demo business's rows as read sync sends them (every value as text, JSON columns as JSON text).
enum DemoData {
    private static let start = Date()

    /// `minutes` before the app started, as Postgres writes a timestamp.
    private static func ago(_ minutes: Double) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return f.string(from: start.addingTimeInterval(-minutes * 60)) + "+00"
    }

    private static func json(_ value: Any) -> String {
        String(data: try! JSONSerialization.data(withJSONObject: value), encoding: .utf8)!
    }

    private struct DemoCall {
        var id: String
        var contact: String?
        var from: String
        var minutesAgo: Double
        var seconds: Int
        var outcome: String?
        var urgency = "normal"
        var title: String?
        var summary: String?
        /// The next steps, with whether each is ticked off.
        var steps: [(text: String, done: Bool)] = []
        /// The member it is assigned to (their user id).
        var assignee: String?
        var unread = false
        var live = false
        var done = false
        var recording = true
        /// The key facts of the summary (label, value).
        var fields: [(String, String)] = []
        /// What a message or call back lacks (`reason`, `callback_number`).
        var missing: [String] = []
    }

    private static let calls: [DemoCall] = [
        DemoCall(
            id: "call_sarah", contact: "c_sarah", from: "+15035550142", minutesAgo: 4, seconds: 134, outcome: "callback",
            urgency: "urgent", title: "Water heater leaking in the basement",
            summary: "Sarah's 40-gallon water heater is leaking from the bottom and the basement floor is wet. She turned off the cold-water valve. She wants someone today and is home until 3 PM.",
            steps: [("Call Sarah back before noon to send a tech today", false),
                    ("Bring a 40-gallon replacement tank on the truck", false),
                    ("Ask Sarah for a photo of the leak", true)],
            assignee: "u_jenna", unread: true,
            fields: [("Water heater", "40-gallon gas, about 12 years old"), ("Email", "sarah.whitfield@example.com")],
            missing: ["callback_number"]),
        DemoCall(id: "call_live", contact: nil, from: "+15035550147", minutesAgo: 0.7, seconds: 0, outcome: nil, live: true,
                 recording: false),
        DemoCall(
            id: "call_linda", contact: "c_linda", from: "+15035550118", minutesAgo: 38, seconds: 96, outcome: "message",
            title: "Question about invoice #1042",
            summary: "Linda was charged twice for the drain cleaning on Nov 28 and asks for a refund of the second charge.",
            steps: [("Check invoice #1042 and call Linda back", false)], unread: true),
        DemoCall(
            id: "call_tom", contact: "c_tom", from: "+15035550163", minutesAgo: 95, seconds: 4, outcome: "hangup",
            title: "Missed call", summary: nil, assignee: "u_mike", recording: false),
        DemoCall(
            id: "call_david", contact: "c_david", from: "+15035550129", minutesAgo: 140, seconds: 182, outcome: "booked",
            title: "Furnace tune-up booked",
            summary: "David booked a furnace tune-up for tomorrow at 9 AM. The furnace makes a rattling noise at start-up.",
            steps: [("Bring a spare blower motor belt", false)], assignee: "u_carlos"),
        DemoCall(
            id: "call_greg", contact: "c_greg", from: "+15035550171", minutesAgo: 260, seconds: 75, outcome: "rescheduled",
            title: "Moved the faucet install to Friday",
            summary: "Greg moved the kitchen faucet install from Thursday to Friday at 1 PM."),
        DemoCall(
            id: "call_maria", contact: "c_maria", from: "+15035550186", minutesAgo: 1500, seconds: 64, outcome: "answered",
            title: "Asked about weekend hours",
            summary: "Maria asked whether Brightwater works on Saturdays. Maya told her emergency calls are taken 24/7."),
        DemoCall(
            id: "call_spam", contact: nil, from: "+18885550100", minutesAgo: 180, seconds: 22, outcome: "spam",
            title: "Extended car warranty offer", summary: "A recorded sales call about a car warranty."),
        DemoCall(
            id: "call_done", contact: "c_sarah", from: "+15035550142", minutesAgo: 4400, seconds: 88, outcome: "booked",
            title: "Drain cleaning booked", summary: "Sarah booked a drain cleaning.", done: true),
    ]

    private static let contacts: [[String: String]] = [
        // No email yet: the call's key fact offers it ("From this call · Keep").
        ["id": "c_sarah", "name": "Sarah Whitfield", "phone": "+15035550142", "address": "2418 SE Belmont St, Portland, OR"],
        ["id": "c_linda", "name": "Linda Park", "phone": "+15035550118", "company": "Park Dental"],
        ["id": "c_tom", "name": "Tom Alvarez", "phone": "+15035550163"],
        ["id": "c_david", "name": "David Chen", "phone": "+15035550129", "address": "731 NE Fremont St, Portland, OR"],
        ["id": "c_greg", "name": "Greg Holt", "phone": "+15035550171"],
        ["id": "c_maria", "name": "Maria Lopez", "phone": "+15035550186"],
        ["id": "c_eva", "name": "Eva Brooks", "phone": "+15035550133", "company": "Brooks Property Management"],
    ]

    /// The team: Mike owns the business; Jenna takes the calls in the office; Carlos is a technician.
    private static let members: [(String, String, String)] = [
        ("u_mike", "Mike Brennan", "owner"),
        ("u_jenna", "Jenna Ortiz", "admin"),
        ("u_carlos", "Carlos Rivera", "member"),
    ]

    private static let transcript: [(String, String)] = [
        ("agent", "Thanks for calling Brightwater Plumbing & Heating, this is Maya. How can I help?"),
        ("caller", "Hi, my water heater is leaking. There's water all over the basement floor."),
        ("agent", "I'm sorry to hear that. Did you turn off the water to the heater?"),
        ("caller", "Yes, I closed the cold-water valve on top."),
        ("agent", "Good. I've marked this as urgent and Mike will call you back shortly to send a technician."),
        ("caller", "Thank you. I'm home until 3."),
    ]

    static func rows(_ table: String) -> [[String: Any]] {
        switch table {
        case "calls":
            return calls.map { c in
                var row: [String: Any] = [
                    "id": c.id, "from_number": c.from, "to_number": "+15035550100", "direction": "in", "source": "phone",
                    "started_at": ago(c.minutesAgo), "status": c.live ? "live" : "completed", "urgency": c.urgency,
                    "answered_by": "ai", "inbox_state": c.done ? "done" : "open", "unread": c.unread ? "true" : "false",
                    "spam_likely": c.outcome == "spam" ? "true" : "false", "assistant_id": "a_maya",
                    "action_items": json(c.steps.map { ["text": $0.text, "done": $0.done] as [String: Any] }),
                    "fields": json(c.fields.map { ["label": $0.0, "value": $0.1] }), "missing_info": json(c.missing),
                ]
                if !c.live { row["duration_sec"] = String(c.seconds); row["ended_at"] = ago(c.minutesAgo - Double(c.seconds) / 60) }
                if let v = c.contact { row["contact_id"] = v }
                if let v = c.assignee { row["assignee_id"] = v }
                if let v = c.outcome { row["outcome"] = v }
                if let v = c.title { row["title"] = v }
                if let v = c.summary { row["summary"] = v }
                if c.recording { row["recording_key"] = "demo/\(c.id).ogg" }
                return row
            }
        case "contacts":
            return contacts.map { $0 as [String: Any] }
        case "workspace_members":
            return members.map { m in
                ["id": "m_\(m.0)", "user_id": m.0, "name": m.1, "role": m.2, "disabled": "false"] as [String: Any]
            }
        case "assistants":
            return [["id": "a_maya", "name": "Maya", "created_at": ago(90_000)]]
        case "bookings":
            let tomorrow = Calendar.current.date(
                bySettingHour: 9, minute: 0, second: 0, of: start.addingTimeInterval(86_400))!
            let minutes = tomorrow.timeIntervalSince(start) / 60
            return [["id": "b_david", "call_id": "call_david", "contact_id": "c_david", "status": "confirmed",
                     "start_at": ago(-minutes), "end_at": ago(-minutes - 60), "title": "Furnace tune-up · David Chen",
                     "calendar_name": "Service visits"]]
        case "text_messages":
            return [["id": "t_sarah", "call_id": "call_sarah", "to_number": "+15035550142",
                     "template_name": "Emergency service", "status": "sent", "created_at": ago(2),
                     "body": "Brightwater Plumbing & Heating: Mike will call you back shortly to send a technician. "
                        + "For anything urgent, call (503) 555-0100. Reply STOP to opt out."]]
        case "transcript_segments":
            var rows: [[String: Any]] = transcript.enumerated().map { i, line in
                ["id": "s_sarah_\(i)", "call_id": "call_sarah", "speaker": line.0, "text": line.1, "at_ms": String(i * 9000)]
            }
            rows.append(["id": "s_live_0", "call_id": "call_live", "speaker": "agent",
                         "text": "Thanks for calling Brightwater Plumbing & Heating, this is Maya.", "at_ms": "0"])
            rows.append(["id": "s_live_1", "call_id": "call_live", "speaker": "caller",
                         "text": "Hi, I'd like a quote for a new tankless water heater.", "at_ms": "6000"])
            return rows
        default:
            return []
        }
    }

    // MARK: Insights and notifications

    /// The member's notifications, as `notifications.get` answers.
    nonisolated(unsafe) static let notifications: [String: Any] = [
        "effective": ["email": true, "browser": true], "own": ["email": NSNull(), "browser": NSNull()],
        "defaults": ["email": true, "browser": true], "canEditDefaults": true,
        "push": ["publicKey": NSNull(), "native": ["ios": true, "android": true], "devices": [] as [String],
                 "summary": true] as [String: Any],
        "assignedEmail": true, "setupEmails": true, "emailReady": true, "changedBy": NSNull(),
    ]

    private static var utc: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }

    nonisolated(unsafe) private static let dayFormat: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static func day(_ s: String) -> Date { dayFormat.date(from: s) ?? Date() }
    private static func text(_ d: Date) -> String { dayFormat.string(from: d) }
    private static func add(_ days: Int, _ d: Date) -> Date { utc.date(byAdding: .day, value: days, to: d)! }
    private static func addMonths(_ months: Int, _ d: Date) -> Date { utc.date(byAdding: .month, value: months, to: d)! }
    private static func firstOfMonth(_ d: Date) -> Date { utc.date(from: utc.dateComponents([.year, .month], from: d))! }

    /// Brightwater's calls on a day: busy on weekdays, quiet at weekends, none before its first call. The same day
    /// always gets the same numbers.
    private static func counts(_ date: Date, first: Date) -> (counts: [String: Int], hours: [Int]) {
        let keys = ["calls", "answered", "missed", "urgent", "booked", "messages", "transferred", "other", "spam",
                    "minutes", "afterHours", "urgentAfterHours"]
        guard date >= first else { return (Dictionary(uniqueKeysWithValues: keys.map { ($0, 0) }), []) }
        let n = Int(date.timeIntervalSince1970 / 86_400)
        func r(_ salt: Int) -> Int { Int((UInt32(truncatingIfNeeded: n &* 2_654_435_761 &+ salt &* 40_503) >> 7) % 1000) }
        let weekday = (n + 4) % 7 // 1970-01-01 was a Thursday; 0 = Sunday
        let calls = weekday == 0 ? 1 + r(1) % 2 : weekday == 6 ? 3 + r(1) % 3 : 6 + r(1) % 5
        let spam = r(2) % 3 == 0 ? 1 : 0
        let missed = r(3) % 7 == 0 && calls - spam > 1 ? 1 : 0
        let answered = calls - spam - missed
        let booked = answered / 3
        let transferred = r(4) % 4 == 0 && answered - booked > 1 ? 1 : 0
        let messages = (answered - booked - transferred) / 2
        let other = answered - booked - transferred - messages
        let urgent = r(5) % 4 == 0 ? 1 : 0
        let afterHours = weekday == 0 || weekday == 6 ? answered / 2 : (r(6) % 3 == 0 ? 1 : 0)
        let urgentAfterHours = min(urgent, afterHours)
        let values = [calls, answered, missed, urgent, booked, messages, transferred, other, spam, answered * 3 + 1,
                      afterHours, urgentAfterHours]
        let pattern = [8, 9, 9, 10, 10, 11, 13, 14, 14, 15, 8, 12, 16, 17, 9, 10, 7, 18]
        let hours = (0..<(calls - spam)).map { pattern[(r(7) + $0 * 5) % pattern.count] }
        return (Dictionary(uniqueKeysWithValues: zip(keys, values)), hours)
    }

    /// `insights.get` for the demo business: the period asked for, the one before it and every day's numbers.
    static func insights(input: [String: Any]) -> [String: Any] {
        let local = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        let today = utc.date(from: local)!
        let first = add(-400, today)
        let period = input["period"] as? String ?? "30d"
        var from: Date
        var to = today
        var compare: (Date, Date)?
        switch period {
        case "7d", "30d":
            let days = period == "7d" ? 7 : 30
            from = add(1 - days, today)
            compare = (add(-days, from), add(-1, from))
        case "month":
            from = firstOfMonth(today)
            let start = addMonths(-1, from)
            compare = (start, min(add(utc.dateComponents([.day], from: from, to: today).day!, start), add(-1, from)))
        case "lastMonth":
            from = addMonths(-1, firstOfMonth(today))
            to = add(-1, firstOfMonth(today))
            compare = (addMonths(-1, from), add(-1, from))
        case "12m":
            from = addMonths(-11, firstOfMonth(today))
            compare = (addMonths(-12, from), add(-1, from))
        case "custom":
            from = day(input["from"] as? String ?? text(today))
            to = min(day(input["to"] as? String ?? text(today)), today)
            let length = utc.dateComponents([.day], from: from, to: to).day! + 1
            compare = (add(-length, from), add(-1, from))
        default:
            from = first
        }
        let days = utc.dateComponents([.day], from: from, to: to).day! + 1

        func total(_ a: Date, _ b: Date, grid: inout [[Int]], daily: inout [[String: Any]]) -> [String: Int] {
            var sum: [String: Int] = [:]
            var d = a
            while d <= b {
                let (c, hours) = counts(d, first: first)
                for (k, v) in c { sum[k, default: 0] += v }
                var row: [String: Any] = c
                row["date"] = text(d)
                daily.append(row)
                let weekday = (Int(d.timeIntervalSince1970 / 86_400) + 4) % 7
                for h in hours { grid[weekday][h] += 1 }
                d = add(1, d)
            }
            return sum
        }
        var grid = Array(repeating: Array(repeating: 0, count: 24), count: 7)
        var daily: [[String: Any]] = []
        let current = total(from, to, grid: &grid, daily: &daily)
        var unusedGrid = grid
        var unusedDaily: [[String: Any]] = []
        let previous = compare.map { total($0.0, $0.1, grid: &unusedGrid, daily: &unusedDaily) } ?? current.mapValues { _ in 0 }

        return [
            "period": period, "days": days, "from": text(from), "to": text(to), "today": text(today),
            "compareWith": compare.map { ["from": text($0.0), "to": text($0.1)] as Any } ?? NSNull(),
            "timeZone": "America/Los_Angeles", "current": current, "previous": previous, "daily": daily,
            "byHour": (0..<24).map { h in grid.reduce(0) { $0 + $1[h] } }, "byWeekday": grid.map { $0.reduce(0, +) },
            "byWeekdayHour": grid, "firstCall": text(first), "jobValueCents": 38_000, "jobValueCurrency": "USD",
        ]
    }
}
#endif
