import Foundation
import Observation

/// Everything the app shows, kept up to date from the server: the signed-in person, their workspace, and the synced
/// tables (calls, contacts, transcripts, bookings, texts sent, assistants, members). Reads come through read sync; writes
/// go only through the action registry (`CallActions`), applied here first so the screen shows them at once (core rules 1-3).
@MainActor
@Observable
final class Store {
    /// `offline`: signed in, but the server could not be reached at launch and nothing is known yet to show.
    enum Phase: Equatable { case starting, signedOut, noWorkspace, offline, ready }

    let api: APIClient
    let auth: Auth
    private(set) var phase: Phase = .starting
    private(set) var user: SessionUser?
    private(set) var me: Me?

    private(set) var calls: [Call] = []
    private(set) var contacts: [String: Contact] = [:]
    private(set) var segments: [String: [Segment]] = [:]
    private(set) var bookings: [Booking] = []
    /// The texts the assistant sent callers, oldest first.
    private(set) var texts: [TextMessage] = []
    /// Assistant names by id; the first is the workspace's main assistant.
    private(set) var assistants: [String: String] = [:]
    private var mainAssistant: String?
    /// The workspace's members by name, disabled ones too (calls they had still name them).
    private(set) var members: [Member] = []
    /// The first full read of the calls is in (the inbox shows a spinner until then).
    private(set) var loaded = false
    /// A refused action, said in the reader's words; the screen shows it once.
    var notice: String?
    /// A call a tapped notification or link asks to open.
    var openCallId: String?
    /// The last change that can be taken back (a deleted call); the screen offers Undo for a few seconds.
    var undoOffer: UndoOffer?

    private let streams: [ShapeStream]
    private var liveTasks: [Task<Void, Never>] = []
    /// This phone's changes, shown at once and sent when the server can be reached (`Outbox`).
    let outbox: Outbox
    /// Listening in or talking on a live call (`LiveCall`), one for the whole app.
    let live = LiveCall()

    init(api: APIClient, outboxFile: URL? = Outbox.defaultFile) {
        self.api = api
        auth = Auth(api: api)
        streams = ["calls", "contacts", "assistants", "bookings", "transcript_segments", "workspace_members",
                   "text_messages"]
            .map { ShapeStream(table: $0) }
        outbox = Outbox(file: outboxFile) { entry in
            _ = try await api.action(entry.action, entry.input, key: entry.id)
        }
        outbox.onChange = { [weak self] in self?.showOwnChanges() }
        outbox.onRefused = { [weak self] _, message in self?.notice = message }
    }

    var workspaceName: String { me?.workspace?.name ?? "" }
    var canWrite: Bool { me?.permissions.contains("call:write") ?? false }

    /// The assistant's name for "Handled by Maya"; the workspace's first assistant.
    var assistantName: String { mainAssistant.flatMap { assistants[$0] } ?? L("assistant.defaultName") }

    func assistantName(of call: Call) -> String {
        call.assistantId.flatMap { assistants[$0] } ?? assistantName
    }

    func contact(of call: Call) -> Contact? { call.contactId.flatMap { contacts[$0] } }

    func call(_ id: String) -> Call? { calls.first { $0.id == id } }

    /// The signed-in member's user id.
    var myId: String? { me?.actorId }

    /// The calls of an inbox view, as the list shows them.
    func list(_ view: InboxView) -> [Call] { Inbox.list(calls, view, me: myId) }

    /// The members a call can be assigned to: not disabled; you first, then the team by name
    /// (apps/web/src/inbox/assign.ts).
    var assignableMembers: [Member] {
        let open = members.filter { !$0.disabled }
        return open.filter { $0.userId == myId } + open.filter { $0.userId != myId }
    }

    /// Assigning exists only once the workspace has a second member: alone there is nobody to hand a call to, so every
    /// assign control and view is hidden (apps/web/src/team/members.ts useCanAssign).
    var canAssign: Bool { members.filter { !$0.disabled }.count > 1 }

    func member(_ userId: String?) -> Member? { userId.flatMap { id in members.first { $0.userId == id } } }

    // MARK: Session

    /// At launch and after a sign-in: who is signed in, which workspace, then the tables.
    func start() async {
        guard api.hasSession else { return signedOut() }
        do {
            guard let user = try await auth.currentUser() else { return signedOut() }
            self.user = user
            var me: Me = try await api.json("GET", "/v1/me")
            if me.workspace == nil, let first = me.workspaces.first(where: { $0.disabled != true }) {
                try await auth.setActiveWorkspace(first.id)
                me = try await api.json("GET", "/v1/me")
            }
            self.me = me
            guard let workspace = me.workspace else {
                phase = .noWorkspace
                return
            }
            let following = phase == .ready && api.workspaceId == workspace.id && !liveTasks.isEmpty
            api.workspaceId = workspace.id
            phase = .ready
            SessionCache.save(user: user, me: me)
            if !following { startSync(workspace: workspace.id) }
        } catch APIError.signedOut {
            signedOut()
        } catch {
            // No connection or a server error at launch: the session stays (it was not refused). The inbox opens with
            // the workspace known from last time and fills once the server answers (security review of #2079, M1).
            if me == nil, let cached = SessionCache.load(), let workspace = cached.me.workspace {
                user = cached.user
                me = cached.me
                api.workspaceId = workspace.id
                phase = .ready
                startSync(workspace: workspace.id)
            } else if me == nil {
                phase = .offline
            }
            retryStart()
        }
    }

    /// Asks the server again until it answers.
    private func retryStart() {
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 10_000_000_000)
            guard let self, self.phase == .ready || self.phase == .offline, self.api.hasSession else { return }
            await self.start()
        }
    }

    func signOut() async {
        await Push.shared.forget(api: api)
        await auth.signOut()
        signedOut()
    }

    private func signedOut() {
        stopSync()
        Task { await live.leave() }
        // Another person may sign in next: they must not send this one's changes or see this one's workspace.
        outbox.clear()
        SessionCache.clear()
        api.forgetSession()
        user = nil
        me = nil
        calls = []
        contacts = [:]
        segments = [:]
        bookings = []
        texts = []
        assistants = [:]
        members = []
        undoOffer = nil
        loaded = false
        phase = .signedOut
    }

    func switchWorkspace(_ id: String) async {
        guard id != me?.workspace?.id else { return }
        do {
            try await auth.setActiveWorkspace(id)
            stopSync()
            // Without the old workspace's header: the server refuses it now (workspace_switched), and start() would
            // stay on "starting".
            api.workspaceId = nil
            calls = []
            contacts = [:]
            segments = [:]
            bookings = []
        texts = []
            assistants = [:]
            members = []
            undoOffer = nil
            loaded = false
            phase = .starting
            await start()
            await Push.shared.registerAgain(api: api)
        } catch {
            notice = error.localizedDescription
        }
    }

    // MARK: Read sync

    private func startSync(workspace: String) {
        stopSync()
        for stream in streams {
            liveTasks.append(Task { [weak self] in await self?.follow(stream, workspace: workspace) })
        }
    }

    private func stopSync() {
        liveTasks.forEach { $0.cancel() }
        liveTasks = []
        streams.forEach { $0.reset() }
    }

    /// Reads a table, then waits for its changes (Electric's long poll) for as long as the app runs.
    private func follow(_ stream: ShapeStream, workspace: String) async {
        var live = false
        var wait: UInt64 = 1
        while !Task.isCancelled {
            do {
                let changed = try await stream.sync(api, workspace: workspace, live: live)
                if Task.isCancelled { return }
                if changed || !live { rebuild(stream) }
                // The server answers again: what waited goes now.
                if stream.table == "calls", !outbox.waiting.isEmpty { await sendChanges() }
                live = true
                wait = 1
            } catch APIError.signedOut {
                signedOut()
                return
            } catch {
                if Task.isCancelled { return }
                try? await Task.sleep(nanoseconds: wait * 1_000_000_000)
                wait = min(wait * 2, 30)
            }
        }
    }

    /// Pull to refresh: every table now, without waiting for the long poll.
    func refresh() async {
        guard let workspace = api.workspaceId else { return await start() }
        await sendChanges()
        for stream in streams {
            if (try? await stream.sync(api, workspace: workspace, live: false)) == true { rebuild(stream) }
        }
    }

    /// The rows of a table by their id, with this phone's own changes over them.
    private func ownRows(_ stream: ShapeStream) -> [Row] {
        var byId: [String: Row] = [:]
        for row in stream.rows.values { if let id = row.string("id") { byId[id] = row } }
        return Array(outbox.apply(table: stream.table, to: byId).values)
    }

    private func rebuild(_ stream: ShapeStream) {
        let rows = Array(stream.rows.values)
        switch stream.table {
        case "calls":
            calls = ownRows(stream).compactMap(Call.init(row:))
            loaded = true
        case "contacts":
            contacts = Dictionary(
                ownRows(stream).compactMap(Contact.init(row:)).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        case "transcript_segments":
            segments = Dictionary(grouping: rows.compactMap(Segment.init(row:)), by: \.callId)
                .mapValues { $0.sorted { $0.atMs < $1.atMs } }
        case "bookings":
            bookings = rows.compactMap(Booking.init(row:))
        case "text_messages":
            texts = rows.compactMap(TextMessage.init(row:)).sorted { $0.createdAt < $1.createdAt }
        case "assistants":
            let list = rows.compactMap { row -> (String, String, Date)? in
                guard let id = row.string("id"), let name = row.string("name"), row.date("deleted_at") == nil else {
                    return nil
                }
                return (id, name, row.date("created_at") ?? .distantPast)
            }
            assistants = Dictionary(list.map { ($0.0, $0.1) }, uniquingKeysWith: { a, _ in a })
            mainAssistant = list.min { $0.2 < $1.2 }?.0
        case "workspace_members":
            members = rows.compactMap(Member.init(row:))
                .sorted { $0.label.localizedCaseInsensitiveCompare($1.label) == .orderedAscending }
        default: break
        }
    }

    // MARK: Changes made here

    /// The calls and contacts again, with this phone's changes as they are now.
    private func showOwnChanges() {
        for stream in streams where stream.table == "calls" || stream.table == "contacts" { rebuild(stream) }
    }

    /// Runs an action through the outbox: shown at once with `patch` on the row, sent in order. Returns the entry's
    /// id (to take it back with `outbox.cancel`).
    @discardableResult
    func change(_ action: String, _ input: [String: JSONValue], table: String?, rowId: String?,
                patch: [String: JSONValue]) -> String? {
        guard let workspace = api.workspaceId else { return nil }
        let id = UUID().uuidString.lowercased()
        outbox.add(OutboxEntry(
            id: id, workspaceId: workspace, action: action, input: input, table: table, rowId: rowId, patch: patch,
            createdAt: Date()))
        Task { await sendChanges() }
        return id
    }

    func sendChanges() async {
        guard let workspace = api.workspaceId else { return }
        await outbox.flush(workspace: workspace)
    }
}

/// A change the screen offers to take back for a few seconds ("Deleted." with Undo).
struct UndoOffer: Identifiable {
    let id = UUID()
    let label: String
    let undo: @MainActor () -> Void
}

/// Who was signed in and their workspace, from the last launch that reached the server (names and ids, no secret), so
/// the app opens without a connection.
enum SessionCache {
    private static let key = "linedesk.session"

    struct Saved: Codable {
        var user: SessionUser
        var me: Me
    }

    static func save(user: SessionUser, me: Me) {
        UserDefaults.standard.set(try? JSONEncoder().encode(Saved(user: user, me: me)), forKey: key)
    }

    static func load() -> Saved? {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(Saved.self, from: $0) }
    }

    static func clear() {
        UserDefaults.standard.removeObject(forKey: key)
    }
}
