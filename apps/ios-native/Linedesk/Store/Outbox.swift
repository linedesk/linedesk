import Foundation

/// One change the person made: the action to run (`POST /v1/actions/<name>`) and the same change on the synced row,
/// as the action's `patch` makes it on the server, so the screen shows it at once.
struct OutboxEntry: Codable, Identifiable, Equatable {
    /// Also the request's Idempotency-Key: a retry after a lost answer never runs the action twice.
    var id: String
    var workspaceId: String
    var action: String
    var input: [String: JSONValue]
    /// `calls` or `contacts`, and the row's id; nil for an action without a row to show.
    var table: String?
    var rowId: String?
    /// Column values by their snake_case names, as in packages/db/src/schema.ts.
    var patch: [String: JSONValue]
    var createdAt: Date
    /// When the server took it; until read sync brings the row back, the patch still shows.
    var sentAt: Date?
    var attempts = 0
}

/// This phone's own changes, kept on disk (Application Support) until the server has them: applied to the screen at
/// once, sent in order when the server can be reached, kept and sent again after a failed connection or a server
/// error, and dropped with a notice only when the server refuses one (a 4xx: no permission, a call that is gone).
/// The web app does the same with its IndexedDB outbox (packages/sync).
@MainActor
final class Outbox {
    private(set) var entries: [OutboxEntry] = []
    private let file: URL?
    private let send: (OutboxEntry) async throws -> Void
    private var flushing = false
    /// The entry being sent right now: too late to take back.
    private var sending: String?
    /// How long a sent change still shows when read sync has not brought it back.
    nonisolated static let settleTime: TimeInterval = 30

    /// Something changed: the screen shows the rows again.
    var onChange: () -> Void = {}
    /// The server refused an entry; the screen says why.
    var onRefused: (OutboxEntry, String) -> Void = { _, _ in }

    init(file: URL?, send: @escaping (OutboxEntry) async throws -> Void) {
        self.file = file
        self.send = send
        if let file, let data = try? Data(contentsOf: file),
           let saved = try? JSONDecoder.outbox.decode([OutboxEntry].self, from: data) {
            entries = saved
        }
    }

    /// The default file: one per install, in Application Support (not in a backup).
    nonisolated static var defaultFile: URL? {
        guard var dir = try? FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        else { return nil }
        dir.appendPathComponent("Linedesk", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        return dir.appendingPathComponent("outbox.json")
    }

    /// Changes not sent yet.
    var waiting: [OutboxEntry] { entries.filter { $0.sentAt == nil } }

    func add(_ entry: OutboxEntry) {
        entries.append(entry)
        save()
        onChange()
    }

    /// Sends what waits for `workspace`, oldest first. Stops at the first that cannot go now (offline, a server
    /// error, signed out) and keeps it and everything after it. True when nothing waits any more.
    @discardableResult
    func flush(workspace: String) async -> Bool {
        guard !flushing else { return false }
        flushing = true
        defer { flushing = false }
        while let entry = entries.first(where: { $0.sentAt == nil && $0.workspaceId == workspace }) {
            sending = entry.id
            defer { sending = nil }
            do {
                try await send(entry)
                update(entry.id) { $0.sentAt = Date() }
            } catch APIError.refused(let message, _) {
                entries.removeAll { $0.id == entry.id }
                save()
                onChange()
                onRefused(entry, message ?? L("error.generic"))
            } catch {
                update(entry.id) { $0.attempts += 1 }
                return false
            }
        }
        return true
    }

    /// Takes back a change that has not gone to the server yet (Undo right after it). False when it is sent or on
    /// its way: then the change's inverse has to be sent.
    func cancel(_ id: String) -> Bool {
        guard sending != id, let i = entries.firstIndex(where: { $0.id == id && $0.sentAt == nil }) else { return false }
        entries.remove(at: i)
        save()
        onChange()
        return true
    }

    /// Puts the changes over the synced rows of `table` (by id): waiting ones, and sent ones until the row shows
    /// them or `settleTime` passed. Sent changes the row already shows are dropped here, and with them the earlier
    /// sent changes of that row they overwrite (ticked and unticked again: the tick has nothing more to show).
    func apply(table: String, to rows: [String: Row], now: Date = Date()) -> [String: Row] {
        let own = entries.filter { $0.table == table }
        var settled = Set<String>()
        for (i, entry) in own.enumerated() {
            guard let sent = entry.sentAt else { continue }
            let row = entry.rowId.flatMap { rows[$0] }
            let shown = row.map { Self.shows($0, entry.patch) } ?? false
            guard shown || now.timeIntervalSince(sent) > Self.settleTime else { continue }
            settled.insert(entry.id)
            guard shown else { continue }
            let keys = Set(entry.patch.keys)
            let overwritten = own[..<i].filter {
                $0.sentAt != nil && $0.rowId == entry.rowId && Set($0.patch.keys).isSubset(of: keys)
            }
            settled.formUnion(overwritten.map(\.id))
        }
        var out = rows
        for entry in own where !settled.contains(entry.id) {
            guard let id = entry.rowId, let row = out[id] else { continue }
            out[id] = row.merging(entry.patch) { $1 }
        }
        if !settled.isEmpty {
            entries.removeAll { settled.contains($0.id) }
            save()
        }
        return out
    }

    /// Drops everything (sign-out: the next person must not send this one's changes).
    func clear() {
        entries = []
        save()
    }

    /// Whether a synced row already has every value of a patch (read sync sends most values as text).
    static func shows(_ row: Row, _ patch: [String: JSONValue]) -> Bool {
        patch.allSatisfy { key, value in same(row[key], value) }
    }

    static func same(_ a: JSONValue?, _ b: JSONValue) -> Bool {
        let a = a ?? .null
        if a == b { return true }
        switch (a, b) {
        case (.null, _), (_, .null): return false
        default: break
        }
        if let x = a.boolValue, let y = b.boolValue { return x == y }
        // A json column comes as text (`[{"text": "Call back", "done": true}]`): the same when it reads the same.
        if case .string(let text) = a, b.isContainer, let data = text.data(using: .utf8),
           let parsed = try? JSONDecoder().decode(JSONValue.self, from: data) {
            return parsed == b
        }
        if case .string(let x) = a, case .string(let y) = b, let dx = Timestamp.parse(x), let dy = Timestamp.parse(y),
           x.contains(":"), y.contains(":") {
            return abs(dx.timeIntervalSince(dy)) < 1
        }
        let row: Row = ["a": a, "b": b]
        return row.string("a") == row.string("b")
    }

    private func update(_ id: String, _ change: (inout OutboxEntry) -> Void) {
        guard let i = entries.firstIndex(where: { $0.id == id }) else { return }
        change(&entries[i])
        save()
        onChange()
    }

    private func save() {
        guard let file, let data = try? JSONEncoder.outbox.encode(entries) else { return }
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}

extension JSONEncoder {
    static var outbox: JSONEncoder {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        return e
    }
}

extension JSONDecoder {
    static var outbox: JSONDecoder {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }
}
