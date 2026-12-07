import SwiftUI

/// Search over every call: caller, number, title, summary and transcript.
struct SearchScreen: View {
    @Environment(Store.self) private var store
    @State private var query = ""

    private var results: [Call] {
        let all = store.calls.filter { $0.deletedAt == nil }.sorted { $0.startedAt > $1.startedAt }
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return Array(all.prefix(20)) }
        let digits = q.filter(\.isNumber)
        return all.filter { call in
            let contact = store.contact(of: call)
            return Inbox.callerName(call, contact: contact).localizedCaseInsensitiveContains(q)
                || (call.title ?? "").localizedCaseInsensitiveContains(q)
                || (call.summary ?? "").localizedCaseInsensitiveContains(q)
                || (digits.count >= 3 && call.fromNumber.contains(digits))
                || (store.segments[call.id] ?? []).contains { $0.text.localizedCaseInsensitiveContains(q) }
        }
    }

    var body: some View {
        List {
            Section(L(query.isEmpty ? "search.recent" : "search.calls")) {
                ForEach(results) { call in
                    NavigationLink(value: call.id) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Inbox.title(call)).font(.headline).lineLimit(1)
                            Text(L(
                                "search.line", Inbox.callerName(call, contact: store.contact(of: call)),
                                Format.callTime(call.startedAt)))
                                .font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                }
            }
        }
        .overlay {
            if !query.isEmpty, results.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .readableWidth(720)
        .navigationTitle(L("tab.search"))
        .searchable(text: $query, prompt: L("inbox.search.placeholder"))
        .navigationDestination(for: String.self) { CallPage(callId: $0, view: nil, path: .constant([])) }
    }
}
