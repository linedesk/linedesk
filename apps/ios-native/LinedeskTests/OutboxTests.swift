import XCTest
@testable import Linedesk

@MainActor
final class OutboxTests: XCTestCase {
    private func entry(_ id: String, _ action: String = "call.markDone", row: String = "c1",
                       patch: [String: JSONValue] = ["inbox_state": .string("done")], workspace: String = "ws") -> OutboxEntry {
        OutboxEntry(id: id, workspaceId: workspace, action: action, input: ["callId": .string(row)], table: "calls",
                    rowId: row, patch: patch, createdAt: Date())
    }

    private var file: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("outbox-\(name.filter(\.isLetter)).json")
    }

    override func setUp() {
        try? FileManager.default.removeItem(at: file)
    }

    func testSendsInOrder() async {
        var sent: [String] = []
        let box = Outbox(file: nil) { sent.append($0.id) }
        box.add(entry("a"))
        box.add(entry("b"))
        box.add(entry("x", workspace: "other"))
        let done = await box.flush(workspace: "ws")
        XCTAssertTrue(done)
        XCTAssertEqual(sent, ["a", "b"])
        XCTAssertEqual(box.waiting.map(\.id), ["x"])
    }

    func testKeepsWhatCannotGoNow() async {
        var fail = true
        var sent: [String] = []
        let box = Outbox(file: nil) { e in
            if fail { throw APIError.offline }
            sent.append(e.id)
        }
        box.add(entry("a"))
        box.add(entry("b"))
        let done = await box.flush(workspace: "ws")
        XCTAssertFalse(done)
        XCTAssertEqual(box.waiting.map(\.id), ["a", "b"])
        XCTAssertEqual(box.waiting.first?.attempts, 1)
        fail = false
        _ = await box.flush(workspace: "ws")
        XCTAssertEqual(sent, ["a", "b"])
        XCTAssertTrue(box.waiting.isEmpty)
    }

    func testServerErrorKeepsTheEntry() async {
        let box = Outbox(file: nil) { _ in throw APIError.unavailable }
        box.add(entry("a"))
        _ = await box.flush(workspace: "ws")
        XCTAssertEqual(box.waiting.map(\.id), ["a"])
    }

    func testRefusalDropsOnlyThatEntry() async {
        var refused: [String] = []
        var sent: [String] = []
        let box = Outbox(file: nil) { e in
            if e.id == "a" { throw APIError.refused("gone", code: nil) }
            sent.append(e.id)
        }
        box.onRefused = { e, message in refused.append("\(e.id):\(message)") }
        box.add(entry("a"))
        box.add(entry("b"))
        _ = await box.flush(workspace: "ws")
        XCTAssertEqual(refused, ["a:gone"])
        XCTAssertEqual(sent, ["b"])
        XCTAssertFalse(box.entries.contains { $0.id == "a" })
    }

    func testKeptOnDisk() async {
        let box = Outbox(file: file) { _ in throw APIError.offline }
        box.add(entry("a"))
        let again = Outbox(file: file) { _ in }
        XCTAssertEqual(again.waiting.map(\.id), ["a"])
        XCTAssertEqual(again.waiting.first?.patch, ["inbox_state": .string("done")])
        try? FileManager.default.removeItem(at: file)
    }

    func testPatchShowsOverTheRowUntilReadSyncHasIt() async {
        let box = Outbox(file: nil) { _ in }
        box.add(entry("a", patch: ["inbox_state": .string("done"), "unread": .bool(false)]))
        let open: [String: Row] = ["c1": ["id": .string("c1"), "inbox_state": .string("open"), "unread": .string("true")]]
        // Waiting: shown.
        XCTAssertEqual(box.apply(table: "calls", to: open)["c1"]?["inbox_state"], .string("done"))
        _ = await box.flush(workspace: "ws")
        // Sent, read sync not back yet: still shown.
        XCTAssertEqual(box.apply(table: "calls", to: open)["c1"]?["inbox_state"], .string("done"))
        // Read sync has it (as text): the entry goes.
        let synced: [String: Row] = ["c1": ["id": .string("c1"), "inbox_state": .string("done"), "unread": .string("false")]]
        _ = box.apply(table: "calls", to: synced)
        XCTAssertTrue(box.entries.isEmpty)
    }

    func testSentChangeGoesAfterTheSettleTime() async {
        let box = Outbox(file: nil) { _ in }
        box.add(entry("a"))
        _ = await box.flush(workspace: "ws")
        let open: [String: Row] = ["c1": ["id": .string("c1"), "inbox_state": .string("open")]]
        let later = Date().addingTimeInterval(Outbox.settleTime + 1)
        XCTAssertEqual(box.apply(table: "calls", to: open, now: later)["c1"]?["inbox_state"], .string("open"))
        XCTAssertTrue(box.entries.isEmpty)
    }

    func testSameValues() {
        XCTAssertTrue(Outbox.same(.string("true"), .bool(true)))
        XCTAssertTrue(Outbox.same(nil, .null))
        XCTAssertFalse(Outbox.same(.string("x"), .null))
        XCTAssertTrue(Outbox.same(.string("2026-12-04 16:00:00+00"), .string("2026-12-04T16:00:00.000Z")))
        XCTAssertTrue(Outbox.same(.string("134"), .number(134)))
    }
}
