import SwiftUI

/// The brand's few colours (docs/design-principles.md): black primary, green only for live and unread, red only for
/// urgent and missed.
enum Brand {
    /// Black in light mode, white in dark mode: buttons, selection, the assistant's lines.
    static let ink = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .white : .black })
    /// Text on ink.
    static let onInk = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .black : .white })
    static let live = Color.green
    static let urgent = Color.red
}

struct UnreadDot: View {
    var size: CGFloat = 9
    var body: some View {
        Circle().fill(Brand.live).frame(width: size, height: size)
            .accessibilityLabel(L("inbox.row.unread"))
    }
}

struct UrgentTag: View {
    var body: some View {
        // White on solid red: readable on a white row and on a selected (black) one alike.
        Text(L("inbox.status.urgent"))
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(.white)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Brand.urgent, in: .capsule)
    }
}

struct MissedTag: View {
    var body: some View {
        Text("\(Image(systemName: "phone.down.fill")) \(L("inbox.status.missed"))")
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(Brand.urgent)
    }
}

struct LiveTag: View {
    var body: some View {
        Text(L("inbox.status.live"))
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(Brand.live)
    }
}

/// The tags in front of a call's title: live, urgent, missed.
struct CallTags: View {
    let call: Call
    let status: CallStatus
    var body: some View {
        if call.isLive { LiveTag() }
        if call.isUrgent { UrgentTag() }
        if status == .missed { MissedTag() }
    }
}

struct Avatar: View {
    let name: String?
    var size: CGFloat = 36
    var body: some View {
        Text(Format.initials(name))
            .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
            .foregroundStyle(.secondary)
            .frame(width: size, height: size)
            .background(Color(.systemGray5), in: .circle)
            .accessibilityHidden(true)
    }
}

/// The primary action in a bottom toolbar: an ink capsule with icon and words (a toolbar shows a Label as icon only).
struct ToolbarPrimary: ToolbarContent {
    let title: String
    let symbol: String
    let action: () -> Void
    var body: some ToolbarContent {
        ToolbarItem(placement: .bottomBar) {
            Button(action: action) {
                // One Text with the symbol inside: a toolbar keeps a Text, but drops the words of a Label or an HStack.
                Text("\(Image(systemName: symbol))  \(title)")
                    .font(.body.weight(.semibold))
                    .fixedSize()
                    .foregroundStyle(Brand.onInk)
                    .padding(.horizontal, 18)
                    .frame(height: 44)
                    .background(Brand.ink, in: .capsule)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("callBack")
        }
        .sharedBackgroundVisibility(.hidden)
    }
}

/// An empty list's words, centred.
struct EmptyNote: View {
    let title: String
    var line: String?
    var symbol = "tray"
    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: symbol)
        } description: {
            if let line { Text(line) }
        }
    }
}

/// Opens the phone's dialer for a number (`tel:`), never for spam or a blocked caller.
struct Dialer {
    static func url(_ e164: String) -> URL? {
        URL(string: "tel:" + e164.filter { $0.isNumber || $0 == "+" })
    }
}

/// Keeps a list or form at a readable width on a wide screen (iPad, the open iPhone Duo): the background stays full
/// width, the rows sit in the middle. On a phone it changes nothing.
struct ReadableWidth: ViewModifier {
    let maxWidth: CGFloat
    @State private var frame = Frame()

    struct Frame: Equatable {
        var width: CGFloat = 0
        var leading: CGFloat = 0
        var trailing: CGFloat = 0
    }

    func body(content: Content) -> some View {
        // Content margins count from the view's own edges, also where a safe area covers it (in a split view's
        // detail the page runs under the floating sidebar): the side margin is the safe area plus half the rest.
        let side = frame.width > maxWidth + 40 ? (frame.width - maxWidth) / 2 : nil
        content
            .contentMargins(.leading, side.map { $0 + frame.leading }, for: .scrollContent)
            .contentMargins(.trailing, side.map { $0 + frame.trailing }, for: .scrollContent)
            .onGeometryChange(for: Frame.self) { proxy in
                Frame(width: proxy.size.width, leading: proxy.safeAreaInsets.leading,
                      trailing: proxy.safeAreaInsets.trailing)
            } action: { frame = $0 }
    }
}

extension View {
    func readableWidth(_ maxWidth: CGFloat = 680) -> some View { modifier(ReadableWidth(maxWidth: maxWidth)) }
}
