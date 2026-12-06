import SwiftUI

// Demo data only: Brightwater Plumbing & Heating in Portland, the assistant Maya, the owner Mike Brennan.
// Phone numbers are fictional (555-01xx).

enum CallState: String, CaseIterable, Identifiable {
    case needsYou, handled, spam
    var id: String { rawValue }
    var title: String {
        switch self {
        case .needsYou: "Needs you"
        case .handled: "Handled"
        case .spam: "Spam"
        }
    }
    var longTitle: String {
        switch self {
        case .needsYou: "Needs you"
        case .handled: "Handled by Maya"
        case .spam: "Spam"
        }
    }
    var symbol: String {
        switch self {
        case .needsYou: "tray.full"
        case .handled: "checkmark.circle"
        case .spam: "xmark.bin"
        }
    }
}

enum Speaker { case maya, caller, event }

struct Line: Identifiable {
    let id = UUID()
    let speaker: Speaker
    let at: String
    let text: String
}

struct Call: Identifiable, Hashable {
    let id: String
    let name: String
    let number: String
    let issue: String
    let summary: String
    let nextStep: String
    let time: String
    let day: String
    let duration: String
    let state: CallState
    var urgent = false
    var unread = false
    var missed = false
    var result: String? = nil
    var calls = 1
    var address: String? = nil
    var quote: String? = nil
    var transcript: [Line] = []

    static func == (a: Call, b: Call) -> Bool { a.id == b.id }
    func hash(into h: inout Hasher) { h.combine(id) }

    var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
    var initials: String {
        let parts = name.split(separator: " ").prefix(2)
        let letters = parts.compactMap { $0.first }.map(String.init).joined()
        return letters.isEmpty ? "#" : letters
    }
}

struct Contact: Identifiable, Hashable {
    let id: String
    let name: String
    let phone: String
    let kind: String
    let last: String
    let when: String
    var calls = 1
    var upcoming: String? = nil
    var initials: String {
        name.split(separator: " ").prefix(2).compactMap { $0.first }.map(String.init).joined()
    }
}

enum Demo {
    static let business = "Brightwater Plumbing & Heating"
    static let owner = "Mike Brennan"
    static let line = "(503) 555-0100"

    static let greeting = "Thanks for calling Brightwater Plumbing & Heating, this is Maya. How can I help?"

    static let sarah = Call(
        id: "sarah", name: "Sarah Whitfield", number: "(503) 555-0142",
        issue: "Burst pipe in the basement",
        summary: "A pipe burst under the basement stairs and water is spreading. Her husband shut off the main valve. Maya flagged it urgent and promised a callback within 10 minutes.",
        nextStep: "Call back now and send a tech today",
        time: "9:38 AM", day: "Today", duration: "2:14", state: .needsYou,
        urgent: true, unread: true, address: "4120 SE Division St",
        quote: "A pipe just burst in our basement and there's water everywhere.",
        transcript: [
            Line(speaker: .event, at: "0:00", text: "Incoming call, Maya answered"),
            Line(speaker: .maya, at: "0:01", text: greeting),
            Line(speaker: .caller, at: "0:07", text: "Hi, a pipe just burst in our basement and there's water everywhere."),
            Line(speaker: .maya, at: "0:12", text: "I'm sorry. Do you know where your main water shut-off is? Turning it off stops the flow."),
            Line(speaker: .caller, at: "0:20", text: "Yes, my husband just turned it off."),
            Line(speaker: .event, at: "0:24", text: "Flagged urgent"),
            Line(speaker: .maya, at: "0:25", text: "Good. I've flagged this as urgent. Mike will call you back within 10 minutes. Is 4120 SE Division Street the right address?"),
            Line(speaker: .caller, at: "0:36", text: "Yes, that's right. Please hurry."),
            Line(speaker: .event, at: "2:14", text: "Call ended"),
        ])

    static let priya = Call(
        id: "priya", name: "Priya Raman", number: "(971) 555-0163",
        issue: "Quote for a tankless water heater",
        summary: "Wants to replace a 15-year-old 50-gallon tank with a tankless unit before winter. Asked for a written quote and a visit next week.",
        nextStep: "Send a quote by Friday",
        time: "9:12 AM", day: "Today", duration: "3:05", state: .needsYou,
        unread: true, address: "1838 NE Alberta St",
        quote: "Can someone give me a real number before we commit?",
        transcript: [
            Line(speaker: .maya, at: "0:01", text: greeting),
            Line(speaker: .caller, at: "0:06", text: "Hi, I'd like a quote to swap our old water heater for a tankless one."),
            Line(speaker: .maya, at: "0:12", text: "Happy to help. Replacements start from $1,800 installed. Mike gives a written quote after a short visit. Does next week work?"),
            Line(speaker: .caller, at: "0:24", text: "Next week is fine. Can someone give me a real number before we commit?"),
        ])

    static let linda = Call(
        id: "linda", name: "Linda Park", number: "(503) 555-0122",
        issue: "Where is the tech for the drain cleaning?",
        summary: "Third call today. The tech was due at 8:00 AM and has not arrived. Maya could not see the job status and said Mike would call back.",
        nextStep: "Call back with an arrival time",
        time: "8:55 AM", day: "Today", duration: "1:02", state: .needsYou,
        calls: 3, address: "2215 SE Oak St",
        quote: "This is the third time I'm calling.",
        transcript: [
            Line(speaker: .maya, at: "0:01", text: greeting),
            Line(speaker: .caller, at: "0:05", text: "This is the third time I'm calling. The tech was supposed to be here at eight."),
            Line(speaker: .maya, at: "0:11", text: "I'm sorry about the wait. I can't see the tech's route, so I've asked Mike to call you right back."),
        ])

    static let tom = Call(
        id: "tom", name: "Tom Alvarez", number: "(503) 555-0178",
        issue: "Hung up during the greeting",
        summary: "The caller hung up after 4 seconds, before saying anything. He is a customer since 2024 (water heater install).",
        nextStep: "Call back",
        time: "8:31 AM", day: "Today", duration: "0:04", state: .needsYou,
        missed: true)

    static let daniel = Call(
        id: "daniel", name: "Daniel Okafor", number: "(971) 555-0127",
        issue: "No hot water",
        summary: "Water heater stopped heating last night. Maya booked a repair visit for Thursday 9:00 AM and texted the confirmation.",
        nextStep: "Nothing to do",
        time: "8:02 AM", day: "Today", duration: "2:48", state: .handled,
        result: "Booked Thu 9:00 AM", address: "5530 N Interstate Ave")

    static let ferguson = Call(
        id: "ferguson", name: "Ferguson Supply", number: "(503) 555-0150",
        issue: "Water heater part arrives Wednesday",
        summary: "The Clackamas branch called: the special-order part for the Okafor job arrives Wednesday.",
        nextStep: "Nothing to do", time: "7:46 AM", day: "Today", duration: "0:52", state: .handled,
        result: "Message taken")

    static let lindaYesterday = Call(
        id: "linda-2", name: "Linda Park", number: "(503) 555-0122",
        issue: "Moved the drain cleaning",
        summary: "Moved her drain cleaning from Thursday 1:00 PM to Friday 2:00 PM.",
        nextStep: "Nothing to do", time: "2:40 PM", day: "Yesterday", duration: "0:48", state: .handled,
        result: "Rescheduled Fri 2:00 PM")

    static let marcus = Call(
        id: "marcus", name: "Marcus Lee", number: "(503) 555-0191",
        issue: "Open on Saturday?",
        summary: "Asked about Saturday hours. Maya said emergency service only, 8 AM to 4 PM.",
        nextStep: "Nothing to do", time: "1:15 PM", day: "Yesterday", duration: "0:37", state: .handled,
        result: "Answered")

    static let emma = Call(
        id: "emma", name: "Emma Novak", number: "(971) 555-0134",
        issue: "Yearly boiler service",
        summary: "Booked the yearly boiler service for Monday 10:00 AM.",
        nextStep: "Nothing to do", time: "11:20 AM", day: "Yesterday", duration: "1:56", state: .handled,
        result: "Booked Mon 10:00 AM")

    static let spam1 = Call(
        id: "spam1", name: "Unknown caller", number: "(888) 555-0110",
        issue: "Google listing robocall",
        summary: "Recorded message about the business listing. Maya ended the call.",
        nextStep: "Nothing to do", time: "10:02 AM", day: "Today", duration: "0:21", state: .spam,
        result: "Blocked")

    static let spam2 = Call(
        id: "spam2", name: "Unknown caller", number: "(866) 555-0187",
        issue: "Extended warranty offer",
        summary: "Sales call about a vehicle warranty.",
        nextStep: "Nothing to do", time: "4:48 PM", day: "Yesterday", duration: "0:15", state: .spam,
        result: "Blocked")

    static let all: [Call] = [sarah, priya, linda, tom, daniel, ferguson, lindaYesterday, marcus, emma, spam1, spam2]
    static var needsYou: [Call] { all.filter { $0.state == .needsYou } }
    static var handled: [Call] { all.filter { $0.state == .handled } }
    static var spam: [Call] { all.filter { $0.state == .spam } }
    static func calls(_ state: CallState) -> [Call] { all.filter { $0.state == state } }

    static let contacts: [Contact] = [
        Contact(id: "daniel", name: "Daniel Okafor", phone: "(971) 555-0127", kind: "Customer", last: "No hot water", when: "Today", calls: 2, upcoming: "Thu 9:00 AM"),
        Contact(id: "emma", name: "Emma Novak", phone: "(971) 555-0134", kind: "Customer", last: "Yearly boiler service", when: "Yesterday", upcoming: "Mon 10:00 AM"),
        Contact(id: "ferguson", name: "Ferguson Supply", phone: "(503) 555-0150", kind: "Supplier", last: "Part arrives Wednesday", when: "Today", calls: 6),
        Contact(id: "linda", name: "Linda Park", phone: "(503) 555-0122", kind: "Customer", last: "Where is the tech?", when: "Today", calls: 4, upcoming: "Fri 2:00 PM"),
        Contact(id: "marcus", name: "Marcus Lee", phone: "(503) 555-0191", kind: "New", last: "Open on Saturday?", when: "Yesterday"),
        Contact(id: "priya", name: "Priya Raman", phone: "(971) 555-0163", kind: "New", last: "Tankless water heater quote", when: "Today"),
        Contact(id: "sarah", name: "Sarah Whitfield", phone: "(503) 555-0142", kind: "Customer", last: "Burst pipe in the basement", when: "Today", calls: 3),
        Contact(id: "tom", name: "Tom Alvarez", phone: "(503) 555-0178", kind: "Customer", last: "Hung up during the greeting", when: "Today", calls: 2),
    ]
}
