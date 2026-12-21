import SwiftUI

// A · Classic: a Mail-like list in a glass tab bar. The view (Needs you, Handled, Spam) is the title menu; one call
// opens like a message, with its actions in the bottom toolbar.

struct VariantA: View {
    enum Tab: Hashable { case inbox, contacts, settings, search }
    let screen: Screen
    @State private var tab: Tab

    init(screen: Screen) {
        self.screen = screen
        _tab = State(initialValue: screen == .contacts ? .contacts : screen == .settings ? .settings : .inbox)
    }

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab("Inbox", systemImage: "tray.fill", value: Tab.inbox) {
                AInbox(openCall: screen == .call)
            }
            .badge(Demo.needsYou.count)
            SwiftUI.Tab("Contacts", systemImage: "person.2.fill", value: Tab.contacts) {
                NavigationStack { ContactsList(look: .plain) }
            }
            SwiftUI.Tab("Settings", systemImage: "gearshape.fill", value: Tab.settings) {
                NavigationStack { SettingsForm(look: .standard) }
            }
            SwiftUI.Tab("Search", systemImage: "magnifyingglass", value: Tab.search, role: .search) {
                NavigationStack { SearchCalls() }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
    }
}

private struct AInbox: View {
    @State private var view: CallState = .needsYou
    @State private var path: [Call]

    init(openCall: Bool) {
        _path = State(initialValue: openCall ? [Demo.sarah] : [])
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                ForEach(Demo.calls(view)) { call in
                    NavigationLink(value: call) { ARow(call: call) }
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
                            Button("Mark as read", systemImage: "envelope.open") {}
                            Divider()
                            Button("Mark as spam", systemImage: "xmark.bin", role: .destructive) {}
                        } preview: {
                            ACallPreview(call: call)
                        }
                }
            }
            .listStyle(.plain)
            .navigationTitle(view.title)
            .navigationSubtitle("Maya answered 14 calls today")
            .toolbarTitleMenu {
                Picker("View", selection: $view) {
                    ForEach(CallState.allCases) { state in
                        Label(state.longTitle, systemImage: state.symbol).tag(state)
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Filter", systemImage: "line.3.horizontal.decrease") {}
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Select") {}
                }
            }
            .navigationDestination(for: Call.self) { ACallView(call: $0) }
        }
    }
}

private struct ARow: View {
    let call: Call
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Group {
                if call.unread { UnreadDot() } else { Color.clear.frame(width: 9, height: 9) }
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(call.name).font(.headline).lineLimit(1)
                    if call.calls > 1 {
                        Text("\(call.calls)").font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text(call.day == "Today" ? call.time : call.day)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                HStack(spacing: 6) {
                    if call.urgent { UrgentTag() }
                    if call.missed { MissedTag() }
                    Text(call.issue).font(.subheadline.weight(.medium)).lineLimit(1)
                }
                Text(call.summary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .padding(.vertical, 4)
    }
}

private struct ACallPreview: View {
    let call: Call
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(call.issue).font(.title3.bold())
            Text(call.summary).font(.subheadline)
        }
        .padding()
        .frame(width: 320)
    }
}

private struct ACallView: View {
    let call: Call
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(call.day), \(call.time) · \(call.duration) · Maya answered")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 6) {
                        if call.urgent { UrgentTag() }
                        if call.missed { MissedTag() }
                    }
                    Text(call.issue)
                        .font(.title.bold())
                    HStack(spacing: 10) {
                        Avatar(initials: call.initials, size: 32)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(call.name).font(.subheadline.weight(.semibold))
                            Text(call.number).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.top, 4)
                }

                Divider()

                Text(call.summary).font(.body)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Next step").font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
                    Text(call.nextStep).font(.headline)
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))

                if let address = call.address {
                    VStack(spacing: 8) {
                        FactRow(label: "Address", value: address)
                        Divider()
                        FactRow(label: "Customer", value: "Since 2023 · 3 calls")
                    }
                }

                RecordingPlayer(call: call)
                    .padding(.vertical, 4)

                Text("Transcript").font(.headline)
                TranscriptBubbles(call: call)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Previous", systemImage: "chevron.up") {}
                Button("Next", systemImage: "chevron.down") {}
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Done", systemImage: "checkmark") {}
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Remind", systemImage: "clock") {}
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarPrimary(title: "Call back", symbol: "phone.fill")
        }
    }
}
