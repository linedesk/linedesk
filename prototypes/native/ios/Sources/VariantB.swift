import SwiftUI

// B · Cards: what needs Mike comes first as raised cards with their actions on them; what Maya handled is a quiet
// grouped list below. A live call sits in the tab bar's accessory, above the glass tab bar.

struct VariantB: View {
    enum Tab: Hashable { case inbox, contacts, settings, search }
    let screen: Screen
    @State private var tab: Tab
    @State private var path: [Call]

    init(screen: Screen) {
        self.screen = screen
        _tab = State(initialValue: screen == .contacts ? .contacts : screen == .settings ? .settings : .inbox)
        _path = State(initialValue: screen == .call ? [Demo.sarah] : [])
    }

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab("Inbox", systemImage: "tray.fill", value: Tab.inbox) {
                BInbox(path: $path)
            }
            .badge(Demo.needsYou.count)
            SwiftUI.Tab("Contacts", systemImage: "person.2.fill", value: Tab.contacts) {
                NavigationStack { ContactsList(look: .inset) }
            }
            SwiftUI.Tab("Settings", systemImage: "gearshape.fill", value: Tab.settings) {
                NavigationStack { SettingsForm(look: .assistantCard) }
            }
            SwiftUI.Tab("Search", systemImage: "magnifyingglass", value: Tab.search, role: .search) {
                NavigationStack { SearchCalls() }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        // The live call shows while a list is on screen, not over an open call and its actions.
        .modifier(BLiveAccessoryPlace(enabled: tab != .inbox || path.isEmpty))
    }
}

private struct BLiveAccessoryPlace: ViewModifier {
    let enabled: Bool
    func body(content: Content) -> some View {
        if #available(iOS 26.1, *) {
            content.tabViewBottomAccessory(isEnabled: enabled) { BLiveAccessory() }
        } else {
            content.tabViewBottomAccessory { BLiveAccessory() }
        }
    }
}

private struct BLiveAccessory: View {
    var body: some View {
        HStack(spacing: 10) {
            UnreadDot(size: 8)
            VStack(alignment: .leading, spacing: 0) {
                Text("Maya is on a call").font(.subheadline.weight(.semibold))
                Text("(503) 555-0147 · 0:42").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            }
            Spacer()
            Button("Listen", systemImage: "headphones") {}
                .labelStyle(.iconOnly)
            Button("Take over", systemImage: "phone.arrow.down.left") {}
                .labelStyle(.iconOnly)
        }
        .padding(.horizontal, 16)
    }
}

private struct BInbox: View {
    @Binding var path: [Call]

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("Needs you").font(.title2.bold())
                        Text("\(Demo.needsYou.count)").font(.title2).foregroundStyle(.secondary)
                        Spacer()
                    }
                    .padding(.top, 4)

                    ForEach(Demo.needsYou) { call in
                        BCard(call: call)
                            .onTapGesture { path.append(call) }
                            .contextMenu {
                                Button("Call back", systemImage: "phone") {}
                                Button("Remind me", systemImage: "clock") {}
                                Button("Done", systemImage: "checkmark") {}
                            }
                    }

                    HStack(alignment: .firstTextBaseline) {
                        Text("Handled by Maya").font(.title3.bold())
                        Text("\(Demo.handled.count)").font(.title3).foregroundStyle(.secondary)
                        Spacer()
                        Button("All") {}.font(.subheadline)
                    }
                    .padding(.top, 14)

                    VStack(spacing: 0) {
                        ForEach(Array(Demo.handled.prefix(4).enumerated()), id: \.element.id) { index, call in
                            if index > 0 { Divider().padding(.leading, 16) }
                            BHandledRow(call: call)
                                .contentShape(.rect)
                                .onTapGesture { path.append(call) }
                        }
                    }
                    .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 22))

                    HStack {
                        Label("Spam", systemImage: "xmark.bin")
                        Spacer()
                        Text("\(Demo.spam.count) blocked").foregroundStyle(.secondary)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .font(.subheadline)
                    .padding(16)
                    .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 22))
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Inbox")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        ForEach(CallState.allCases) { state in
                            Button(state.longTitle, systemImage: state.symbol) {}
                        }
                    } label: {
                        Image(systemName: "line.3.horizontal.decrease")
                    }
                }
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                    } label: {
                        Text("MB").font(.footnote.weight(.semibold))
                    }
                }
            }
            .navigationDestination(for: Call.self) { BCallView(call: $0) }
        }
    }
}

private struct BCard: View {
    let call: Call
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                if call.urgent { UrgentTag() }
                if call.missed { MissedTag() }
                if call.unread && !call.urgent { UnreadDot() }
                Text(call.name).font(.subheadline.weight(.semibold))
                if call.calls > 1 {
                    Text("· \(call.calls) calls").font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Text(call.time).font(.subheadline).foregroundStyle(.secondary)
            }
            Text(call.issue).font(.title3.bold())
            Text(call.summary)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(3)
            Label(call.nextStep, systemImage: "arrow.turn.down.right")
                .font(.footnote.weight(.semibold))
            HStack(spacing: 8) {
                PrimaryButton(title: "Call back", symbol: "phone.fill")
                Button {
                } label: {
                    Image(systemName: "clock").frame(height: 22)
                }
                .buttonStyle(.glass)
                .controlSize(.large)
                .accessibilityLabel("Remind")
                Spacer()
                Button {
                } label: {
                    Image(systemName: "checkmark").frame(height: 22)
                }
                .buttonStyle(.glass)
                .controlSize(.large)
                .accessibilityLabel("Done")
            }
            .padding(.top, 2)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 26))
        .shadow(color: .black.opacity(0.06), radius: 12, y: 4)
    }
}

private struct BHandledRow: View {
    let call: Call
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(call.issue).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text("\(call.name) · \(call.day == "Today" ? call.time : call.day)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            if let result = call.result {
                Text(result)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.trailing)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }
}

private struct BCallView: View {
    let call: Call
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        if call.urgent { UrgentTag() }
                        Text("\(call.day), \(call.time) · \(call.duration)")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    Text(call.issue).font(.largeTitle.bold())
                    HStack(spacing: 10) {
                        Avatar(initials: call.initials, size: 40)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(call.name).font(.headline)
                            Text(call.number).font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Message", systemImage: "message.fill") {}
                            .labelStyle(.iconOnly)
                            .buttonStyle(.glass)
                            .buttonBorderShape(.circle)
                    }
                }
                .padding(.horizontal, 4)

                BSection(title: "Next step", symbol: "arrow.turn.down.right") {
                    Text(call.nextStep).font(.title3.weight(.semibold))
                    if let address = call.address {
                        Label(address, systemImage: "mappin.and.ellipse")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }

                BSection(title: "Summary", symbol: "text.alignleft") {
                    Text(call.summary).font(.body)
                }

                BSection(title: "Recording", symbol: "waveform") {
                    RecordingPlayer(call: call)
                }

                BSection(title: "Transcript", symbol: "text.bubble") {
                    TranscriptBubbles(call: call)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .background(Color(.systemGroupedBackground))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Mark as unread", systemImage: "envelope.badge") {}
                    Button("Assign", systemImage: "person.crop.circle.badge.plus") {}
                    Button("Mark as spam", systemImage: "xmark.bin", role: .destructive) {}
                } label: {
                    Image(systemName: "ellipsis")
                }
            }
        }
        .safeAreaBar(edge: .bottom) {
            GlassEffectContainer(spacing: 12) {
                HStack(spacing: 12) {
                    Button {
                    } label: {
                        Label("Remind", systemImage: "clock")
                            .labelStyle(.iconOnly)
                            .frame(width: 52, height: 52)
                    }
                    .glassEffect(.regular.interactive(), in: .circle)
                    Button {
                    } label: {
                        Label("Call back", systemImage: "phone.fill")
                            .font(.headline)
                            .foregroundStyle(Brand.onInk)
                            .frame(maxWidth: .infinity)
                            .frame(height: 52)
                    }
                    .glassEffect(.regular.tint(Brand.ink).interactive(), in: .capsule)
                    Button {
                    } label: {
                        Label("Done", systemImage: "checkmark")
                            .labelStyle(.iconOnly)
                            .frame(width: 52, height: 52)
                    }
                    .glassEffect(.regular.interactive(), in: .circle)
                }
                .font(.title3)
                .foregroundStyle(Brand.ink)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 4)
        }
    }
}

private struct BSection<Content: View>: View {
    let title: String
    let symbol: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(title, systemImage: symbol)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 22))
        .shadow(color: .black.opacity(0.04), radius: 8, y: 2)
    }
}
