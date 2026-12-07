import SwiftUI
import XCTest
@testable import Linedesk

/// J and K through the list, where they go once a call has left it, and how a key reads in the command menu.
final class KeyNavTests: XCTestCase {
    private let ids = ["a", "b", "c"]

    func testStep() {
        XCTAssertEqual(KeyNav.step(from: "a", in: ids, by: 1), "b")
        XCTAssertEqual(KeyNav.step(from: "b", in: ids, by: -1), "a")
        XCTAssertNil(KeyNav.step(from: "c", in: ids, by: 1))
        XCTAssertNil(KeyNav.step(from: "a", in: ids, by: -1))
    }

    func testStepFromNothing() {
        XCTAssertEqual(KeyNav.step(from: nil, in: ids, by: 1), "a")
        XCTAssertEqual(KeyNav.step(from: nil, in: ids, by: -1), "c")
        XCTAssertEqual(KeyNav.step(from: "gone", in: ids, by: 1), "a")
        XCTAssertNil(KeyNav.step(from: nil, in: [], by: 1))
    }

    func testBaseKeepsTheOldListOnceTheCallLeft() {
        // b was marked done: J goes on to c from where b was.
        XCTAssertEqual(KeyNav.base(live: ["a", "c"], snapshot: ids, current: "b"), ids)
        XCTAssertEqual(KeyNav.base(live: ["a", "c"], snapshot: ids, current: "a"), ["a", "c"])
        XCTAssertEqual(KeyNav.base(live: ["a", "c"], snapshot: ids, current: nil), ["a", "c"])
        XCTAssertEqual(KeyNav.base(live: ["a"], snapshot: [], current: "x"), ["a"])
    }

    func testAfterRemoving() {
        XCTAssertEqual(KeyNav.after(removing: "a", from: ids), "b")
        XCTAssertEqual(KeyNav.after(removing: "c", from: ids), "b")
        XCTAssertNil(KeyNav.after(removing: "a", from: ["a"]))
        XCTAssertNil(KeyNav.after(removing: "x", from: ids))
    }

    func testHint() {
        XCTAssertEqual(KeyHint.text("j", []), "J")
        XCTAssertEqual(KeyHint.text("k", .command), "⌘K")
        XCTAssertEqual(KeyHint.text("f", [.shift, .command]), "⇧⌘F")
        XCTAssertEqual(KeyHint.text("#", []), "#")
        XCTAssertEqual(KeyHint.text(KeyEquivalent.return.character, []), "↩")
        XCTAssertEqual(KeyHint.text(KeyEquivalent.escape.character, []), "⎋")
    }

    func testViewKeysMatchTheWeb() {
        XCTAssertEqual(InboxView.byKey, [.all, .you, .ai, .spam, .reminders, .done])
    }
}
