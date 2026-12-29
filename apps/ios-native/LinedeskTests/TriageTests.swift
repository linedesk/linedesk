import XCTest
@testable import Linedesk

/// The triage actions' names, inputs and patches (packages/actions/src/calls.ts and settings.ts), and how the outbox
/// shows them.
final class TriageTests: XCTestCase {
    private func call(_ fields: [String: JSONValue] = [:]) -> Call {
        var row: Row = ["id": .string("c1"), "from_number": .string("+15035550142"),
                        "started_at": .string("2026-12-03 09:38:00+00")]
        row.merge(fields) { $1 }
        return Call(row: row)!
    }

    private let contact = Contact(id: "k1", name: "Sarah", company: nil, phone: "+15035550142", email: nil, address: nil,
                                  note: nil, blockedAt: nil, deletedAt: nil, mergedInto: nil)

    func testAssign() {
        let to = Triage.assign(call(), to: "u_sam")
        XCTAssertEqual(to.action, "call.assign")
        XCTAssertEqual(to.input, ["callId": .string("c1"), "userId": .string("u_sam")])
        XCTAssertEqual(to.table, "calls")
        XCTAssertEqual(to.rowId, "c1")
        XCTAssertEqual(to.patch, ["assignee_id": .string("u_sam")])
        let nobody = Triage.assign(call(["assignee_id": .string("u_sam")]), to: nil)
        XCTAssertEqual(nobody.input, ["callId": .string("c1"), "userId": .null])
        XCTAssertEqual(nobody.patch, ["assignee_id": .null])
    }

    func testToggleStepSendsEveryStep() {
        let c = call(["action_items": .string(
            #"[{"text":"Call back","done":false},{"text":"Gate code 4411","kind":"message"},{"text":"Quote","done":true}]"#)])
        let change = Triage.toggleStep(c, at: 0)!
        let items: JSONValue = .array([
            .object(["text": .string("Call back"), "done": .bool(true)]),
            .object(["text": .string("Gate code 4411"), "done": .bool(false), "kind": .string("message")]),
            .object(["text": .string("Quote"), "done": .bool(true)]),
        ])
        XCTAssertEqual(change.action, "call.setActionItems")
        XCTAssertEqual(change.input, ["callId": .string("c1"), "items": items])
        XCTAssertEqual(change.patch, ["action_items": items])
        XCTAssertNil(Triage.toggleStep(c, at: 3))
        // Applied to the row, the call reads the ticked step back.
        var row: Row = ["id": .string("c1"), "from_number": .string("+15035550142"),
                        "started_at": .string("2026-12-03 09:38:00+00")]
        row.merge(change.patch) { $1 }
        XCTAssertEqual(Call(row: row)?.actionItems.map(\.done), [true, false, true])
    }

    func testUrgency() {
        let urgent = Triage.urgency(call(), urgent: true)
        XCTAssertEqual(urgent.action, "call.setUrgency")
        XCTAssertEqual(urgent.input, ["callId": .string("c1"), "urgency": .string("urgent")])
        XCTAssertEqual(urgent.patch, ["urgency": .string("urgent")])
        XCTAssertEqual(Triage.urgency(call(), urgent: false).input["urgency"], .string("normal"))
    }

    func testBlock() {
        let now = Date(timeIntervalSince1970: 1_796_290_680)
        let block = Triage.block(contact, now: now)
        XCTAssertEqual(block.action, "contact.block")
        XCTAssertEqual(block.input, ["contactId": .string("k1")])
        XCTAssertEqual(block.table, "contacts")
        XCTAssertEqual(block.patch, ["blocked_at": .string(Timestamp.iso(now))])
        let unblock = Triage.unblock(contact)
        XCTAssertEqual(unblock.action, "contact.unblock")
        XCTAssertEqual(unblock.input, ["contactId": .string("k1")])
        XCTAssertEqual(unblock.patch, ["blocked_at": .null])
    }

    func testDeleteAndRestore() {
        let now = Date(timeIntervalSince1970: 1_796_290_680)
        let delete = Triage.delete(call(), now: now)
        XCTAssertEqual(delete.action, "call.delete")
        XCTAssertEqual(delete.input, ["callId": .string("c1")])
        XCTAssertEqual(delete.patch, ["deleted_at": .string(Timestamp.iso(now))])
        let restore = Triage.restore(call())
        XCTAssertEqual(restore.action, "call.restore")
        XCTAssertEqual(restore.input, ["callId": .string("c1")])
        XCTAssertEqual(restore.patch, ["deleted_at": .null])
    }

    @MainActor
    func testJSONColumnReadsTheSameAsThePatch() {
        let patch: JSONValue = .array([.object(["text": .string("Call back"), "done": .bool(true)])])
        XCTAssertTrue(Outbox.same(.string(#"[{"done": true, "text": "Call back"}]"#), patch))
        XCTAssertFalse(Outbox.same(.string(#"[{"done": false, "text": "Call back"}]"#), patch))
    }

    private func entry(_ id: String, _ change: RowChange) -> OutboxEntry {
        OutboxEntry(id: id, workspaceId: "ws", action: change.action, input: change.input, table: change.table,
                    rowId: change.rowId, patch: change.patch, createdAt: Date())
    }

    @MainActor
    func testUndoTakesBackAChangeNotSentYet() async {
        let box = Outbox(file: nil) { _ in throw APIError.offline }
        box.add(entry("d", Triage.delete(call())))
        XCTAssertTrue(box.cancel("d"))
        XCTAssertTrue(box.entries.isEmpty)
        // Sent: too late to take back.
        let sent = Outbox(file: nil) { _ in }
        sent.add(entry("d", Triage.delete(call())))
        _ = await sent.flush(workspace: "ws")
        XCTAssertFalse(sent.cancel("d"))
    }

    @MainActor
    func testALaterChangeTheRowShowsDropsTheOneItOverwrites() async {
        let box = Outbox(file: nil) { _ in }
        box.add(entry("on", Triage.urgency(call(), urgent: true)))
        box.add(entry("off", Triage.urgency(call(), urgent: false)))
        _ = await box.flush(workspace: "ws")
        let synced: [String: Row] = ["c1": ["id": .string("c1"), "urgency": .string("normal")]]
        XCTAssertEqual(box.apply(table: "calls", to: synced)["c1"]?["urgency"], .string("normal"))
        XCTAssertTrue(box.entries.isEmpty)
    }
}
