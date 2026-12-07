import SwiftUI

/// What a message or call back lacks for the team to act on it, above the summary: one amber line each, with the
/// sentence the web shows as its tooltip (apps/web/src/call/MissingInfo.tsx).
struct MissingInfoNote: View {
    let call: Call

    var body: some View {
        if !call.missingInfo.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(call.missingInfo, id: \.self) { missing in
                    let text = MissingInfo.text(missing)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(.orange)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(text.label).font(.subheadline.weight(.semibold))
                            Text(text.detail).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("missing-\(missing)")
                }
            }
        }
    }
}

/// The appointments the assistant booked on this call: date tile, title and time, calendar, status
/// (apps/web/src/call/BookingCard.tsx).
struct BookingCards: View {
    @Environment(Store.self) private var store
    let callId: String

    var body: some View {
        let bookings = store.bookings.filter { $0.callId == callId }.sorted { $0.startAt < $1.startAt }
        ForEach(bookings) { booking in
            DetailCard(status: BookingDisplay.status(booking), quiet: booking.status == "cancelled") {
                VStack(spacing: 3) {
                    Text(BookingDisplay.weekday(booking))
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(BookingDisplay.day(booking)).font(.title3.weight(.semibold))
                }
            } content: {
                Text(BookingDisplay.line(booking))
                    .font(.subheadline.weight(.semibold))
                    .strikethrough(booking.status == "cancelled")
                Text(booking.calendarName ?? L("call.booking.calendar"))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .accessibilityIdentifier("booking")
        }
    }
}

/// The texts the assistant sent the caller on this call: which text, the exact words, whether it went out
/// (apps/web/src/call/SentTexts.tsx).
struct SentTextCards: View {
    @Environment(Store.self) private var store
    let callId: String

    var body: some View {
        let texts = store.texts.filter { $0.callId == callId }
        ForEach(texts) { text in
            DetailCard(status: SentTextDisplay.status(text), quiet: text.status != "sent") {
                Image(systemName: "message")
                    .font(.title3)
                    .foregroundStyle(.secondary)
            } content: {
                Text(SentTextDisplay.line(text)).font(.subheadline.weight(.semibold))
                Text(text.body)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
            .accessibilityIdentifier("sentText")
        }
    }
}

/// A booking or a sent text: a tile on the left, the lines, the status on the right.
struct DetailCard<Tile: View, Content: View>: View {
    let status: String
    /// Cancelled, not sent: the status without its dot.
    var quiet = false
    @ViewBuilder let tile: () -> Tile
    @ViewBuilder let content: () -> Content

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            tile()
                .frame(width: 44, height: 46)
                .background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 2) {
                content()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 5) {
                if !quiet {
                    Circle().fill(Color.secondary).frame(width: 6, height: 6)
                }
                Text(status).font(.caption.weight(.medium)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 8).padding(.vertical, 3)
            .overlay(Capsule().strokeBorder(Color(.separator)))
            .fixedSize()
        }
        .padding(12)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
        .accessibilityElement(children: .combine)
    }
}
