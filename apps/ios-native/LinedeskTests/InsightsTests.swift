import XCTest
@testable import Linedesk

final class InsightsTests: XCTestCase {
    private func counts(calls: Int = 0, answered: Int = 0, missed: Int = 0, booked: Int = 0, messages: Int = 0,
                        transferred: Int = 0, other: Int = 0, spam: Int = 0) -> InsightCounts {
        InsightCounts(calls: calls, answered: answered, missed: missed, booked: booked, messages: messages,
                      transferred: transferred, other: other, spam: spam)
    }

    private func day(_ date: String, answered: Int, missed: Int = 0) -> InsightDay {
        InsightDay(date: date, counts: counts(calls: answered + missed, answered: answered, missed: missed))
    }

    func testDecodesTheServersAnswer() throws {
        let json = """
        {"period":"30d","days":30,"from":"2026-11-08","to":"2026-12-07","today":"2026-12-07",
         "compareWith":{"from":"2026-10-09","to":"2026-11-07"},"timeZone":"America/Los_Angeles",
         "current":{"calls":10,"answered":8,"missed":1,"urgent":1,"booked":3,"messages":2,"transferred":1,"other":2,
                    "spam":1,"minutes":25,"afterHours":null,"urgentAfterHours":null},
         "previous":{"calls":4,"answered":4,"missed":0,"urgent":0,"booked":1,"messages":1,"transferred":0,"other":2,
                     "spam":0,"minutes":9,"afterHours":null,"urgentAfterHours":null},
         "daily":[{"date":"2026-12-07","calls":2,"answered":2,"missed":0,"urgent":0,"booked":1,"messages":1,
                   "transferred":0,"other":0,"spam":0,"minutes":5,"afterHours":null,"urgentAfterHours":null}],
         "byHour":[],"byWeekday":[],"byWeekdayHour":[[0,1],[2]],"firstCall":"2025-01-02","jobValueCents":38000}
        """
        let data = try JSONDecoder().decode(InsightsData.self, from: Data(json.utf8))
        XCTAssertEqual(data.current.booked, 3)
        XCTAssertNil(data.current.afterHours)
        XCTAssertEqual(data.daily.first?.date, "2026-12-07")
        XCTAssertEqual(data.daily.first?.counts.booked, 1)
        XCTAssertEqual(data.compareWith?.from, "2026-10-09")
        XCTAssertNil(data.jobValueCurrency)
        XCTAssertEqual(data.current[ChartMetric.messages], 2)
    }

    func testChange() {
        XCTAssertEqual(Insights.change(5, 5), L("insights.change.same"))
        XCTAssertEqual(Insights.change(9, 3), "+6")
        XCTAssertEqual(Insights.change(2, 5), "\u{2212}3")
        // The percentage only from 20 calls on both sides.
        XCTAssertTrue(Insights.change(25, 20).hasPrefix("+5 ("))
        XCTAssertEqual(Insights.change(25, 19), "+6")
    }

    func testOutcomeRows() {
        let none = Insights.outcomeRows(counts())
        XCTAssertTrue(none.rows.isEmpty)
        XCTAssertEqual(none.none, L("insights.outcomes.noCalls"))

        let some = Insights.outcomeRows(counts(calls: 6, answered: 5, missed: 1, booked: 2, messages: 3))
        XCTAssertEqual(some.rows.map(\.id), [.booked, .messages, .missed])
        XCTAssertEqual(some.rows.map(\.value), [2, 3, 1])
        XCTAssertNotNil(some.none)

        let all = Insights.outcomeRows(counts(calls: 6, answered: 5, missed: 1, booked: 1, messages: 1,
                                              transferred: 1, other: 1, spam: 1))
        XCTAssertEqual(all.rows.count, 6)
        XCTAssertNil(all.none)
    }

    func testGrouping() {
        XCTAssertEqual(Insights.grouping(days: 7), .day)
        XCTAssertEqual(Insights.grouping(days: 31), .day)
        XCTAssertEqual(Insights.grouping(days: 90), .week)
        XCTAssertEqual(Insights.grouping(days: 365), .month)
        XCTAssertEqual(Insights.tickEvery(7), 1)
        XCTAssertEqual(Insights.tickEvery(30), 6)
    }

    func testWeeksAndMonths() {
        // 2026-12-07 is a Monday.
        XCTAssertEqual(Insights.mondayOf("2026-12-07"), "2026-12-07")
        XCTAssertEqual(Insights.mondayOf("2026-12-06"), "2026-11-30")
        XCTAssertEqual(Insights.mondayOf("2026-12-10"), "2026-12-07")
        XCTAssertEqual(Insights.lastOfMonth("2026-02-10"), "2026-02-28")
        XCTAssertEqual(Insights.lastOfMonth("2026-12-07"), "2026-12-31")
    }

    func testColumns() {
        let daily = [day("2026-11-29", answered: 1), day("2026-11-30", answered: 2, missed: 1),
                     day("2026-12-01", answered: 3), day("2026-12-07", answered: 4, missed: 2)]

        let days = Insights.columns(daily, metric: .answered, grouping: .day, today: "2026-12-07")
        XCTAssertEqual(days.map(\.value), [1, 2, 3, 4])
        XCTAssertEqual(days.map(\.missed), [0, 1, 0, 2])
        XCTAssertFalse(days.contains { $0.partial })

        let weeks = Insights.columns(daily, metric: .answered, grouping: .week, today: "2026-12-07")
        XCTAssertEqual(weeks.map(\.key), ["2026-11-23", "2026-11-30", "2026-12-07"])
        XCTAssertEqual(weeks.map(\.value), [1, 5, 4])
        XCTAssertEqual(weeks.map(\.partial), [false, false, true])

        let months = Insights.columns(daily, metric: .missed, grouping: .month, today: "2026-12-07")
        XCTAssertEqual(months.map(\.key), ["2026-11", "2026-12"])
        XCTAssertEqual(months.map(\.value), [1, 2])
        // Only the answered chart stacks the missed calls.
        XCTAssertEqual(months.map(\.missed), [0, 0])
        XCTAssertEqual(months.map(\.partial), [false, true])
    }

    func testBusiest() {
        XCTAssertNil(Insights.busiest(Array(repeating: Array(repeating: 0, count: 24), count: 7)))
        var grid = Array(repeating: Array(repeating: 0, count: 24), count: 7)
        grid[2][9] = 4
        grid[4][14] = 3
        let b = Insights.busiest(grid)
        XCTAssertEqual(b?.weekday, 2)
        XCTAssertEqual(b?.hour, 9)
        XCTAssertNil(Insights.busiestLabel([]))
    }

    func testMoney() {
        let us = Locale(identifier: "en_US")
        XCTAssertEqual(Insights.money(38_000, currency: "USD", locale: us), "$380")
        XCTAssertEqual(Insights.money(38_050, currency: nil, locale: us), "$381")
        XCTAssertEqual(Insights.money(5_000, currency: "JPY", locale: us), "¥5,000")
    }

    func testCustomRangeDays() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        let date = Insights.localDate("2026-11-15", calendar: calendar)!
        XCTAssertEqual(Insights.localDay(date, calendar: calendar), "2026-11-15")
    }
}
