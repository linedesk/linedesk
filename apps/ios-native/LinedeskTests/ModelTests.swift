import XCTest
@testable import Linedesk

final class ModelTests: XCTestCase {
    private func call(_ fields: [String: JSONValue]) -> Call {
        var row: Row = ["id": .string("c1"), "from_number": .string("+15035550142"),
                        "started_at": .string("2026-12-03 09:38:00.123456+00")]
        row.merge(fields) { $1 }
        return Call(row: row)!
    }

    func testTimestamps() {
        let expected = Date(timeIntervalSince1970: 1_796_290_680.123)
        XCTAssertEqual(Timestamp.parse("2026-12-03 09:38:00.123456+00")!.timeIntervalSince1970,
                       expected.timeIntervalSince1970, accuracy: 0.001)
        XCTAssertEqual(Timestamp.parse("2026-12-03T09:38:00.123Z")!.timeIntervalSince1970,
                       expected.timeIntervalSince1970, accuracy: 0.001)
        XCTAssertNotNil(Timestamp.parse("2026-12-03T10:38:00+01:00"))
        XCTAssertNil(Timestamp.parse("not a time"))
    }

    func testRowsAsReadSyncSendsThem() {
        let c = call([
            "unread": .string("true"), "duration_sec": .string("134"), "urgency": .string("urgent"),
            "action_items": .string(#"[{"text":"Call back","done":true},{"text":"Send a tech","done":false}]"#),
        ])
        XCTAssertTrue(c.unread)
        XCTAssertEqual(c.durationSec, 134)
        XCTAssertTrue(c.isUrgent)
        XCTAssertEqual(c.nextStep, "Send a tech")
        XCTAssertNil(Call(row: ["id": .string("x")]))
    }

    func testFormat() {
        XCTAssertEqual(Format.phone("+15035550142"), "(503) 555-0142")
        XCTAssertEqual(Format.phone("+4930123456"), "+4930123456")
        XCTAssertEqual(Format.duration(134), "2:14")
        XCTAssertEqual(Format.duration(3725), "1:02:05")
        XCTAssertEqual(Format.initials("Sarah Whitfield"), "SW")
        XCTAssertEqual(Format.initials(nil), "#")
    }

    func testViews() {
        let now = Date()
        XCTAssertEqual(Inbox.view(of: call(["outcome": .string("booked")]), now: now), .ai)
        XCTAssertEqual(Inbox.view(of: call(["outcome": .string("callback")]), now: now), .you)
        XCTAssertEqual(Inbox.view(of: call(["urgency": .string("urgent"), "outcome": .string("booked")]), now: now), .you)
        XCTAssertEqual(Inbox.view(of: call(["status": .string("live")]), now: now), .you)
        XCTAssertEqual(Inbox.view(of: call(["outcome": .string("spam")]), now: now), .spam)
        // A test call from the app never needs a person (us-44).
        XCTAssertEqual(Inbox.view(of: call(["source": .string("test"), "urgency": .string("urgent"), "outcome": .string("callback")]), now: now), .ai)
        XCTAssertEqual(Inbox.view(of: call(["inbox_state": .string("done")]), now: now), .done)
        let later = Timestamp.iso(now.addingTimeInterval(3600))
        XCTAssertEqual(Inbox.view(of: call(["reminder_at": .string(later)]), now: now), .reminders)
    }

    func testAssigneeViews() {
        let now = Date()
        let mineOpen = call(["id": .string("a"), "assignee_id": .string("u_me"), "outcome": .string("booked")])
        let mineDone = call(["id": .string("b"), "assignee_id": .string("u_me"), "inbox_state": .string("done")])
        let mineSpam = call(["id": .string("c"), "assignee_id": .string("u_me"), "outcome": .string("spam")])
        let theirs = call(["id": .string("d"), "assignee_id": .string("u_sam"), "outcome": .string("callback")])
        let nobodyNeedsYou = call(["id": .string("e"), "outcome": .string("callback")])
        let nobodyHandled = call(["id": .string("f"), "outcome": .string("booked")])
        let deleted = call(["id": .string("g"), "outcome": .string("callback"), "deleted_at": .string("2026-12-03 10:00:00+00")])
        let calls = [mineOpen, mineDone, mineSpam, theirs, nobodyNeedsYou, nobodyHandled, deleted]
        // Assigned to me: open calls of mine in any view (Handled too), never done or spam ones.
        XCTAssertEqual(Inbox.list(calls, .mine, me: "u_me", now: now).map(\.id), ["a"])
        XCTAssertTrue(Inbox.list(calls, .mine, me: nil, now: now).isEmpty)
        // Unassigned: Needs you calls nobody has.
        XCTAssertEqual(Inbox.list(calls, .unassigned, me: "u_me", now: now).map(\.id), ["e"])
        // The other views do not look at the assignee.
        XCTAssertEqual(Set(Inbox.list(calls, .you, me: "u_me", now: now).map(\.id)), ["d", "e"])
        XCTAssertEqual(mineOpen.assigneeId, "u_me")
        XCTAssertTrue(InboxView.mine.byAssignee)
        XCTAssertFalse(InboxView.you.byAssignee)
    }

    func testStatusAndCallBack() {
        let hangup = call(["outcome": .string("hangup")])
        XCTAssertEqual(Inbox.status(hangup), .missed)
        let said = Segment(id: "s", callId: "c1", speaker: "agent", text: "Hi", atMs: 0)
        XCTAssertEqual(Inbox.status(hangup, segments: [said]), .hungUp)
        XCTAssertEqual(Inbox.callBackNumber(hangup, contact: nil), "+15035550142")
        XCTAssertNil(Inbox.callBackNumber(call(["outcome": .string("spam")]), contact: nil))
    }

    func testReminderOptions() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        // A Wednesday at 10:00.
        let now = cal.date(from: DateComponents(year: 2026, month: 12, day: 2, hour: 10))!
        let options = Reminders.options(now: now, calendar: cal)
        XCTAssertEqual(options.map(\.id), ["laterToday", "tomorrowMorning", "inTwoDays", "nextWeek", "inAMonth"])
        let monday = options.first { $0.id == "nextWeek" }!.at
        XCTAssertEqual(cal.component(.weekday, from: monday), 2)
        XCTAssertEqual(cal.component(.hour, from: monday), 8)
        // In the evening "Later today" is gone.
        let evening = cal.date(from: DateComponents(year: 2026, month: 12, day: 2, hour: 18))!
        XCTAssertFalse(Reminders.options(now: evening, calendar: cal).contains { $0.id == "laterToday" })
    }

    @MainActor
    func testShapeMessages() {
        let stream = ShapeStream(table: "calls")
        let insert = ShapeMessage(key: "k1", value: ["id": .string("c1"), "title": .string("A")],
                                  headers: .init(operation: "insert", control: nil))
        XCTAssertEqual(stream.apply(insert), .changed)
        let update = ShapeMessage(key: "k1", value: ["title": .string("B")], headers: .init(operation: "update", control: nil))
        _ = stream.apply(update)
        XCTAssertEqual(stream.rows["k1"]?["title"], .string("B"))
        XCTAssertEqual(stream.rows["k1"]?["id"], .string("c1"))
        _ = stream.apply(ShapeMessage(key: "k1", value: nil, headers: .init(operation: "delete", control: nil)))
        XCTAssertNil(stream.rows["k1"])
        XCTAssertEqual(stream.apply(ShapeMessage(key: nil, value: nil, headers: .init(operation: nil, control: "up-to-date"))),
                       .upToDate)
    }

    func testPKCE() {
        let verifier = PKCE.verifier()
        XCTAssertTrue(PKCE.isToken(verifier))
        XCTAssertTrue(PKCE.isToken(PKCE.challenge(of: verifier)))
        XCTAssertNotEqual(verifier, PKCE.verifier())
    }

    func testStrings() {
        XCTAssertEqual(L("inbox.view.all"), "All")
        XCTAssertEqual(L("inbox.view.you"), "Needs you")
        XCTAssertEqual(L("inbox.view.ai", "Maya"), "Handled by Maya")
        XCTAssertEqual(L("inbox.answeredToday", "Maya", 1), "Maya answered 1 call today")
        XCTAssertEqual(L("inbox.answeredToday", "Maya", 14), "Maya answered 14 calls today")
    }

    @MainActor
    func testLiveCallErrors() {
        XCTAssertEqual(LiveCall.joinErrorText("Live calls are not configured"), L("live.notSetUp"))
        XCTAssertEqual(LiveCall.joinErrorText("Call not found"), L("live.ended"))
        XCTAssertEqual(LiveCall.joinErrorText("Ana already took this call"), "Ana already took this call")
        XCTAssertEqual(LiveCall.joinErrorText("twirp error: invalid grant"), L("live.joinFailed"))
    }

    @MainActor
    func testLinksOpenCalls() {
        let store = Store(api: APIClient(base: URL(string: "https://x.test")!, session: .shared, vault: MemoryVault()), outboxFile: nil)
        store.open(URL(string: "https://app.linedesk.ai/#call/call_123?ws=ws_1")!)
        XCTAssertEqual(store.openCallId, "call_123")
    }
}
