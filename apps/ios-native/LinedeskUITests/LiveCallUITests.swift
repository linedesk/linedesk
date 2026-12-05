import XCTest

/// Listen and Take over on a real live call of a real server (LIN-907). Runs only by hand (the workflow "iPhone app:
/// live call test", ios-native-live.yml), with LIVE_TEST_EMAIL and LIVE_TEST_PASSWORD of an account that belongs to a
/// workspace where a call is started while the test waits; LIVE_TEST_WORKSPACE is the name of that workspace. Without
/// them (every other run) it is skipped. Screenshots go to SCREENSHOT_DIR as in AppUITests.
final class LiveCallUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testListenAndTakeOver() throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["LIVE_TEST_EMAIL"], !email.isEmpty, let password = env["LIVE_TEST_PASSWORD"], !password.isEmpty
        else { throw XCTSkip("no live test account") }
        let workspace = env["LIVE_TEST_WORKSPACE"] ?? ""
        let waitSeconds = Double(env["LIVE_TEST_WAIT"] ?? "") ?? 600

        // The microphone prompt of Take over, when simctl could not grant it before.
        addUIInterruptionMonitor(withDescription: "microphone") { alert in
            for label in ["Allow", "OK"] where alert.buttons[label].exists {
                alert.buttons[label].tap()
                return true
            }
            return false
        }

        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()

        // Email, then the password (the server may first send a code; "Use a password" skips it).
        let field = app.textFields["email"]
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        field.tap()
        field.typeText(email)
        app.buttons["continue"].tap()
        let secure = app.secureTextFields.firstMatch
        if !secure.waitForExistence(timeout: 10) {
            let usePassword = app.buttons["Use a password"]
            XCTAssertTrue(usePassword.waitForExistence(timeout: 15), "no password sign-in")
            usePassword.tap()
            XCTAssertTrue(secure.waitForExistence(timeout: 10))
        }
        secure.tap()
        secure.typeText(password)
        app.buttons["Sign in"].firstMatch.tap()
        XCTAssertTrue(app.tabBars.buttons["Settings"].waitForExistence(timeout: 60), "not signed in")
        shoot(app, "live-1-signed-in")

        // The workspace with the call.
        if !workspace.isEmpty {
            app.tabBars.buttons["Settings"].tap()
            // The open workspace: plain text with one workspace, the value of the "Workspace" picker with several.
            let name = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label == %@ OR value == %@ OR label == %@", workspace, workspace,
                                      "Workspace, \(workspace)"))
                .firstMatch
            let picker = app.buttons.matching(NSPredicate(format: "label == 'Workspace' OR label BEGINSWITH 'Workspace,'"))
                .firstMatch
            let shows = { name.exists }
            let ready = expectation(for: NSPredicate { _, _ in name.exists || picker.exists }, evaluatedWith: nil)
            wait(for: [ready], timeout: 20)
            if !shows() {
                if !picker.exists { print("LIVE_TEST: settings screen\n\(app.debugDescription)") }
                XCTAssertTrue(picker.exists, "no workspace picker, and \(workspace) is not the open workspace")
                picker.tap()
                // The menu item: a button or a menu item, depending on the iOS version.
                let item = app.descendants(matching: .any)
                    .matching(NSPredicate(format: "label == %@ AND (elementType == %lu OR elementType == %lu)", workspace,
                                          XCUIElement.ElementType.button.rawValue,
                                          XCUIElement.ElementType.menuItem.rawValue))
                    .firstMatch
                XCTAssertTrue(item.waitForExistence(timeout: 10), "workspace \(workspace) not in the menu")
                item.tap()
                let switched = expectation(for: NSPredicate { _, _ in shows() }, evaluatedWith: nil)
                wait(for: [switched], timeout: 30)
            }
            shoot(app, "live-2-workspace")
            app.tabBars.buttons["Inbox"].tap()
        }

        // The live call bar, once the call is running (it is started while the test waits).
        print("LIVE_TEST: waiting for the live call bar")
        let bar = app.descendants(matching: .any)["liveCallBar"].firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: waitSeconds), "no live call")
        print("LIVE_TEST: live call bar is there")
        sleep(2)
        shoot(app, "live-3-bar")

        // The call page: Listen.
        bar.tap()
        let listen = app.buttons["listen"].firstMatch
        XCTAssertTrue(listen.waitForExistence(timeout: 15))
        listen.tap()
        let listening = app.staticTexts["Listening. The caller can't hear you."]
        let heard = listening.waitForExistence(timeout: 30)
        sleep(10)
        shoot(app, "live-4-listening")
        XCTAssertTrue(heard, "not listening")

        // Take over: the assistant hands the caller over, then the member talks.
        let takeOver = app.buttons["takeOver"].firstMatch.exists ? app.buttons["takeOver"].firstMatch : app.buttons["Take over"].firstMatch
        XCTAssertTrue(takeOver.waitForExistence(timeout: 10))
        takeOver.tap()
        // A tap on the status bar lets the interruption monitor answer the microphone prompt.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.01)).tap()
        sleep(3)
        shoot(app, "live-5-handing-off")
        let talking = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH \"You're on the call\"")).firstMatch
        let onCall = talking.waitForExistence(timeout: 40)
        sleep(5)
        shoot(app, "live-6-on-call")

        let hangUp = app.buttons["Hang up"].firstMatch
        if hangUp.exists { hangUp.tap() }
        sleep(5)
        shoot(app, "live-7-after")
        XCTAssertTrue(onCall, "not on the call after Take over")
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
            try? shot.pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }
}
