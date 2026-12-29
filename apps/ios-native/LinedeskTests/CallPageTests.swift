import XCTest
@testable import Linedesk

/// The call page's extras: the key facts that fill a contact's empty fields (apps/web/src/call/factSuggestions.test.ts),
/// Keep, what a message lacks, bookings with title and calendar, and the texts sent to the caller.
final class CallPageTests: XCTestCase {
    private let labels: [SuggestedField: String] = [.address: "Address", .email: "Email", .company: "Company"]

    private func contact(company: String? = nil, email: String? = nil, address: String? = nil, note: String? = nil)
        -> Contact
    {
        Contact(id: "k1", name: "Sarah", company: company, phone: "+15035550142", email: email, address: address,
                note: note, blockedAt: nil, deletedAt: nil, mergedInto: nil)
    }

    private func facts(_ pairs: [(String, String)]) -> [CallField] {
        pairs.map { CallField(label: $0.0, value: $0.1) }
    }

    func testAKeyFactFillsTheEmptyFieldItNames() {
        let fields = facts([("Address", " 3127 SE Division St, Portland "), ("Problem", "Burst pipe"),
                            ("E-mail", "sarah@example.com")])
        XCTAssertEqual(FactSuggestions.suggestions(fields, contact: contact(), ownLabels: labels),
                       [.address: "3127 SE Division St, Portland", .email: "sarah@example.com"])
    }

    func testNeverOverAValueNeverANonEmailFirstFactWins() {
        let fields = facts([("Service address", "1 A St"), ("Address", "2 B St"), ("Email", "ask her later"),
                            ("Business name", "Acme")])
        XCTAssertEqual(FactSuggestions.suggestions(fields, contact: contact(company: "Acme Inc"), ownLabels: labels),
                       [.address: "1 A St"])
        // A field with only spaces counts as empty.
        XCTAssertEqual(FactSuggestions.suggestions(facts([("Company", "Acme")]), contact: contact(company: " "),
                                                   ownLabels: labels), [.company: "Acme"])
    }

    func testAnEmailUnderAnyLabel() {
        XCTAssertEqual(FactSuggestions.suggestions(facts([("Contact", "p@example.com")]), contact: contact(),
                                                   ownLabels: labels), [.email: "p@example.com"])
    }

    func testTheFieldsOwnLabelInTheAppsLanguage() {
        let german: [SuggestedField: String] = [.address: "Adresse", .email: "E-Mail", .company: "Firma"]
        XCTAssertEqual(FactSuggestions.suggestions(facts([("Adresse:", "Hauptstr. 1"), ("Firma", "Acme GmbH")]),
                                                   contact: contact(), ownLabels: german),
                       [.address: "Hauptstr. 1", .company: "Acme GmbH"])
        XCTAssertEqual(FactSuggestions.normal("  E-mail: "), "e mail")
    }

    func testFoldsTheEmptyFieldsWithoutASuggestion() {
        let c = contact(email: " ", note: "Gate code 42")
        XCTAssertEqual(ContactFold.folded(c, suggested: [.address: "1 A St"]), [.company, .email])
        XCTAssertEqual(ContactFold.folded(contact(company: "Acme"), suggested: [:]), [.email, .address, .note])
    }

    func testKeepSavesOneFieldWithContactUpdate() {
        let keep = FactSuggestions.keep(.email, value: "sarah@example.com", contact: contact())
        XCTAssertEqual(keep.action, "contact.update")
        XCTAssertEqual(keep.input, ["contactId": .string("k1"), "email": .string("sarah@example.com")])
        XCTAssertEqual(keep.table, "contacts")
        XCTAssertEqual(keep.rowId, "k1")
        XCTAssertEqual(keep.patch, ["email": .string("sarah@example.com")])
    }

    func testMissingInfo() {
        let row: Row = ["id": .string("c1"), "from_number": .string("+15035550142"),
                        "started_at": .string("2026-12-03 09:38:00+00")]
        XCTAssertEqual(Call(row: row)?.missingInfo, [])
        var missing = row
        missing["missing_info"] = .string(#"["callback_number"]"#)
        XCTAssertEqual(Call(row: missing)?.missingInfo, ["callback_number"])
        XCTAssertEqual(MissingInfo.text("callback_number").label, "No callback number")
        XCTAssertEqual(MissingInfo.text("callback_number").detail,
                       "No caller ID, and the caller gave no number: nobody can call them back")
        XCTAssertEqual(MissingInfo.text("reason").label, "No reason")
    }

    func testBookingWithTitleAndCalendar() throws {
        let booking = try XCTUnwrap(Booking(row: [
            "id": .string("b1"), "call_id": .string("c1"), "start_at": .string("2030-01-08 17:00:00+00"),
            "end_at": .string("2030-01-08 18:30:00+00"), "status": .string("confirmed"),
            "title": .string("Repair visit · Sam Patel"), "calendar_name": .string("Service visits"),
        ]))
        XCTAssertEqual(booking.calendarName, "Service visits")
        let us = Locale(identifier: "en_US")
        let portland = try XCTUnwrap(TimeZone(identifier: "America/Los_Angeles"))
        XCTAssertEqual(BookingDisplay.weekday(booking, locale: us, timeZone: portland), "TUE")
        XCTAssertEqual(BookingDisplay.day(booking, locale: us, timeZone: portland), "8")
        let line = BookingDisplay.line(booking, locale: us, timeZone: portland)
        XCTAssertTrue(line.hasPrefix("Repair visit · Sam Patel · 9:00"), line)
        // The formatter puts its own spaces around the dash and before AM.
        XCTAssertTrue(line.contains("10:30") && line.hasSuffix("AM"), line)
        XCTAssertEqual(BookingDisplay.status(booking), "Confirmed")
        // Without a title: the time alone.
        var untitled = booking
        untitled.title = nil
        XCTAssertTrue(BookingDisplay.line(untitled, locale: us, timeZone: portland).hasPrefix("9:00"))
    }

    func testSentText() throws {
        let text = try XCTUnwrap(TextMessage(row: [
            "id": .string("t1"), "call_id": .string("c1"), "to_number": .string("+15035550142"),
            "template_name": .string("Online booking"), "body": .string("Book here: https://example.com"),
            "status": .string("opted_out"), "created_at": .string("2026-12-03 09:40:00+00"),
        ]))
        XCTAssertEqual(SentTextDisplay.line(text), "Texted “Online booking” to (503) 555-0142")
        XCTAssertEqual(SentTextDisplay.status(text), "Opted out")
        XCTAssertNil(TextMessage(row: ["id": .string("t2")]))
    }
}
