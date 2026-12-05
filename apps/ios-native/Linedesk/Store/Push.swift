import Foundation
import UIKit
import UserNotifications

/// Push notifications for new calls (APNs; apps/api/src/native-push.ts sends them). The phone's device token is
/// registered with the `push.registerDevice` action, as the app it replaces does (apps/web/src/native/mobile/push.ts),
/// and a tap on a notification opens its call (`callId` in the payload).
@MainActor
final class Push: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Push()

    /// The token this phone registered last: its endpoint on the server is `apns:<token>`.
    private let tokenKey = "linedesk.pushToken"
    private var waiting: CheckedContinuation<String, Error>?
    /// Where a tapped notification's call goes.
    var openCall: ((String) -> Void)?
    /// A call tapped before the app was ready to show it.
    private var tapped: String?

    var token: String? {
        get { UserDefaults.standard.string(forKey: tokenKey) }
        set { UserDefaults.standard.set(newValue, forKey: tokenKey) }
    }

    func setUp() {
        UNUserNotificationCenter.current().delegate = self
    }

    func status() async -> UNAuthorizationStatus {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }

    /// Asks once (the phone's own dialog), gets the token from Apple and registers it. False when the person said no.
    func enable(api: APIClient) async throws -> Bool {
        let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        guard granted else { return false }
        let token = try await deviceToken()
        try await api.action("push.registerDevice", ["platform": .string("ios"), "token": .string(token)])
        self.token = token
        return true
    }

    /// At a start or after a workspace switch: registers again when the phone allows it (never asks).
    func registerAgain(api: APIClient) async {
        guard token != nil, await status() == .authorized, let token = try? await deviceToken() else { return }
        _ = try? await api.action("push.registerDevice", ["platform": .string("ios"), "token": .string(token)])
        self.token = token
    }

    /// Turned off here: no more pushes for this workspace on this phone.
    func disable(api: APIClient) async throws {
        guard let token else { return }
        try await api.action("push.unsubscribe", ["endpoint": .string("apns:\(token.lowercased())")])
        self.token = nil
    }

    /// At sign-out: the server forgets this phone in every workspace, then Apple does.
    func forget(api: APIClient) async {
        if let token {
            _ = try? await api.action(
                "push.unsubscribe", ["endpoint": .string("apns:\(token.lowercased())"), "everywhere": .bool(true)])
        }
        token = nil
        UIApplication.shared.unregisterForRemoteNotifications()
    }

    private func deviceToken() async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            waiting?.resume(throwing: CancellationError())
            waiting = continuation
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func registered(_ data: Data) {
        waiting?.resume(returning: data.map { String(format: "%02x", $0) }.joined())
        waiting = nil
    }

    func failed(_ error: Error) {
        waiting?.resume(throwing: error)
        waiting = nil
    }

    /// The app is ready to open calls: a notification tapped at launch opens now.
    func ready(open: @escaping (String) -> Void) {
        openCall = open
        if let tapped {
            self.tapped = nil
            open(tapped)
        }
    }

    // A notification while the app is open: shown as a banner too (the inbox updates by itself).
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
    ) async {
        guard let callId = response.notification.request.content.userInfo["callId"] as? String else { return }
        await MainActor.run {
            if let openCall { openCall(callId) } else { tapped = callId }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        MainActor.assumeIsolated { Push.shared.setUp() }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        MainActor.assumeIsolated { Push.shared.registered(token) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        MainActor.assumeIsolated { Push.shared.failed(error) }
    }
}
