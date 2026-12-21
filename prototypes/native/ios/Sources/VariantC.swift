import SwiftUI

// C · Triage: one stack, no tab bar. A segmented control picks the view; the call in focus is marked and a floating
// glass bar acts on it (Call back, Remind, Done), so the inbox is worked top to bottom like the desktop's keyboard flow.
// Contacts and settings sit behind the toolbar buttons.

private enum CRoute: Hashable {
    case call(Call)
    case contacts
    case settings
}

struct VariantC: View {
    let screen: Screen
    @State private var path: [CRoute]
    @State private var view: CallState = .needsYou
    @State private var query = ""
    @State private var focused: Call = Demo.sarah

    init(screen: Screen) {
        self.screen = screen
        let start: [CRoute] = switch screen {
        case .inbox: []
        case .call: [.call(Demo.sarah)]
        case .contacts: [.contacts]
        case .settings: [.settings]
        }
        _path = State(initialValue: start)
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Picker("View", selection: $view) {
                    Text("Needs you \(Demo.needsYou.count)").tag(CallState.needsYou)
                    Text("Handled \(Demo.handled.count)").tag(CallState.handled)
                    Text("Spam \(Demo.spam.count)").tag(CallState.spam)
                }
                .pickerStyle(.segmented)
                .listRowSeparator(.hidden)
                .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 8, trailing: 16))
                ForEach(Demo.calls(view)) { call in
                    CRow(call: call, focused: call == focused)
                        .listRowBackground(call == focused ? Color(.systemGray5) : Color.clear)
                        .contentShape(.rect)
                        .onTapGesture { path.append(.call(call)) }
                        .swipeActions(edge: .leading) {
                            Button("Call back", systemImage: "phone.fill") {}.tint(Brand.ink)
                        }
                        .swipeActions(edge: .trailing) {
                            Button("Done", systemImage: "checkmark") {}.tint(Brand.ink)
                            Button("Remind", systemImage: "clock") {}.tint(.gray)
                        }
                        .contextMenu {
                            Button("Call back", systemImage: "phone") {}
                            Button("Remind me", systemImage: "clock") {}
                            Button("Done", systemImage: "checkmark") {}
                        }
                }
            }
            .listStyle(.plain)
            .searchable(text: $query, prompt: "Search calls")
            .navigationTitle("Inbox")
            .navigationBarTitleDisplayMode(.large)
            .safeAreaBar(edge: .bottom) {
                if view == .needsYou { CTriageBar(call: focused) }
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Settings", systemImage: "person.crop.circle") { path.append(.settings) }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Contacts", systemImage: "person.2") { path.append(.contacts) }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New call", systemImage: "phone.badge.plus") {}
                }
            }
            .navigationDestination(for: CRoute.self) { route in
                switch route {
                case .call(let call): CCallView(call: call)
                case .contacts: ContactsList(look: .plain)
                case .settings: SettingsForm(look: .standard)
                }
            }
        }
    }
}

private struct CRow: View {
    let call: Call
    let focused: Bool
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            StatusGlyph(call: call)
                .padding(.top, 1)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(call.issue)
                        .font(.body.weight(call.unread || call.urgent ? .semibold : .regular))
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(call.day == "Today" ? call.time : call.day)
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                HStack(spacing: 4) {
                    Text(call.name)
                    if call.calls > 1 { Text("(\(call.calls))") }
                    Text("·")
                    Text(call.result ?? call.nextStep).lineLimit(1)
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }
}

private struct CTriageBar: View {
    let call: Call
    var body: some View {
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(call.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(call.number).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                .padding(.leading, 18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(height: 54)
                .glassEffect(.regular, in: .capsule)

                Button {
                } label: {
                    Image(systemName: "clock").frame(width: 54, height: 54)
                }
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("Remind")

                Button {
                } label: {
                    Image(systemName: "checkmark").frame(width: 54, height: 54)
                }
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("Done")

                Button {
                } label: {
                    Image(systemName: "phone.fill")
                        .foregroundStyle(Brand.onInk)
                        .frame(width: 54, height: 54)
                }
                .glassEffect(.regular.tint(Brand.ink).interactive(), in: .circle)
                .accessibilityLabel("Call back")
            }
            .font(.title3)
            .foregroundStyle(Brand.ink)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 4)
    }
}

private struct CCallView: View {
    let call: Call
    @State private var showAll = false
    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        if call.urgent { UrgentTag() }
                        Text("\(call.day), \(call.time) · \(call.duration) · Maya")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    Text(call.issue).font(.title2.bold())
                    Text("\(call.name) · \(call.number)").font(.subheadline).foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            }
            Section("Next step") {
                Label(call.nextStep, systemImage: "arrow.turn.down.right").font(.headline)
            }
            Section("Summary") {
                Text(call.summary).font(.subheadline)
                if let address = call.address {
                    LabeledContent("Address", value: address).font(.subheadline)
                }
                LabeledContent("Customer", value: "Since 2023 · 3 calls").font(.subheadline)
            }
            Section("Recording") {
                RecordingPlayer(call: call).padding(.vertical, 4)
            }
            Section("Transcript") {
                ForEach(call.transcript.filter { $0.speaker != .event }.prefix(showAll ? 99 : 3)) { line in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(line.speaker == .maya ? "Maya" : call.firstName)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .frame(width: 48, alignment: .leading)
                        Text(line.text).font(.subheadline)
                    }
                }
                Button(showAll ? "Show less" : "Show full transcript") { showAll.toggle() }
                    .font(.subheadline)
            }
        }
        .listStyle(.insetGrouped)
        .listSectionSpacing(.compact)
        .navigationTitle("1 of \(Demo.needsYou.count)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Previous", systemImage: "chevron.up") {}
                Button("Next", systemImage: "chevron.down") {}
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Remind", systemImage: "clock") {}
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Done", systemImage: "checkmark") {}
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarPrimary(title: "Call back", symbol: "phone.fill")
        }
    }
}
