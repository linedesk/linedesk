import Foundation

// Insights: how the assistant did over a period, as `insights.get` counts it on the server
// (packages/actions/src/insights.ts). What the web page says about the numbers (apps/web/src/insights/insightsModel.ts):
// the summary sentence, changes against the period before, the chart's columns, how calls ended, the busiest time.

/// Counts for one period. Every real call is exactly one of spam, missed, booked, transferred, messages or other.
struct InsightCounts: Decodable, Equatable {
    var calls = 0
    var answered = 0
    var missed = 0
    var urgent = 0
    var booked = 0
    var messages = 0
    var transferred = 0
    var other = 0
    var spam = 0
    var minutes = 0
    /// Nil when the workspace uses no business hours.
    var afterHours: Int?
    var urgentAfterHours: Int?

    subscript(metric: ChartMetric) -> Int {
        switch metric {
        case .answered: return answered
        case .booked: return booked
        case .messages: return messages
        case .missed: return missed
        }
    }

    subscript(outcome: OutcomeId) -> Int {
        switch outcome {
        case .booked: return booked
        case .messages: return messages
        case .transferred: return transferred
        case .other: return other
        case .spam: return spam
        case .missed: return missed
        }
    }
}

/// One day of the period, YYYY-MM-DD in the workspace's time zone, with its counts.
struct InsightDay: Decodable, Equatable {
    var date: String
    var counts: InsightCounts

    init(date: String, counts: InsightCounts) {
        self.date = date
        self.counts = counts
    }

    private enum CodingKeys: String, CodingKey { case date }

    init(from decoder: Decoder) throws {
        date = try decoder.container(keyedBy: CodingKeys.self).decode(String.self, forKey: .date)
        counts = try InsightCounts(from: decoder)
    }
}

struct InsightSpan: Decodable, Equatable {
    var from: String
    var to: String
}

/// `data` of `insights.get`.
struct InsightsData: Decodable, Equatable {
    /// `7d`, `30d`, `month`, `lastMonth`, `12m`, `all`, `custom` (or `days` from the older input).
    var period: String
    var days: Int
    var from: String
    var to: String
    var today: String
    /// Nil for everything since the first call.
    var compareWith: InsightSpan?
    var timeZone: String
    var current: InsightCounts
    var previous: InsightCounts
    var daily: [InsightDay]
    /// Calls per weekday (0 = Sunday) and hour, spam left out.
    var byWeekdayHour: [[Int]]
    var firstCall: String?
    /// The value of one booked appointment in the minor units of its currency; nil when nobody set it.
    var jobValueCents: Int?
    var jobValueCurrency: String?
}

/// The periods of the menu, in its order, and a custom range.
enum InsightPeriod: String, CaseIterable, Identifiable {
    case days7 = "7d"
    case days30 = "30d"
    case month
    case lastMonth
    case months12 = "12m"
    case all
    case custom

    var id: String { rawValue }

    var title: String {
        switch self {
        case .days7: return L("insights.period.sevenDays")
        case .days30: return L("insights.period.thirtyDays")
        case .month: return L("insights.period.month")
        case .lastMonth: return L("insights.period.lastMonth")
        case .months12: return L("insights.period.twelveMonths")
        case .all: return L("insights.period.all")
        case .custom: return L("insights.period.custom")
        }
    }
}

/// The numbers the chart can show.
enum ChartMetric: String, CaseIterable, Identifiable {
    case answered, booked, messages, missed

    var id: String { rawValue }

    var title: String {
        switch self {
        case .answered: return L("insights.number.answered")
        case .booked: return L("insights.number.booked")
        case .messages: return L("insights.number.messages")
        case .missed: return L("insights.number.missed")
        }
    }
}

/// How a call ended; the rows of "How calls ended" in this order.
enum OutcomeId: String, CaseIterable {
    case booked, messages, transferred, other, spam, missed

    var title: String {
        switch self {
        case .booked: return L("insights.number.booked")
        case .messages: return L("insights.outcomes.message")
        case .transferred: return L("insights.outcomes.transferred")
        case .other: return L("insights.outcomes.other")
        case .spam: return L("insights.outcomes.spam")
        case .missed: return L("insights.number.missed")
        }
    }

    /// Its name in "No bookings, transfers, or missed calls."
    var none: String {
        switch self {
        case .booked: return L("insights.outcomes.none.booked")
        case .messages: return L("insights.outcomes.none.messages")
        case .transferred: return L("insights.outcomes.none.transferred")
        case .other: return L("insights.outcomes.none.other")
        case .spam: return L("insights.outcomes.none.spam")
        case .missed: return L("insights.outcomes.none.missed")
        }
    }
}

struct OutcomeRow: Identifiable, Equatable {
    var id: OutcomeId
    var value: Int
}

/// One bar of the chart: a day, a week or a month.
struct InsightColumn: Identifiable, Equatable {
    var key: String
    /// "Nov 11", "Week of Nov 10", "Nov 2026".
    var label: String
    /// The axis' short label: "Nov 11", "Nov 10", "Nov".
    var tick: String
    var value: Int
    /// Missed calls, stacked on answered (the answered chart only).
    var missed: Int
    /// The week or month goes on after the period's last day: not over yet.
    var partial: Bool

    var id: String { key }
}

enum Insights {
    enum Grouping: Equatable { case day, week, month }

    // MARK: Days

    nonisolated(unsafe) private static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = utc
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static let utc = TimeZone(identifier: "UTC")!

    private static var utcCalendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = utc
        return c
    }

    /// "2026-11-11" as midnight UTC (the server's days are the workspace's, written without a zone).
    static func day(_ s: String) -> Date? { dayFormatter.date(from: s) }

    static func dayString(_ date: Date) -> String { dayFormatter.string(from: date) }

    /// The phone's own day of a date picker's date, for a custom range.
    static func localDay(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// A day of the server as a date picker's date (noon on that day here).
    static func localDate(_ s: String, calendar: Calendar = .current) -> Date? {
        let parts = s.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }

    private static func utcStyle() -> Date.FormatStyle { Date.FormatStyle(timeZone: utc) }

    /// "Nov 11".
    static func shortDate(_ s: String) -> String {
        guard let d = day(s) else { return s }
        return d.formatted(utcStyle().month(.abbreviated).day())
    }

    /// "Nov 11, 2026".
    static func longDate(_ s: String) -> String {
        guard let d = day(s) else { return s }
        return d.formatted(utcStyle().month(.abbreviated).day().year())
    }

    /// "Oct 15 – Nov 13, 2026" or "Dec 1, 2025 – Nov 13, 2026".
    static func spanLabel(_ from: String, _ to: String) -> String {
        if from == to { return longDate(to) }
        return from.prefix(4) == to.prefix(4)
            ? L("insights.span", shortDate(from), longDate(to))
            : L("insights.span", longDate(from), longDate(to))
    }

    /// What the period is compared with: "prior 30 days", "Oct 1–13", "September".
    static func compareLabel(_ data: InsightsData) -> String? {
        guard let c = data.compareWith else { return nil }
        switch data.period {
        case "lastMonth":
            guard let d = day(c.from) else { return nil }
            return d.formatted(utcStyle().month(.wide))
        case "month":
            if c.from == c.to { return shortDate(c.from) }
            guard let d = day(c.to) else { return nil }
            return L("insights.compare.dayRange", shortDate(c.from), d.formatted(utcStyle().day()))
        case "12m":
            return L("insights.compare.priorTwelveMonths")
        default:
            return L("insights.compare.priorDays", data.days)
        }
    }

    // MARK: Changes

    /// The change against the period before, as a count: "+6", "−3", "Same". The percentage follows only when both
    /// periods have at least 20 (on small numbers it mostly shows noise).
    static func change(_ current: Int, _ previous: Int) -> String {
        let d = current - previous
        if d == 0 { return L("insights.change.same") }
        let sign = d > 0 ? "+" : "\u{2212}"
        let count = sign + abs(d).formatted()
        if current < 20 || previous < 20 { return count }
        let share = (abs(Double(d)) / Double(previous) * 100).rounded() / 100
        return L("insights.change.withShare", count, sign + share.formatted(.percent.precision(.fractionLength(0))))
    }

    // MARK: The summary

    /// "In the last 30 days", "This month", "From Nov 1 to Nov 15, 2026".
    static func when(_ data: InsightsData) -> String {
        switch data.period {
        case "all": return L("insights.when.all")
        case "month": return L("insights.when.month")
        case "lastMonth": return L("insights.when.lastMonth")
        case "12m": return L("insights.when.twelveMonths")
        case "custom":
            if data.from == data.to { return L("insights.when.day", longDate(data.from)) }
            return L("insights.when.range", shortDate(data.from), longDate(data.to))
        default: return L("insights.when.days", data.days)
        }
    }

    private static func noCalls(_ data: InsightsData) -> String {
        switch data.period {
        case "all": return L("insights.noCalls.all")
        case "month": return L("insights.noCalls.month")
        case "lastMonth": return L("insights.noCalls.lastMonth")
        case "12m": return L("insights.noCalls.twelveMonths")
        case "custom":
            if data.from == data.to { return L("insights.noCalls.day", longDate(data.from)) }
            return L("insights.noCalls.range", shortDate(data.from), longDate(data.to))
        default: return L("insights.noCalls.days", data.days)
        }
    }

    /// How many calls the assistant answered, then what they led to: "In the last 30 days Maya answered every call.
    /// 6 people left a message and 1 call was urgent."
    static func summary(assistant: String, data: InsightsData) -> String {
        let c = data.current
        if c.calls == 0 { return noCalls(data) }
        let span = when(data)
        if c.answered == 0 && c.missed == 0 { return L("insights.summary.onlySpam", span, assistant, c.spam) }
        let real = c.answered + c.missed
        let first: String
        if c.answered == 0 {
            first = L("insights.summary.noneAnswered", span, assistant, real)
        } else if c.missed == 0 {
            first = L("insights.summary.allAnswered", span, assistant)
        } else {
            first = L("insights.summary.someAnswered", span, assistant, c.answered, real)
        }
        guard let second = outcomeSentence(c) else { return first }
        return L("insights.summary.both", first, second)
    }

    /// "2 people booked an appointment, 6 people left a message and 1 call was urgent."; nil when nothing to add.
    private static func outcomeSentence(_ c: InsightCounts) -> String? {
        var parts: [String] = []
        if c.booked > 0 { parts.append(L("insights.summary.booked", c.booked)) }
        if c.messages > 0 { parts.append(L("insights.summary.messages", c.messages)) }
        if c.transferred > 0 { parts.append(L("insights.summary.transferred", c.transferred)) }
        if let after = c.urgentAfterHours, after > 0 {
            parts.append(L("insights.summary.urgentAfterHours", after))
        } else if c.urgent > 0 {
            parts.append(L("insights.summary.urgent", c.urgent))
        }
        if !parts.isEmpty { return L("insights.summary.outcomes", parts.formatted(.list(type: .and))) }
        return c.answered > 0 ? L("insights.summary.noFollowUp") : nil
    }

    /// What the booked appointments are worth, when an appointment value is set: "≈ $1,140 in booked appointments ·
    /// 3 appointments × $380", or "A booked appointment counts as $380".
    static func valueLine(_ data: InsightsData) -> String? {
        guard let value = data.jobValueCents else { return nil }
        let booked = data.current.booked
        let each = money(value, currency: data.jobValueCurrency)
        guard booked > 0 else { return L("insights.value.countsAs", each) }
        return L("insights.value.line",
                 L("insights.value.total", money(value * booked, currency: data.jobValueCurrency)),
                 L("insights.value.perAppointment", booked, each))
    }

    /// The lines under the selected number: the change against the period before, and its share or worth.
    static func numberLines(_ data: InsightsData, _ metric: ChartMetric) -> [String] {
        let c = data.current
        let value = c[metric]
        let real = c.calls - c.spam
        var lines: [String] = []
        if let versus = compareLabel(data) {
            lines.append(L("insights.number.versus", change(value, data.previous[metric]), versus))
        }
        if metric == .answered && real > 0 {
            let share = (Double(c.answered) / Double(real)).formatted(.percent.precision(.fractionLength(0)))
            lines.append(L("insights.number.shareOf", share, real))
        } else if metric == .booked, let jobValue = data.jobValueCents, value > 0 {
            lines.append(L("insights.number.worth", money(value * jobValue, currency: data.jobValueCurrency)))
        }
        return lines
    }

    // MARK: How calls ended

    /// The rows with calls, in their fixed order, and one sentence naming the ones without ("No bookings, transfers,
    /// or missed calls."), nil when every row has calls. No calls at all: no rows, and the sentence says so.
    static func outcomeRows(_ c: InsightCounts) -> (rows: [OutcomeRow], none: String?) {
        if c.calls == 0 { return ([], L("insights.outcomes.noCalls")) }
        let all = OutcomeId.allCases.map { OutcomeRow(id: $0, value: c[$0]) }
        let empty = all.filter { $0.value == 0 }.map(\.id.none)
        return (all.filter { $0.value > 0 },
                empty.isEmpty ? nil : L("insights.outcomes.none", empty.formatted(.list(type: .or))))
    }

    // MARK: The chart

    /// By day up to a month, by week up to about six months, by month beyond.
    static func grouping(days: Int) -> Grouping { days <= 31 ? .day : days <= 183 ? .week : .month }

    /// "Answered per day".
    static func perLabel(_ metric: ChartMetric, _ grouping: Grouping) -> String {
        switch grouping {
        case .day: return L("insights.chart.perDay", metric.title)
        case .week: return L("insights.chart.perWeek", metric.title)
        case .month: return L("insights.chart.perMonth", metric.title)
        }
    }

    /// Monday of the week `date` is in.
    static func mondayOf(_ date: String) -> String {
        guard let d = day(date) else { return date }
        let weekday = utcCalendar.component(.weekday, from: d) // 1 = Sunday
        let back = (weekday + 5) % 7
        return dayString(d.addingTimeInterval(-Double(back) * 86_400))
    }

    static func lastOfMonth(_ date: String) -> String {
        let cal = utcCalendar
        guard let d = day(date), let start = cal.date(from: cal.dateComponents([.year, .month], from: d)),
              let end = cal.date(byAdding: DateComponents(month: 1, day: -1), to: start)
        else { return date }
        return dayString(end)
    }

    /// The period's days folded into columns of the grouping, oldest first.
    static func columns(_ daily: [InsightDay], metric: ChartMetric, grouping: Grouping, today: String) -> [InsightColumn] {
        var out: [InsightColumn] = []
        var index: [String: Int] = [:]
        for d in daily {
            let key: String
            switch grouping {
            case .day: key = d.date
            case .week: key = mondayOf(d.date)
            case .month: key = String(d.date.prefix(7))
            }
            if index[key] == nil {
                let end: String
                let label: String
                let tick: String
                switch grouping {
                case .day:
                    end = d.date
                    label = shortDate(d.date)
                    tick = label
                case .week:
                    end = day(key).map { dayString($0.addingTimeInterval(6 * 86_400)) } ?? key
                    label = L("insights.chart.weekOf", shortDate(key))
                    tick = shortDate(key)
                case .month:
                    end = lastOfMonth(d.date)
                    let first = day(d.date) ?? Date()
                    label = first.formatted(utcStyle().month(.abbreviated).year())
                    tick = first.formatted(utcStyle().month(.abbreviated))
                }
                index[key] = out.count
                out.append(InsightColumn(key: key, label: label, tick: tick, value: 0, missed: 0,
                                         partial: grouping != .day && end > today))
            }
            let i = index[key]!
            out[i].value += d.counts[metric]
            if metric == .answered { out[i].missed += d.counts.missed }
        }
        return out
    }

    /// Which columns get an axis label: about five, always the last.
    static func tickEvery(_ count: Int) -> Int { count <= 8 ? 1 : Int((Double(count) / 5).rounded(.up)) }

    // MARK: Busy times

    /// The weekday (0 Sunday) and hour with the most calls, nil when there were none.
    static func busiest(_ byWeekdayHour: [[Int]]) -> (weekday: Int, hour: Int)? {
        var best: (weekday: Int, hour: Int)?
        var top = 0
        for (day, hours) in byWeekdayHour.enumerated() {
            for (hour, v) in hours.enumerated() where v > top {
                best = (day, hour)
                top = v
            }
        }
        return best
    }

    /// "Tuesdays, 9 – 10 AM", or nil when there were no calls.
    static func busiestLabel(_ byWeekdayHour: [[Int]]) -> String? {
        guard let b = busiest(byWeekdayHour) else { return nil }
        return L("insights.busiest", weekdays(b.weekday), hourRange(b.hour))
    }

    /// "Tuesdays": every one of that weekday.
    static func weekdays(_ weekday: Int) -> String {
        switch weekday {
        case 1: return L("insights.weekdays.mon")
        case 2: return L("insights.weekdays.tue")
        case 3: return L("insights.weekdays.wed")
        case 4: return L("insights.weekdays.thu")
        case 5: return L("insights.weekdays.fri")
        case 6: return L("insights.weekdays.sat")
        default: return L("insights.weekdays.sun")
        }
    }

    /// "Tue", in the phone's language.
    static func weekdayShort(_ weekday: Int) -> String {
        let symbols = DateFormatter().shortWeekdaySymbols ?? []
        return weekday < symbols.count ? symbols[weekday] : ""
    }

    /// A time on Jan 1, 2023 (a Sunday) at `hour`, UTC.
    private static func sample(hour: Int) -> Date {
        Date(timeIntervalSince1970: 1_672_531_200 + Double(hour) * 3600)
    }

    /// "9 AM", "12 PM" (or "9 Uhr").
    static func hourLabel(_ hour: Int) -> String {
        let f = DateFormatter()
        f.timeZone = utc
        f.setLocalizedDateFormatFromTemplate("j")
        return f.string(from: sample(hour: hour))
    }

    /// "9 – 10 AM": the hour that starts at `hour`.
    static func hourRange(_ hour: Int) -> String {
        let f = DateIntervalFormatter()
        f.timeZone = utc
        f.dateTemplate = "j"
        return f.string(from: sample(hour: hour), to: sample(hour: hour + 1))
    }

    // MARK: Money

    /// Minor units (cents; whole units for JPY, KRW and CLP) as whole units of the currency: "$1,250", "€350".
    static func money(_ minor: Int, currency: String?, locale: Locale = .current) -> String {
        let code = currency ?? "USD"
        let digits = ["JPY", "KRW", "CLP"].contains(code) ? 0 : 2
        let amount = (Double(minor) / pow(10, Double(digits))).rounded()
        return amount.formatted(.currency(code: code).precision(.fractionLength(0)).locale(locale))
    }

    /// The workspace's time zone as the phone names it: "Pacific Time".
    static func zoneName(_ identifier: String) -> String {
        TimeZone(identifier: identifier)?.localizedName(for: .generic, locale: .current) ?? identifier
    }
}
