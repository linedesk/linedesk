import Foundation

/// What a message or call back lacks for the team to act on it (the agent's after-call check;
/// apps/web/src/call/MissingInfo.tsx): the flag's words and the sentence that explains it.
enum MissingInfo {
    static func text(_ missing: String) -> (label: String, detail: String) {
        missing == "reason"
            ? (L("call.missingInfo.reason"), L("call.missingInfo.reasonTitle"))
            : (L("call.missingInfo.callbackNumber"), L("call.missingInfo.callbackNumberTitle"))
    }
}

/// A booking as its card shows it (apps/web/src/call/BookingCard.tsx): "TUE", "17", "9:00 – 10:00 AM".
enum BookingDisplay {
    static func weekday(_ booking: Booking, locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        booking.startAt.formatted(Date.FormatStyle(locale: locale, timeZone: timeZone).weekday(.abbreviated))
            .uppercased(with: locale)
    }

    static func day(_ booking: Booking, locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        booking.startAt.formatted(Date.FormatStyle(locale: locale, timeZone: timeZone).day())
    }

    static func time(_ booking: Booking, locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        let end = max(booking.endAt, booking.startAt)
        return (booking.startAt..<end).formatted(
            Date.IntervalFormatStyle(locale: locale, timeZone: timeZone).hour().minute())
    }

    /// "Repair visit · 9:00 – 10:00 AM", or the time alone for a booking without a title.
    static func line(_ booking: Booking, locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        let time = Self.time(booking, locale: locale, timeZone: timeZone)
        guard let title = booking.title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty else {
            return time
        }
        return L("call.booking.titleAndTime", title, time)
    }

    static func status(_ booking: Booking) -> String {
        switch booking.status {
        case "cancelled": return L("call.booking.cancelled")
        case "rescheduled": return L("call.booking.rescheduled")
        default: return L("call.booking.confirmed")
        }
    }
}

/// A text the assistant sent the caller, as its card shows it (apps/web/src/call/SentTexts.tsx).
enum SentTextDisplay {
    /// "Texted “Online booking” to (503) 555-0142".
    static func line(_ text: TextMessage) -> String {
        L("call.texted.line", text.templateName, Format.phone(text.toNumber))
    }

    static func status(_ text: TextMessage) -> String {
        switch text.status {
        case "sent": return L("call.texted.status.sent")
        case "failed": return L("call.texted.status.failed")
        case "opted_out": return L("call.texted.status.optedOut")
        case "limited": return L("call.texted.status.limited")
        default: return L("call.texted.status.pending")
        }
    }
}
