import UIKit
import XCTest

/// Signs in against the demo server inside the app (`-stubServer`), opens a call, scrolls to its details, ticks a next
/// step, opens More, steps to the next one, and takes the screenshots of inbox, call, its details, its More menu,
/// contacts, settings and insights. With SCREENSHOT_DIR set (TEST_RUNNER_SCREENSHOT_DIR for xcodebuild) they are also
/// written there as PNG files.
final class AppUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testSignInAndOpenACall() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "the phone layout")
        let app = signIn()

        // The inbox, with All and the live call on top.
        let sarah = app.buttons["call-call_sarah"]
        XCTAssertTrue(sarah.waitForExistence(timeout: 20))
        XCTAssertTrue(app.staticTexts["All"].exists)
        sleep(1)
        shoot(app, "inbox")

        // The live call: Listen and Take over on the call page (the demo server cannot join a real room).
        app.buttons["call-call_live"].tap()
        XCTAssertTrue(app.buttons["listen"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["takeOver"].firstMatch.exists)
        sleep(1)
        shoot(app, "live")
        goBack(app)
        XCTAssertTrue(sarah.waitForExistence(timeout: 5))

        sarah.tap()
        XCTAssertTrue(app.descendants(matching: .any)["callPage"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Water heater leaking in the basement"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["callBack"].exists)
        sleep(1)
        shoot(app, "call")

        // Further down: the caller with "From this call · Keep" for the email, and the text Maya sent.
        let page = app.descendants(matching: .any)["callPage"].firstMatch
        page.swipeUp()
        XCTAssertTrue(app.buttons["openContact"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["keep-email"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["sentText"].exists)
        sleep(1)
        shoot(app, "call-details")
        page.swipeDown()
        page.swipeDown()
        XCTAssertTrue(app.buttons["step-0"].waitForExistence(timeout: 5))

        // Next steps tick off; the call has someone (Jenna), and More holds Assign, Mark urgent, Block and Delete.
        XCTAssertTrue(app.buttons["assignee"].exists)
        let step = app.buttons["step-0"]
        XCTAssertTrue(step.exists)
        XCTAssertFalse(step.isSelected)
        step.tap()
        expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: step)
        waitForExpectations(timeout: 5)
        app.buttons["more"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Delete call"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Assign"].exists)
        XCTAssertTrue(app.buttons["Not urgent"].exists)
        XCTAssertTrue(app.buttons["Block number"].exists)
        sleep(1)
        shoot(app, "call-more")
        // A tap on the summary closes the menu without choosing anything.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)).tap()
        XCTAssertTrue(app.buttons["Delete call"].waitForNonExistence(timeout: 5))

        // Down steps to the next call of All.
        let position = app.staticTexts["2 of 7"]
        XCTAssertTrue(position.exists)
        app.buttons["Next call"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["3 of 7"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Question about invoice #1042"].waitForExistence(timeout: 5))
        goBack(app)
        XCTAssertTrue(sarah.waitForExistence(timeout: 5))

        // On the closed iPhone Duo the tabs sit in the strip at the side, which UI tests cannot reach.
        try XCTSkipUnless(app.tabBars.buttons["Contacts"].exists, "the tabs are in the iPhone Duo's side strip")
        app.tabBars.buttons["Contacts"].tap()
        XCTAssertTrue(app.staticTexts["David Chen"].waitForExistence(timeout: 10))
        sleep(1)
        shoot(app, "contacts")

        app.tabBars.buttons["Settings"].tap()
        XCTAssertTrue(app.buttons["profile"].waitForExistence(timeout: 10))
        sleep(1)
        shoot(app, "settings")

        // The member's own notification choices, under the push switch.
        let setupEmails = app.switches["setupEmails"]
        XCTAssertTrue(setupEmails.waitForExistence(timeout: 10))
        for _ in 0..<4 where !setupEmails.isHittable { app.collectionViews.firstMatch.swipeUp(velocity: .slow) }
        sleep(1)
        shoot(app, "settings-notifications")
        for _ in 0..<4 where !app.buttons["insights"].isHittable { app.collectionViews.firstMatch.swipeDown() }

        // Insights: the demo business's last 30 days, then how calls ended and when people call.
        app.buttons["insights"].firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any)["insightsSummary"].waitForExistence(timeout: 10))
        sleep(1)
        shoot(app, "insights")
        app.swipeUp()
        sleep(1)
        shoot(app, "insights-more")
        app.swipeUp()
        sleep(1)
        shoot(app, "insights-busy")
    }

    /// Back: the navigation bar's button, or on the closed iPhone Duo (its buttons sit in the strip at the side) a swipe.
    @MainActor
    private func goBack(_ app: XCUIApplication) {
        let inBar = app.navigationBars.buttons.element(boundBy: 0)
        if inBar.exists {
            inBar.tap()
        } else {
            // The strip's buttons are not in the tree: the edge swipe goes back just the same.
            let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
            edge.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
        }
    }

    /// Starts the app on the demo server and signs in with an email code.
    @MainActor
    private func signIn() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-stubServer", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()

        let email = app.textFields["email"]
        XCTAssertTrue(email.waitForExistence(timeout: 20))
        email.tap()
        email.typeText("mike@brightwaterplumbing.com")
        app.buttons["continue"].tap()

        let code = app.textFields["code"]
        XCTAssertTrue(code.waitForExistence(timeout: 10))
        code.tap()
        code.typeText("123456")
        app.buttons["signIn"].tap()
        return app
    }

    /// Sign-in: the providers with their marks, and the server choice (Linedesk Cloud or self-hosted).
    @MainActor
    func testSignInScreen() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-stubServer", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let device = UIDevice.current.userInterfaceIdiom == .pad ? "ipad-" : ""
        XCTAssertTrue(app.buttons["provider-google"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["provider-apple"].exists)
        sleep(1)
        shoot(app, device + "signin")

        app.buttons["server"].tap()
        XCTAssertTrue(app.buttons["serverDone"].waitForExistence(timeout: 5))
        app.buttons["Self-hosted"].firstMatch.tap()
        let address = app.textFields["serverAddress"]
        XCTAssertTrue(address.waitForExistence(timeout: 5))
        address.tap()
        address.typeText("linedesk.example.com")
        sleep(1)
        shoot(app, device + "server")
        app.buttons["Cancel"].firstMatch.tap()
        XCTAssertTrue(app.buttons["provider-google"].waitForExistence(timeout: 5))
    }

    /// A wide screen: the list on the left, the open call on the right, the tab bar kept; J with a keyboard, Select.
    @MainActor
    func testWideScreen() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "a wide screen")
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = signIn()
        let sarah = app.buttons["call-call_sarah"]
        XCTAssertTrue(sarah.waitForExistence(timeout: 20))
        sarah.tap()
        XCTAssertTrue(app.staticTexts["Water heater leaking in the basement"].waitForExistence(timeout: 10))
        XCTAssertTrue(sarah.exists)
        // The caller in the column at the right, with the call's email to keep.
        XCTAssertTrue(app.descendants(matching: .any)["contactColumn"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["keep-email"].exists)
        sleep(1)
        shoot(app, "ipad")

        // A hardware keyboard: J moves to the next call, and the call on the right follows.
        let page = app.descendants(matching: .any)["callPage"]
        XCTAssertTrue(app.staticTexts["2 of 7"].exists)
        app.typeKey("j", modifierFlags: [])
        XCTAssertTrue(app.staticTexts["3 of 7"].waitForExistence(timeout: 5))
        XCTAssertTrue(page.staticTexts["Question about invoice #1042"].waitForExistence(timeout: 5))
        XCTAssertFalse(page.staticTexts["Water heater leaking in the basement"].exists)

        // Select: two calls picked, the bar at the bottom counts them; Done leaves it.
        tapSelect(app, "Select")
        XCTAssertTrue(sarah.waitForExistence(timeout: 5))
        sarah.tap()
        app.buttons["call-call_david"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["2 selected"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["bulkDone"].firstMatch.isEnabled)
        sleep(1)
        shoot(app, "ipad-select")
        tapSelect(app, "Done")
        XCTAssertTrue(app.navigationBars["2 selected"].waitForNonExistence(timeout: 5))

        // Contacts: the list on the left, the open contact on the right.
        app.buttons["Contacts"].firstMatch.tap()
        let david = app.staticTexts["David Chen"].firstMatch
        XCTAssertTrue(david.waitForExistence(timeout: 10))
        david.tap()
        sleep(1)
        shoot(app, "ipad-contacts")

        app.buttons["Settings"].firstMatch.tap()
        XCTAssertTrue(app.buttons["profile"].waitForExistence(timeout: 10))
        sleep(1)
        shoot(app, "ipad-settings")

        app.buttons["insights"].firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any)["insightsSummary"].waitForExistence(timeout: 10))
        sleep(1)
        shoot(app, "ipad-insights")
    }

    /// Select (Done while selecting) in the list's toolbar; in a narrow sidebar it sits in the toolbar's overflow
    /// menu, whose item has the label but not the identifier.
    @MainActor
    private func tapSelect(_ app: XCUIApplication, _ label: String) {
        let select = app.buttons["select"].firstMatch
        if select.exists {
            select.tap()
            return
        }
        app.buttons["TopOverflowBarButtonItem"].firstMatch.tap()
        let item = app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        item.tap()
    }

    @MainActor
    private func shoot(_ app: XCUIApplication, _ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["SCREENSHOT_DIR"], !dir.isEmpty {
            try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
            // A landscape screenshot comes with the portrait pixels: turned a quarter to the left, it is upright.
            let image = shot.image
            let sideways = XCUIDevice.shared.orientation.isLandscape && image.size.width < image.size.height
            let size = sideways ? CGSize(width: image.size.height, height: image.size.width) : image.size
            let format = UIGraphicsImageRendererFormat()
            format.scale = image.scale
            let upright = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
                if sideways {
                    context.cgContext.translateBy(x: 0, y: image.size.width)
                    context.cgContext.rotate(by: -.pi / 2)
                }
                image.draw(at: .zero)
            }
            try? upright.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }
}
