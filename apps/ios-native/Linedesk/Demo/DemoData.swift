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
    }

    private static let calls: [DemoCall] = [
        DemoCall(
            id: "call_sarah", contact: "c_sarah", from: "+15035550142", minutesAgo: 4, seconds: 134, outcome: "callback",
            urgency: "urgent", title: "Water heater leaking in the basement",
            summary: "Sarah's 40-gallon water heater is leaking from the bottom and the basement floor is wet. She turned off the cold-water valve. She wants someone today and is home until 3 PM.",
            steps: [("Call Sarah back before noon to send a tech today", false),
                    ("Bring a 40-gallon replacement tank on the truck", false),
                    ("Ask Sarah for a photo of the leak", true)],
            assignee: "u_jenna", unread: true),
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
        ["id": "c_sarah", "name": "Sarah Whitfield", "phone": "+15035550142", "address": "2418 SE Belmont St, Portland, OR",
         "email": "sarah.whitfield@example.com"],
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
                    "action_items": json(c.steps.map { ["text": $0.text, "done": $0.done] as [String: Any] }), "fields": "[]",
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
            return [["id": "b_david", "call_id": "call_david", "contact_id": "c_david", "status": "confirmed",
                     "start_at": ago(-tomorrow.timeIntervalSince(start) / 60)]]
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
}
#endif
