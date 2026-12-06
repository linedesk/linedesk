import SwiftUI

// Pieces every design version uses: brand colours, marks, the recording player, transcripts, contacts and settings.

enum Brand {
    /// Black in light mode, white in dark mode: the primary colour (buttons, selection, focus). It follows the app's
    /// appearance, not the local one: Liquid Glass over dark content switches its own content to dark, and a black
    /// Call back button must stay black there.
    static let ink = Color(uiColor: UIColor { _ in appIsDark ? .white : .black })
    /// Text on an ink background.
    static let onInk = Color(uiColor: UIColor { _ in appIsDark ? .black : .white })
    private static var appIsDark: Bool { UIScreen.main.traitCollection.userInterfaceStyle == .dark }
    /// Green only for live and unread.
    static let live = Color.green
    /// Red only for urgent, missed, failed and destructive.
    static let urgent = Color.red
}

struct UnreadDot: View {
    var size: CGFloat = 9
    var body: some View {
        Circle().fill(Brand.live).frame(width: size, height: size)
            .accessibilityLabel("Unread")
    }
}

struct UrgentTag: View {
    var body: some View {
        Text("Urgent")
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(Brand.urgent)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Brand.urgent.opacity(0.12), in: .capsule)
    }
}

struct MissedTag: View {
    var body: some View {
        Label("Missed", systemImage: "phone.down.fill")
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(Brand.urgent)
    }
}

/// The mark in front of a row: urgent, missed or unread; empty otherwise (keeps the column).
struct StatusGlyph: View {
    let call: Call
    var body: some View {
        Group {
            if call.urgent {
                Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Brand.urgent)
            } else if call.missed {
                Image(systemName: "phone.down.circle.fill").foregroundStyle(Brand.urgent)
            } else if call.unread {
                UnreadDot()
            } else {
                Color.clear
            }
        }
        .font(.body)
        .frame(width: 20)
    }
}

struct Avatar: View {
    let initials: String
    var size: CGFloat = 36
    var body: some View {
        Text(initials)
            .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
            .foregroundStyle(.secondary)
            .frame(width: size, height: size)
            .background(Color(.systemGray5), in: .circle)
    }
}

/// Primary action: black glass (white in dark mode).
struct PrimaryButton: View {
    let title: String
    let symbol: String
    var expand = false
    var body: some View {
        Button {
        } label: {
            Label(title, systemImage: symbol)
                .font(.body.weight(.semibold))
                .foregroundStyle(Brand.onInk)
                .frame(maxWidth: expand ? .infinity : nil)
        }
        .buttonStyle(.glassProminent)
        .tint(Brand.ink)
        .controlSize(.large)
    }
}

struct Waveform: View {
    var progress: Double = 0.28
    var bars = 48
    var height: CGFloat = 30
    var body: some View {
        HStack(alignment: .center, spacing: 2) {
            ForEach(0..<bars, id: \.self) { i in
                Capsule()
                    .fill(Double(i) / Double(bars) < progress ? Brand.ink : Color.secondary.opacity(0.35))
                    .frame(maxWidth: .infinity)
                    .frame(height: barHeight(i))
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }

    private func barHeight(_ i: Int) -> CGFloat {
        let v = abs(sin(Double(i) * 0.71) * cos(Double(i) * 0.23)) * 0.8 + abs(sin(Double(i) * 1.9)) * 0.2
        return 4 + CGFloat(v) * (height - 4)
    }
}

struct RecordingPlayer: View {
    let call: Call
    var body: some View {
        HStack(spacing: 14) {
            Button {
            } label: {
                Image(systemName: "play.fill")
                    .font(.title3)
                    .frame(width: 36, height: 36)
            }
            .buttonStyle(.glass)
            .buttonBorderShape(.circle)
            .accessibilityLabel("Play recording")
            VStack(alignment: .leading, spacing: 6) {
                Waveform()
                HStack {
                    Text("0:37")
                    Spacer()
                    Text(call.duration)
                }
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
            }
            Menu {
                Button("0.75×") {}
                Button("1×") {}
                Button("1.5×") {}
                Button("2×") {}
            } label: {
                Text("1×").font(.footnote.weight(.semibold)).monospacedDigit()
            }
        }
    }
}

/// The transcript as messages: Maya on the right in ink, the caller on the left in grey.
struct TranscriptBubbles: View {
    let call: Call
    var body: some View {
        VStack(spacing: 10) {
            ForEach(call.transcript) { line in
                switch line.speaker {
                case .event:
                    Label(line.text, systemImage: line.text.contains("urgent") ? "exclamationmark.circle" : "phone")
                        .font(.caption)
                        .foregroundStyle(line.text.contains("urgent") ? Brand.urgent : .secondary)
                        .frame(maxWidth: .infinity)
                case .maya:
                    HStack {
                        Spacer(minLength: 48)
                        Text(line.text)
                            .font(.subheadline)
                            .foregroundStyle(Brand.onInk)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(Brand.ink, in: .rect(cornerRadius: 18))
                    }
                case .caller:
                    HStack {
                        Text(line.text)
                            .font(.subheadline)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(Color(.systemGray5), in: .rect(cornerRadius: 18))
                        Spacer(minLength: 48)
                    }
                }
            }
        }
    }
}

/// The transcript as a script: speaker and time above each line.
struct TranscriptScript: View {
    let call: Call
    var serif = false
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(call.transcript.filter { $0.speaker != .event }) { line in
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(line.speaker == .maya ? "Maya" : call.firstName)
                            .font(.caption.weight(.semibold))
                            .textCase(.uppercase)
                            .tracking(0.6)
                        Text(line.at).font(.caption.monospacedDigit()).foregroundStyle(.tertiary)
                    }
                    .foregroundStyle(.secondary)
                    Text(line.text)
                        .font(serif ? .body : .subheadline)
                        .fontDesign(serif ? .serif : .default)
                }
            }
        }
    }
}

struct FactRow: View {
    let label: String
    let value: String
    var body: some View {
        LabeledContent(label, value: value)
            .font(.subheadline)
    }
}

/// The primary action in a bottom toolbar: an ink capsule with icon and words (a toolbar shows a Label as icon only).
struct ToolbarPrimary: ToolbarContent {
    let title: String
    let symbol: String
    var body: some ToolbarContent {
        ToolbarItem(placement: .bottomBar) {
            Button {
            } label: {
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
        }
        .sharedBackgroundVisibility(.hidden)
    }
}

// MARK: - Contacts

enum ContactsLook { case plain, inset }

struct ContactRow: View {
    let contact: Contact
    var body: some View {
        HStack(spacing: 12) {
            Avatar(initials: contact.initials)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(contact.name).font(.headline)
                    if contact.kind != "Customer" {
                        Text(contact.kind)
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6).padding(.vertical, 1)
                            .background(Color(.systemGray6), in: .capsule)
                    }
                }
                Text("\(contact.last) · \(contact.when)")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            if let upcoming = contact.upcoming {
                VStack(alignment: .trailing, spacing: 1) {
                    Text(upcoming).font(.footnote.weight(.semibold)).monospacedDigit()
                    Text("Booked").font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 2)
    }
}

struct ContactsList: View {
    var look: ContactsLook = .plain
    @State private var query = ""

    private var groups: [(String, [Contact])] {
        let shown = Demo.contacts.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
        let byLetter = Dictionary(grouping: shown) { String($0.name.prefix(1)) }
        return byLetter.keys.sorted().map { ($0, byLetter[$0]!) }
    }

    var body: some View {
        list
            .searchable(text: $query, prompt: "Name, number or call")
            .navigationTitle("Contacts")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Import", systemImage: "square.and.arrow.down") {}
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New contact", systemImage: "plus") {}
                }
            }
    }

    @ViewBuilder private var list: some View {
        let content = ForEach(groups, id: \.0) { letter, items in
            Section(letter) {
                ForEach(items) { contact in
                    ContactRow(contact: contact)
                        .swipeActions {
                            Button("Call", systemImage: "phone.fill") {}.tint(Brand.ink)
                        }
                        .contextMenu {
                            Button("Call", systemImage: "phone") {}
                            Button("Send text", systemImage: "message") {}
                            Button("Copy number", systemImage: "doc.on.doc") {}
                        }
                }
            }
        }
        if look == .plain {
            List { content }.listStyle(.plain)
        } else {
            List { content }.listStyle(.insetGrouped)
        }
    }
}

// MARK: - Settings

enum SettingsLook { case standard, assistantCard, editorial }

struct SettingsForm: View {
    var look: SettingsLook = .standard
    @State private var vacation = false
    @State private var recordingNotice = true
    @State private var aiDisclosure = true
    @State private var urgentPush = true
    @State private var summary = true

    var body: some View {
        Form {
            header
            Section("Assistant") {
                NavigationLink {} label: { row("Voice", "waveform", "Ava · warm") }
                NavigationLink {} label: { row("Greeting", "text.bubble", "Default") }
                NavigationLink {} label: { row("Business hours", "clock", "Mon–Fri 7–6") }
                NavigationLink {} label: { row("Services and prices", "list.bullet", "6") }
                Toggle(isOn: $vacation) { Label("Vacation mode", systemImage: "sun.horizon") }
            }
            Section {
                Toggle(isOn: $recordingNotice) { Label("Recording notice", systemImage: "record.circle") }
                Toggle(isOn: $aiDisclosure) { Label("Say Maya is an AI assistant", systemImage: "sparkles") }
            } header: {
                Text("On every call")
            } footer: {
                Text("Laws differ by state. You decide what Maya says at the start of a call.")
            }
            Section("Phone and calendar") {
                NavigationLink {} label: { row("Number", "phone", Demo.line) }
                NavigationLink {} label: { row("Calendar", "calendar", "Brightwater Jobs") }
                NavigationLink {} label: { row("Hand over to", "person.wave.2", "Mike") }
            }
            Section("Notifications") {
                Toggle(isOn: $urgentPush) { Label("Urgent calls", systemImage: "bell.badge") }
                Toggle(isOn: $summary) { Label("Daily summary at 6 PM", systemImage: "envelope") }
            }
            Section {
                Button("Sign out", role: .destructive) {}
            }
        }
        .navigationTitle("Settings")
    }

    private func row(_ title: String, _ symbol: String, _ value: String) -> some View {
        LabeledContent {
            Text(value)
        } label: {
            Label(title, systemImage: symbol)
        }
    }

    @ViewBuilder private var header: some View {
        switch look {
        case .standard:
            Section {
                NavigationLink {} label: {
                    HStack(spacing: 14) {
                        Avatar(initials: "MB", size: 56)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Demo.owner).font(.title3.weight(.semibold))
                            Text(Demo.business).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        case .assistantCard:
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label {
                            Text("Answering calls")
                        } icon: {
                            UnreadDot(size: 8)
                        }
                        .font(.subheadline.weight(.semibold))
                        Spacer()
                        Text(Demo.line).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    Text("Maya").font(.largeTitle.bold())
                    Text("Answers for \(Demo.business). 14 calls today, 3 for you.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    HStack {
                        Button("Start test call", systemImage: "phone.arrow.up.right") {}
                            .buttonStyle(.glass)
                        Spacer()
                    }
                }
                .padding(.vertical, 6)
            }
        case .editorial:
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text(Demo.business)
                        .font(.title2.weight(.bold))
                        .fontDesign(.serif)
                    Text("Maya answers \(Demo.line) around the clock. Mike Brennan gets what needs a person.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 6)
            }
        }
    }
}

// MARK: - Search

struct SearchCalls: View {
    @State private var query = ""
    var body: some View {
        List {
            Section(query.isEmpty ? "Recent" : "Calls") {
                ForEach(Demo.all.filter {
                    query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) || $0.issue.localizedCaseInsensitiveContains(query)
                }) { call in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(call.issue).font(.headline)
                        Text("\(call.name) · \(call.day), \(call.time)").font(.subheadline).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("Search")
        .searchable(text: $query, prompt: "Calls, people, numbers")
    }
}
