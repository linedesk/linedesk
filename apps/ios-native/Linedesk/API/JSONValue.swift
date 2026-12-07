import Foundation

/// Any JSON value: action inputs, answers, and the rows of read sync.
enum JSONValue: Codable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let b = try? c.decode(Bool.self) {
            self = .bool(b)
        } else if let n = try? c.decode(Double.self) {
            self = .number(n)
        } else if let s = try? c.decode(String.self) {
            self = .string(s)
        } else if let a = try? c.decode([JSONValue].self) {
            self = .array(a)
        } else {
            self = .object(try c.decode([String: JSONValue].self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    subscript(key: String) -> JSONValue? {
        if case .object(let o) = self { return o[key] }
        return nil
    }

    var stringValue: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    var boolValue: Bool? {
        switch self {
        case .bool(let b): return b
        case .string(let s): return s == "true" || s == "t" ? true : (s == "false" || s == "f" ? false : nil)
        default: return nil
        }
    }

    var arrayValue: [JSONValue]? {
        if case .array(let a) = self { return a }
        return nil
    }

    /// An array or an object.
    var isContainer: Bool {
        switch self {
        case .array, .object: return true
        default: return false
        }
    }
}

/// One row of a synced table, by column name (snake_case, as in packages/db/src/schema.ts).
typealias Row = [String: JSONValue]

/// Read sync (Electric) sends most values as text: numbers, booleans, timestamps and JSON columns come as strings.
extension Dictionary where Key == String, Value == JSONValue {
    func string(_ key: String) -> String? {
        switch self[key] {
        case .string(let s): return s
        case .number(let n): return n == n.rounded() ? String(Int(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return nil
        }
    }

    func int(_ key: String) -> Int? {
        switch self[key] {
        case .number(let n): return Int(n)
        case .string(let s): return Int(s) ?? Double(s).map { Int($0) }
        default: return nil
        }
    }

    func bool(_ key: String) -> Bool? { self[key]?.boolValue }

    func date(_ key: String) -> Date? { string(key).flatMap(Timestamp.parse) }

    /// A json or jsonb column: parsed when it came as text.
    func json(_ key: String) -> JSONValue? {
        guard let value = self[key] else { return nil }
        if case .string(let s) = value, let data = s.data(using: .utf8),
           let parsed = try? JSONDecoder().decode(JSONValue.self, from: data) {
            return parsed
        }
        return value
    }
}

/// Timestamps as Postgres writes them (`2026-12-03 09:38:00.123456+00`) and as ISO 8601 (`2026-12-03T09:38:00Z`).
enum Timestamp {
    static func parse(_ value: String) -> Date? {
        var s = value.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "T")
        // A zone of hours only (+00) gets its minutes (+00:00).
        if let r = s.range(of: #"[+-]\d{2}$"#, options: .regularExpression) {
            s.replaceSubrange(r, with: s[r] + ":00")
        }
        // At most milliseconds: the formatter does not read microseconds.
        if let r = s.range(of: #"\.\d+"#, options: .regularExpression) {
            let digits = s[r].dropFirst()
            s.replaceSubrange(r, with: "." + String((digits + "000").prefix(3)))
        }
        if !s.contains("Z"), s.range(of: #"[+-]\d{2}:\d{2}$"#, options: .regularExpression) == nil { s += "Z" }
        return withFraction.date(from: s) ?? plain.date(from: s)
    }

    /// For action inputs (`call.remind` takes an ISO time with its offset).
    static func iso(_ date: Date) -> String { withFraction.string(from: date) }

    nonisolated(unsafe) private static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    nonisolated(unsafe) private static let plain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
}
