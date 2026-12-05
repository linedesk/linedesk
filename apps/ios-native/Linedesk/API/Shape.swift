import Foundation

/// One table through read sync (`GET /v1/shape/<table>`, Electric's HTTP protocol behind the API, workspace-filtered
/// by the server). The first read loads the whole table; later reads ask only for what changed since the offset it
/// got, so a poll is cheap. Electric's "must refetch" (409, or the control message) loads the table again.
@MainActor
final class ShapeStream {
    let table: String
    /// The rows by Electric's key.
    private(set) var rows: [String: Row] = [:]
    private var handle: String?
    private var offset = "-1"
    private var cursor: String?

    init(table: String) { self.table = table }

    func reset() {
        rows = [:]
        handle = nil
        offset = "-1"
        cursor = nil
    }

    /// Reads until up to date. True when a row was added, changed or removed. `live`: once up to date, the server holds
    /// the request until something changes (or about 20 seconds pass), as the web app follows its live tables.
    @discardableResult
    func sync(_ api: APIClient, workspace: String, live: Bool = false) async throws -> Bool {
        var changed = false
        for _ in 0..<200 {
            var query = [URLQueryItem(name: "offset", value: offset), URLQueryItem(name: "workspace", value: workspace)]
            if let handle { query.append(URLQueryItem(name: "handle", value: handle)) }
            let waiting = live && handle != nil && offset != "-1"
            if waiting {
                query.append(URLQueryItem(name: "live", value: "true"))
                if let cursor { query.append(URLQueryItem(name: "cursor", value: cursor)) }
            }
            let (data, http) = try await api.send("GET", "/v1/shape/\(table)", query: query)
            if http.statusCode == 409 {
                reset()
                changed = true
                continue
            }
            guard (200..<300).contains(http.statusCode) else { throw api.refusal(data) }
            if let h = http.value(forHTTPHeaderField: "electric-handle") { handle = h }
            if let o = http.value(forHTTPHeaderField: "electric-offset") { offset = o }
            if let c = http.value(forHTTPHeaderField: "electric-cursor") { cursor = c }
            var upToDate = http.value(forHTTPHeaderField: "electric-up-to-date") != nil || http.statusCode == 204
            let messages = data.isEmpty ? [] : try JSONDecoder().decode([ShapeMessage].self, from: data)
            for message in messages {
                switch apply(message) {
                case .changed: changed = true
                case .upToDate: upToDate = true
                case .refetch:
                    reset()
                    changed = true
                case .none: break
                }
            }
            if upToDate || waiting { return changed }
        }
        return changed
    }

    enum Applied { case none, changed, upToDate, refetch }

    func apply(_ message: ShapeMessage) -> Applied {
        if let control = message.headers.control {
            return control == "up-to-date" ? .upToDate : (control == "must-refetch" ? .refetch : .none)
        }
        guard let key = message.key, let operation = message.headers.operation else { return .none }
        switch operation {
        case "insert": rows[key] = message.value ?? [:]
        case "update": rows[key, default: [:]].merge(message.value ?? [:]) { $1 }
        case "delete": rows[key] = nil
        default: return .none
        }
        return .changed
    }
}

struct ShapeMessage: Decodable {
    struct Headers: Decodable {
        var operation: String?
        var control: String?
    }
    var key: String?
    var value: Row?
    var headers: Headers
}
