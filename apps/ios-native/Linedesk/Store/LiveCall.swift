import AVFoundation
import Foundation
import LiveKit
import Observation

/// Listening in to a live call and taking it over (`call.listen`, `call.takeOver`), as the web app does
/// (apps/web/src/call/liveSession.ts): the API signs a short-lived LiveKit token for the call's room. Listening can
/// only hear. Taking over joins with the microphone off and turns it on once the assistant has told the caller and
/// left the conversation (it says so in the `linedesk.handOff` attribute on itself). One session for the whole app,
/// so moving to another screen keeps the audio.
@MainActor
@Observable
final class LiveCall {
    enum Phase: Equatable { case idle, joining, listening, handingOff, talking }

    private(set) var callId: String?
    private(set) var phase: Phase = .idle
    private(set) var muted = false
    var problem: String?

    private var room: Room?
    /// Bumped by every start and stop, so a late answer of an abandoned attempt is ignored.
    private var attempt = 0
    private var watcher: Task<Void, Never>?

    /// The attribute of packages/actions/src/live-call.ts (HAND_OFF_ATTRIBUTE): `<sid>:ready` or `<sid>:refused`.
    private static let handOffAttribute = "linedesk.handOff"
    private static let joinTimeout: UInt64 = 15
    private static let handOffTimeout = 20.0

    func isOn(_ call: Call) -> Bool { callId == call.id && phase != .idle }

    func listen(_ call: Call, api: APIClient) async {
        attempt += 1
        let mine = attempt
        await drop()
        start(call)
        do {
            let next = try await join("call.listen", call, api: api)
            guard mine == attempt else { return await next.disconnect() }
            room = next
            phase = .listening
            watch(next)
        } catch {
            fail(error, mine)
        }
    }

    /// The microphone first (a refusal costs nothing), then the token, then the hand-over.
    func takeOver(_ call: Call, api: APIClient) async {
        attempt += 1
        let mine = attempt
        start(call)
        do {
            guard await AVAudioApplication.requestRecordPermission() else { throw Problem(L("live.micBlocked")) }
            // Keeps hearing the call until the take-over joins.
            let next = try await join("call.takeOver", call, api: api, before: { await self.drop() })
            guard mine == attempt else { return await next.disconnect() }
            room = next
            phase = .handingOff
            watch(next)
            switch try await handOff(next) {
            case "ready":
                guard mine == attempt else { return }
                _ = try await next.localParticipant.setMicrophone(enabled: true)
                phase = .talking
            default:
                throw Problem(L("live.refused"))
            }
        } catch {
            fail(error, mine)
        }
    }

    /// Stops listening, or hangs up after taking over (which ends the call for the caller too).
    func leave() async {
        attempt += 1
        await drop()
        callId = nil
        phase = .idle
        muted = false
        problem = nil
    }

    func toggleMute() {
        guard phase == .talking, let room else { return }
        muted.toggle()
        let on = !muted
        Task { _ = try? await room.localParticipant.setMicrophone(enabled: on) }
    }

    // MARK: -

    private struct Problem: LocalizedError {
        let text: String
        init(_ text: String) { self.text = text }
        var errorDescription: String? { text }
    }

    private func start(_ call: Call) {
        callId = call.id
        phase = .joining
        problem = nil
        muted = false
    }

    private func join(
        _ action: String, _ call: Call, api: APIClient, before: (() async -> Void)? = nil
    ) async throws -> Room {
        let answer: JSONValue?
        do {
            answer = try await withTimeout(Self.joinTimeout) {
                try await api.action(action, ["callId": .string(call.id)])
            }
        } catch APIError.refused(let message, _) {
            throw Problem(Self.joinErrorText(message ?? ""))
        }
        guard let url = answer?["url"]?.stringValue, let token = answer?["token"]?.stringValue else {
            throw Problem(L("live.joinFailed"))
        }
        await before?()
        let next = Room()
        do {
            try await withTimeout(Self.joinTimeout) { try await next.connect(url: url, token: token) }
        } catch {
            await next.disconnect()
            throw error
        }
        return next
    }

    /// Waits until the assistant has handed the call over (`ready`) or could not (`refused`).
    private func handOff(_ room: Room) async throws -> String {
        let deadline = Date().addingTimeInterval(Self.handOffTimeout)
        while Date() < deadline {
            let own = room.localParticipant.sid?.stringValue ?? ""
            for participant in room.remoteParticipants.values {
                let parts = (participant.attributes[Self.handOffAttribute] ?? "").split(separator: ":").map(String.init)
                if parts.count == 2, parts[0] == own, parts[1] == "ready" || parts[1] == "refused" { return parts[1] }
            }
            if room.connectionState == .disconnected { throw Problem(L("live.refused")) }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        throw Problem(L("live.handOffTimeout"))
    }

    /// The call ended (the room closed) or the connection is gone for good: back to idle.
    private func watch(_ room: Room) {
        watcher?.cancel()
        watcher = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard let self, self.room === room else { return }
                if room.connectionState == .disconnected {
                    self.room = nil
                    if self.phase == .handingOff { self.problem = L("live.refused") }
                    self.phase = .idle
                    self.callId = nil
                    return
                }
            }
        }
    }

    private func drop() async {
        watcher?.cancel()
        watcher = nil
        let current = room
        room = nil
        await current?.disconnect()
    }

    private func fail(_ error: Error, _ mine: Int) {
        guard mine == attempt else { return }
        Task { await drop() }
        phase = .idle
        problem = error is TimedOut ? L("live.unreachable") : (error as? LocalizedError)?.errorDescription
            ?? L("live.joinFailedShort")
    }

    /// The server's refusal in plain words; LiveKit and other internals stay out (as joinErrorText on the web).
    static func joinErrorText(_ error: String) -> String {
        let lower = error.lowercased()
        if lower.contains("not set up") || lower.contains("not configured") { return L("live.notSetUp") }
        if lower.contains("ended") || lower.contains("not found") { return L("live.ended") }
        if ["already took", "putting this call through", "signed-in member", "member of the workspace"]
            .contains(where: lower.contains) { return error }
        return L("live.joinFailed")
    }
}

struct TimedOut: Error {}

/// Runs `work`, or throws `TimedOut` after `seconds`.
@MainActor
func withTimeout<T: Sendable>(_ seconds: UInt64, _ work: @escaping @Sendable () async throws -> T) async throws -> T {
    try await withThrowingTaskGroup(of: T.self) { group in
        group.addTask { try await work() }
        group.addTask {
            try await Task.sleep(nanoseconds: seconds * 1_000_000_000)
            throw TimedOut()
        }
        defer { group.cancelAll() }
        guard let first = try await group.next() else { throw TimedOut() }
        return first
    }
}
