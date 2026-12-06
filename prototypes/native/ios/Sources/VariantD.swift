import SwiftUI

// D · Editorial: the day reads like a short briefing. Big serif headlines carry what each call is about, a pull quote
// gives the caller's own words, and the quiet chrome (glass tab bar, glass toolbar) stays out of the way.

struct VariantD: View {
    enum Tab: Hashable { case today, contacts, settings, search }
    let screen: Screen
    @State private var tab: Tab

    init(screen: Screen) {
        self.screen = screen
        _tab = State(initialValue: screen == .contacts ? .contacts : screen == .settings ? .settings : .today)
    }

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab("Today", systemImage: "newspaper.fill", value: Tab.today) {
                DToday(openCall: screen == .call)
            }
            .badge(Demo.needsYou.count)
            SwiftUI.Tab("People", systemImage: "person.2.fill", value: Tab.contacts) {
                NavigationStack { ContactsList(look: .inset) }
            }
            SwiftUI.Tab("Settings", systemImage: "gearshape.fill", value: Tab.settings) {
                NavigationStack { SettingsForm(look: .editorial) }
            }
            SwiftUI.Tab("Search", systemImage: "magnifyingglass", value: Tab.search, role: .search) {
                NavigationStack { SearchCalls() }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
    }
}

private struct DToday: View {
    @State private var path: [Call]

    init(openCall: Bool) {
        _path = State(initialValue: openCall ? [Demo.sarah] : [])
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Wednesday, December 3")
                            .font(.footnote.weight(.semibold))
                            .textCase(.uppercase)
                            .tracking(0.8)
                            .foregroundStyle(.secondary)
                        Text("Four calls need you.")
                            .font(.largeTitle.weight(.bold))
                            .fontDesign(.serif)
                        Text("Maya answered 14 calls since 7 AM. She booked 2 jobs and took 1 message. One caller is waiting for you right now.")
                            .font(.body)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.bottom, 22)

                    ForEach(Demo.needsYou) { call in
                        DStory(call: call)
                            .contentShape(.rect)
                            .onTapGesture { path.append(call) }
                            .contextMenu {
                                Button("Call back", systemImage: "phone") {}
                                Button("Remind me", systemImage: "clock") {}
                                Button("Done", systemImage: "checkmark") {}
                            }
                        Divider().padding(.vertical, 18)
                    }

                    Text("Maya handled")
                        .font(.title2.weight(.bold))
                        .fontDesign(.serif)
                        .padding(.bottom, 10)
                    ForEach(Demo.handled) { call in
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(call.issue).font(.headline).fontDesign(.serif)
                                Text("\(call.name) · \(call.result ?? "")")
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(call.day == "Today" ? call.time : call.day)
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 8)
                        .contentShape(.rect)
                        .onTapGesture { path.append(call) }
                    }
                    Button {
                    } label: {
                        Label("\(Demo.spam.count) spam calls blocked", systemImage: "xmark.bin")
                            .font(.subheadline)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                    .padding(.top, 14)
                }
                .padding(.horizontal, 22)
                .padding(.bottom, 30)
            }
            .navigationTitle("Today")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Calendar", systemImage: "calendar") {}
                }
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                    } label: {
                        Text("MB").font(.footnote.weight(.semibold))
                    }
                }
            }
            .navigationDestination(for: Call.self) { DCallView(call: $0) }
        }
    }
}

private struct DStory: View {
    let call: Call
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                if call.urgent { UrgentTag() }
                if call.missed { MissedTag() }
                if call.unread && !call.urgent { UnreadDot(size: 8) }
                Text("\(call.name) · \(call.time)")
                    .font(.footnote.weight(.semibold))
                    .textCase(.uppercase)
                    .tracking(0.6)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Text(call.issue)
                .font(.title2.weight(.semibold))
                .fontDesign(.serif)
            Text(call.summary)
                .font(.body)
                .foregroundStyle(.secondary)
                .lineLimit(3)
            Label(call.nextStep, systemImage: "arrow.right")
                .font(.subheadline.weight(.semibold))
                .padding(.top, 2)
        }
    }
}

private struct DCallView: View {
    let call: Call
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        if call.urgent { UrgentTag() }
                        Text("\(call.day) · \(call.time) · \(call.duration)")
                            .font(.footnote.weight(.semibold))
                            .textCase(.uppercase)
                            .tracking(0.6)
                            .foregroundStyle(.secondary)
                    }
                    Text(call.issue)
                        .font(.largeTitle.weight(.bold))
                        .fontDesign(.serif)
                    Text("\(call.name), \(call.number)")
                        .font(.headline)
                        .foregroundStyle(.secondary)
                }

                if let quote = call.quote {
                    HStack(spacing: 14) {
                        Rectangle().fill(Brand.ink).frame(width: 3)
                        Text("“\(quote)”")
                            .font(.title3.italic())
                            .fontDesign(.serif)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }

                Text(call.summary)
                    .font(.body)
                    .fontDesign(.serif)
                    .lineSpacing(3)

                VStack(alignment: .leading, spacing: 12) {
                    Text("Next step")
                        .font(.footnote.weight(.semibold))
                        .textCase(.uppercase)
                        .tracking(0.6)
                        .foregroundStyle(.secondary)
                    Text(call.nextStep).font(.title3.weight(.semibold))
                    PrimaryButton(title: "Call \(call.firstName)", symbol: "phone.fill", expand: true)
                }
                .padding(18)
                .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 24))
                .shadow(color: .black.opacity(0.05), radius: 10, y: 3)

                RecordingPlayer(call: call)

                Text("Transcript")
                    .font(.title3.weight(.bold))
                    .fontDesign(.serif)
                TranscriptScript(call: call, serif: true)
            }
            .padding(.horizontal, 22)
            .padding(.bottom, 30)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Share", systemImage: "square.and.arrow.up") {}
            }
            ToolbarItem(placement: .bottomBar) {
                Button("Remind", systemImage: "clock") {}
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button("Mark as done", systemImage: "checkmark") {}
                    .labelStyle(.titleAndIcon)
            }
        }
    }
}
