import XCTest

/// Walks through the Linedesk app the way App Review asked (guideline 2.1): launch, sign in, the inbox, a call,
/// swipe actions, the other tabs, and the account deletion screen. The workflow records the simulator's screen.
final class DemoVideoUITests: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "ai.linedesk.app")

  func pause(_ s: Double = 1.5) { Thread.sleep(forTimeInterval: s) }

  /// The first element whose label contains `text`, in the app's web view or native UI.
  func el(_ text: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
  }

  func tap(_ text: String, timeout: Double = 20) {
    let e = el(text)
    XCTAssertTrue(e.waitForExistence(timeout: timeout), "not found: \(text)")
    e.tap()
    pause()
  }

  func field(_ label: String) -> XCUIElement {
    let field = app.descendants(matching: .any).matching(NSPredicate(format: "(elementType == %d OR elementType == %d) AND label CONTAINS[c] %@",
      XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.secureTextField.rawValue, label)).firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 20), "no field: \(label)")
    return field
  }

  func typeInto(_ label: String, _ value: String) {
    let f = field(label)
    f.tap()
    f.typeText(value)
    pause(0.8)
  }

  /// Pastes the Simulator's pasteboard (the workflow put the password there) into a field through its edit menu, so
  /// the value is never typed character by character: not in the test log, not in the video.
  func pasteInto(_ label: String) {
    let f = field(label)
    f.tap()
    pause(0.5)
    let paste = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Paste")).firstMatch
    f.press(forDuration: 1.0)
    if !paste.waitForExistence(timeout: 3) { f.tap() } // a second tap on the caret also opens the edit menu
    XCTAssertTrue(paste.waitForExistence(timeout: 5), "no Paste menu")
    paste.tap()
    pause(0.8)
  }

  func shot(_ name: String) {
    let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
  }

  func testDemo() throws {
    let email = ProcessInfo.processInfo.environment["DEMO_EMAIL"] ?? ""
    addUIInterruptionMonitor(withDescription: "alerts") { alert in
      for label in ["Allow Paste", "Allow", "Erlauben", "OK"] where alert.buttons[label].exists { alert.buttons[label].tap(); return true }
      return false
    }
    app.launch()
    pause(4)
    shot("1-launch")

    // Sign in with the review account (email and password).
    if el("Show other options").waitForExistence(timeout: 30) { tap("Show other options") }
    tap("Continue with password")
    typeInto("Email", email)
    pasteInto("Password")
    tap("Sign in")
    pause(5)
    app.tap() // lets the interruption monitor handle a permission alert
    if el("Not now").waitForExistence(timeout: 8) { tap("Not now") }
    shot("2-inbox")

    // The inbox: open a call, read it, go back.
    // The row's visible summary line (the row itself is an accessibility label only, not hittable).
    let row = app.staticTexts.matching(NSPredicate(format: "label == %@", "Needs someone today")).firstMatch
    XCTAssertTrue(row.waitForExistence(timeout: 20), "no call row")
    row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    pause(1.5)
    // Until the one-tap fix is live, iOS takes the first tap as a hover: tap again if the call did not open.
    if !el("Call Sarah").waitForExistence(timeout: 2) { row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    pause(2)
    XCTAssertTrue(el("Call Sarah").waitForExistence(timeout: 10), "call did not open")
    pause(2)
    app.swipeUp(); pause(1.5); app.swipeDown(); pause(1)
    shot("3-call")
    tap("Back to calls")
    pause(2)

    // Swipe a call to the left: Remind and Done.
    let call = app.otherElements.matching(NSPredicate(format: "label CONTAINS[c] %@", "Daniel")).firstMatch
    let daniel = app.staticTexts.matching(NSPredicate(format: "label == %@", "Wants an appointment next week")).firstMatch
    if daniel.waitForExistence(timeout: 10) {
      let start = daniel.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))
      start.press(forDuration: 0.05, thenDragTo: daniel.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5)))
    } else if call.exists { call.swipeLeft() }
    pause(2)
    shot("4-swipe")
    if el("Done").exists { tap("Done") }
    pause(2)

    // The other tabs.
    tap("Contacts"); pause(2); shot("5-contacts")
    tap("Insights"); pause(2); shot("6-insights")
    tap("Settings"); pause(2); shot("7-settings")
    if el("Assistant").exists { tap("Assistant"); pause(2); tap("Settings") }

    // Account deletion: show it, do not delete.
    tap("Profile"); pause(2)
    app.swipeUp(); pause(1); app.swipeUp(); pause(1)
    if el("Delete account").waitForExistence(timeout: 10) { tap("Delete account") }
    pause(3)
    shot("8-delete-account")
    pause(2)
  }
}
