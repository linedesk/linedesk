import Foundation

/// A text of the String Catalog (Resources/Localizable.xcstrings), by key. No English in the code: every key is
/// there, with the web app's wording (packages/i18n/locales/en) where the same thing is said. scripts/check-strings.py
/// checks that every key used exists.
func L(_ key: String) -> String {
    Bundle.main.localizedString(forKey: key, value: nil, table: nil)
}

/// A text with placeholders (`%@`, `%lld`), filled in order.
func L(_ key: String, _ args: CVarArg...) -> String {
    String(format: L(key), locale: Locale.current, arguments: args)
}

/// Numbers, times and durations as the phone's locale writes them.
enum Format {
    /// A US or Canadian number as `(503) 555-0142`; any other number as it is stored (E.164).
    static func phone(_ e164: String) -> String {
        let digits = e164.filter(\.isNumber)
        guard e164.hasPrefix("+1"), digits.count == 11 else { return e164 }
        let d = Array(digits.dropFirst())
        return "(\(String(d[0..<3]))) \(String(d[3..<6]))-\(String(d[6..<10]))"
    }

    /// In a list: the time today, "Yesterday", the weekday this week, else the date.
    static func listTime(_ date: Date, now: Date = Date(), calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return date.formatted(date: .omitted, time: .shortened) }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return L("time.yesterday")
        }
        if let days = calendar.dateComponents([.day], from: date, to: now).day, days < 7 {
            return date.formatted(.dateTime.weekday(.wide))
        }
        return date.formatted(date: .numeric, time: .omitted)
    }

    /// On the call page: "Today, 9:38 AM", "Yesterday, 2:40 PM", else the date and time.
    static func callTime(_ date: Date, now: Date = Date(), calendar: Calendar = .current) -> String {
        let time = date.formatted(date: .omitted, time: .shortened)
        if calendar.isDate(date, inSameDayAs: now) { return L("time.todayAt", time) }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return L("time.yesterdayAt", time)
        }
        return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day().hour().minute())
    }

    /// A call's length: `2:14`, `1:02:05`.
    static func duration(_ seconds: Int) -> String {
        let s = max(0, seconds)
        if s >= 3600 { return String(format: "%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60) }
        return String(format: "%d:%02d", s / 60, s % 60)
    }

    /// Two letters for an avatar: "SW" for Sarah Whitfield; "#" without a name.
    static func initials(_ name: String?) -> String {
        guard let name, name.first?.isLetter == true else { return "#" }
        let letters = name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined()
        return letters.isEmpty ? "#" : letters.uppercased()
    }
}
