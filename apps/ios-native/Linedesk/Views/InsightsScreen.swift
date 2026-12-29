import Charts
import SwiftUI

/// Insights: how the assistant did over a period, counted on the server (`insights.get`), as the web app's Insights
/// page shows it (apps/web/src/insights/Insights.tsx): one sentence, a number with its chart, how calls ended and when
/// people call. Opened from Settings › Workspace.
struct InsightsScreen: View {
    @Environment(Store.self) private var store
    @State private var period: InsightPeriod = .days30
    @State private var from = Date()
    @State private var to = Date()
    @State private var metric: ChartMetric = .answered
    @State private var data: InsightsData?
    @State private var failure: String?
    @State private var loading = false

    var body: some View {
        List {
            Section {
                Picker(L("insights.period.label"), selection: periodChoice) {
                    ForEach(InsightPeriod.allCases) { Text($0.title).tag($0) }
                }
                .accessibilityIdentifier("insightsPeriod")
                if period == .custom {
                    DatePicker(L("insights.range.from"), selection: $from, in: ...Date(), displayedComponents: .date)
                    DatePicker(L("insights.range.to"), selection: $to, in: from...max(from, Date()),
                               displayedComponents: .date)
                }
            } footer: {
                if loading && data != nil {
                    ProgressView().controlSize(.small)
                } else if let data {
                    Text(L("insights.periodLine", Insights.spanLabel(data.from, data.to),
                           Insights.zoneName(data.timeZone)))
                }
            }
            if let data {
                content(data)
            } else if let failure {
                Section {
                    Text(failure).foregroundStyle(.secondary)
                    Button(L("offline.retry")) { Task { await load() } }
                }
            } else {
                Section {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
        }
        .readableWidth()
        .navigationTitle(L("insights.title"))
        .task(id: loadKey) { await load() }
        .refreshable { await load() }
    }

    /// A custom range starts as the period on screen, so it is one change away from what you want.
    private var periodChoice: Binding<InsightPeriod> {
        Binding(get: { period }, set: { next in
            if next == .custom, let data, let start = Insights.localDate(data.from),
               let end = Insights.localDate(data.to) {
                from = start
                to = end
            }
            period = next
        })
    }

    private var loadKey: String {
        period == .custom ? "custom.\(Insights.localDay(from)).\(Insights.localDay(to))" : period.rawValue
    }

    private func load() async {
        var input: [String: JSONValue] = ["period": .string(period.rawValue)]
        if period == .custom {
            let first = Insights.localDay(from)
            let last = Insights.localDay(to)
            guard first <= last else { return }
            input["from"] = .string(first)
            input["to"] = .string(last)
        }
        loading = true
        defer { loading = false }
        do {
            let answer = try await store.api.read("insights.get", input, as: InsightsData.self)
            if Task.isCancelled { return }
            data = answer
            failure = nil
        } catch {
            if Task.isCancelled { return }
            failure = error.localizedDescription
            data = nil
        }
    }

    @ViewBuilder
    private func content(_ data: InsightsData) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Text(Insights.summary(assistant: store.assistantName, data: data))
                    .accessibilityIdentifier("insightsSummary")
                if let value = Insights.valueLine(data) {
                    Text(value).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)
        }
        numbers(data)
        outcomes(data)
        busyTimes(data)
        Section {
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text(L("insights.foot.notCounted"))
                if let compared = data.compareWith {
                    Text(L("insights.foot.compared", Insights.spanLabel(compared.from, compared.to)))
                } else if let first = data.firstCall {
                    Text(L("insights.foot.firstCall", Insights.longDate(first)))
                }
            }
        }
    }

    // MARK: The number and its chart

    private func numbers(_ data: InsightsData) -> some View {
        let value = data.current[metric]
        return Section {
            Picker(L("insights.number.tabs"), selection: $metric) {
                ForEach(ChartMetric.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("insightsMetric")
            VStack(alignment: .leading, spacing: 2) {
                Text(value.formatted())
                    .font(.largeTitle.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(metric == .missed && value > 0 ? Brand.urgent : Brand.ink)
                ForEach(Insights.numberLines(data, metric), id: \.self) { line in
                    Text(line).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            InsightsChart(data: data, metric: metric)
                .padding(.vertical, 6)
        } header: {
            Text(L("insights.number.label"))
        }
    }

    // MARK: How calls ended

    private func outcomes(_ data: InsightsData) -> some View {
        let c = data.current
        let ended = Insights.outcomeRows(c)
        let total = Double(max(1, c.calls))
        return Section {
            ForEach(ended.rows) { row in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(row.id.title)
                        Spacer()
                        Text(L("insights.outcomes.count", row.value.formatted(),
                               (Double(row.value) / total).formatted(.percent.precision(.fractionLength(0)))))
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                    ProgressView(value: Double(row.value), total: total)
                        .tint(tint(row.id))
                        .accessibilityHidden(true)
                }
                .accessibilityElement(children: .combine)
            }
            Label {
                Text(L("insights.outcomes.urgent", c.urgent))
            } icon: {
                Image(systemName: "exclamationmark.triangle").foregroundStyle(c.urgent > 0 ? Brand.urgent : .secondary)
            }
            Label {
                if let after = c.afterHours {
                    Text(L("insights.outcomes.afterHours", after))
                } else {
                    Text(L("insights.outcomes.setHours")).foregroundStyle(.secondary)
                }
            } icon: {
                Image(systemName: "moon").foregroundStyle(.secondary)
            }
        } header: {
            Text(L("insights.outcomes.title"))
        } footer: {
            Text(ended.none.map { L("insights.outcomes.descNone", $0) } ?? L("insights.outcomes.desc"))
        }
    }

    private func tint(_ outcome: OutcomeId) -> Color {
        switch outcome {
        case .missed: return Brand.urgent
        case .other, .spam: return .secondary
        default: return Brand.ink
        }
    }

    // MARK: When people call

    private func busyTimes(_ data: InsightsData) -> some View {
        let busiest = Insights.busiestLabel(data.byWeekdayHour)
        return Section {
            BusyGrid(byWeekdayHour: data.byWeekdayHour)
                .padding(.vertical, 6)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(busiest.map { L("insights.busy.busiest", $0) } ?? L("insights.busy.none"))
            if let busiest {
                LabeledContent(L("insights.busy.busiestTitle"), value: busiest)
            } else {
                Text(L("insights.busy.none")).foregroundStyle(.secondary)
            }
        } header: {
            Text(L("insights.busy.title"))
        } footer: {
            Text(L("insights.busy.desc"))
        }
    }
}

/// The chart of the chosen number per day, week or month. Answered calls carry the missed ones on top; a week or month
/// that is not over yet is lighter.
private struct InsightsChart: View {
    let data: InsightsData
    let metric: ChartMetric

    var body: some View {
        let grouping = Insights.grouping(days: data.days)
        let cols = Insights.columns(data.daily, metric: metric, grouping: grouping, today: data.today)
        let every = Insights.tickEvery(cols.count)
        let ticks = Set(cols.enumerated().filter { (cols.count - 1 - $0.offset) % every == 0 }.map { $0.element.key })
        let tickText = Dictionary(uniqueKeysWithValues: cols.map { ($0.key, $0.tick) })
        let axisName = L("insights.chart.axis")
        let countName = L("insights.chart.calls")
        VStack(alignment: .leading, spacing: 10) {
            Text(Insights.perLabel(metric, grouping)).font(.footnote).foregroundStyle(.secondary)
            Chart(cols) { c in
                BarMark(x: .value(axisName, c.key), y: .value(countName, c.value))
                    .foregroundStyle(metric == .missed ? Brand.urgent : Brand.ink)
                    .opacity(c.partial ? 0.35 : 1)
                if metric == .answered {
                    BarMark(x: .value(axisName, c.key), y: .value(countName, c.missed))
                        .foregroundStyle(Brand.urgent)
                        .opacity(c.partial ? 0.35 : 1)
                }
            }
            .chartXAxis {
                // A label on about five columns, always the last; the others stay empty.
                AxisMarks { value in
                    AxisValueLabel(collisionResolution: .disabled) {
                        Text(value.as(String.self).flatMap { ticks.contains($0) ? tickText[$0] : nil } ?? "")
                            .fixedSize()
                    }
                }
            }
            .frame(height: 170)
            if metric == .answered || cols.contains(where: \.partial) {
                HStack(spacing: 14) {
                    if metric == .answered {
                        key(L("insights.number.answered"), Brand.ink)
                        key(L("insights.number.missed"), Brand.urgent)
                    }
                    if cols.contains(where: \.partial) { key(L("insights.chart.partial"), Brand.ink.opacity(0.35)) }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
        }
    }

    private func key(_ title: String, _ color: Color) -> some View {
        HStack(spacing: 5) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 10, height: 10)
            Text(title)
        }
    }
}

/// Calls per weekday (Monday first) and hour: darker means more calls.
private struct BusyGrid: View {
    let byWeekdayHour: [[Int]]
    private let rows = [1, 2, 3, 4, 5, 6, 0]

    var body: some View {
        let top = max(1, byWeekdayHour.flatMap { $0 }.max() ?? 0)
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 2) {
                Color.clear.frame(width: 34, height: 1)
                ForEach(0..<24, id: \.self) { hour in
                    Color.clear.frame(maxWidth: .infinity).frame(height: 14)
                        .overlay(alignment: .leading) {
                            if hour % 6 == 0 {
                                Text(Insights.hourLabel(hour)).font(.caption2).foregroundStyle(.secondary).fixedSize()
                            }
                        }
                }
            }
            ForEach(rows, id: \.self) { weekday in
                HStack(spacing: 2) {
                    Text(Insights.weekdayShort(weekday))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .frame(width: 34, alignment: .leading)
                    ForEach(0..<24, id: \.self) { hour in
                        let v = value(weekday, hour)
                        RoundedRectangle(cornerRadius: 2)
                            .fill(v == 0 ? Color(.systemGray6) : Brand.ink.opacity(0.12 + 0.88 * Double(v) / Double(top)))
                            .frame(maxWidth: .infinity)
                            .frame(height: 14)
                    }
                }
            }
        }
    }

    private func value(_ weekday: Int, _ hour: Int) -> Int {
        guard weekday < byWeekdayHour.count, hour < byWeekdayHour[weekday].count else { return 0 }
        return byWeekdayHour[weekday][hour]
    }
}
