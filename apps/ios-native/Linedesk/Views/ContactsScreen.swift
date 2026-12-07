import SwiftUI

/// The Contacts tab: on a phone a stack; on a wide screen (iPad, the open iPhone Duo) the list on the left and the
/// open contact on the right, as in the inbox.
struct ContactsTab: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Binding var selected: Contact?

    var body: some View {
        if sizeClass == .regular {
            NavigationSplitView {
                ContactsScreen(selection: $selected)
            } detail: {
                NavigationStack {
                    Group {
                        if let contact = selected {
                            ContactPage(contactId: contact.id).id(contact.id)
                        } else {
                            EmptyNote(title: L("contacts.noneOpen"), symbol: "person.crop.circle")
                        }
                    }
                    .navigationDestination(for: String.self) { CallPage(callId: $0, view: nil, path: .constant([])) }
                }
            }
        } else {
            NavigationStack {
                ContactsScreen(selection: nil)
                    .navigationDestination(for: Contact.self) { ContactPage(contactId: $0.id) }
                    .navigationDestination(for: String.self) { CallPage(callId: $0, view: nil, path: .constant([])) }
            }
        }
    }
}

/// Everyone who called, by letter, searchable; a swipe calls them.
struct ContactsScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    /// Set in the split view: the row opens on the right instead of being pushed.
    var selection: Binding<Contact?>?
    @State private var query = ""

    private var shown: [Contact] {
        let digits = query.filter(\.isNumber)
        return store.contacts.values
            .filter { $0.deletedAt == nil && $0.mergedInto == nil }
            .filter {
                query.isEmpty || $0.displayName.localizedCaseInsensitiveContains(query)
                    || (!digits.isEmpty && $0.phone.contains(digits))
                    || ($0.company ?? "").localizedCaseInsensitiveContains(query)
            }
            .sorted { $0.displayName.localizedCaseInsensitiveCompare($1.displayName) == .orderedAscending }
    }

    private var groups: [(String, [Contact])] {
        let byLetter = Dictionary(grouping: shown) { contact -> String in
            guard let first = contact.name?.first, first.isLetter else { return "#" }
            return String(first).uppercased()
        }
        return byLetter.keys.sorted { a, b in a == "#" ? false : (b == "#" ? true : a < b) }.map { ($0, byLetter[$0]!) }
    }

    var body: some View {
        List(selection: selection) {
            ForEach(groups, id: \.0) { letter, items in
                Section(letter) {
                    ForEach(items) { contact in
                        NavigationLink(value: contact) {
                            ContactRow(contact: contact)
                        }
                        .swipeActions {
                            if contact.blockedAt == nil, let url = Dialer.url(contact.phone) {
                                Button(L("contacts.call"), systemImage: "phone.fill") { openURL(url) }.tint(Brand.ink)
                            }
                        }
                        .contextMenu {
                            if contact.blockedAt == nil, let url = Dialer.url(contact.phone) {
                                Button(L("contacts.call"), systemImage: "phone") { openURL(url) }
                            }
                            Button(L("contacts.copyNumber"), systemImage: "doc.on.doc") {
                                UIPasteboard.general.string = contact.phone
                            }
                        }
                    }
                }
            }
        }
        .listStyle(.plain)
        .overlay {
            if store.loaded, groups.isEmpty {
                EmptyNote(title: L(query.isEmpty ? "contacts.empty" : "contacts.noMatch"), symbol: "person.2")
            }
        }
        .refreshable { await store.refresh() }
        .searchable(text: $query, prompt: L("contacts.search"))
        .navigationTitle(L("tab.contacts"))
    }
}

struct ContactRow: View {
    @Environment(Store.self) private var store
    let contact: Contact

    var body: some View {
        let last = store.calls.filter { $0.contactId == contact.id && $0.deletedAt == nil }.max { $0.startedAt < $1.startedAt }
        HStack(spacing: 12) {
            Avatar(name: contact.name)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(contact.displayName).font(.headline).lineLimit(1)
                    if contact.blockedAt != nil {
                        Text(L("contacts.blocked"))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6).padding(.vertical, 1)
                            .background(Color(.systemGray6), in: .capsule)
                    }
                }
                if let last {
                    Text(L("contacts.lastCall", Inbox.title(last), Format.listTime(last.startedAt)))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                } else if let company = contact.company, !company.isEmpty {
                    Text(company).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            if let next = store.bookings
                .filter({ $0.contactId == contact.id && $0.status != "cancelled" && $0.startAt > Date() })
                .min(by: { $0.startAt < $1.startAt }) {
                VStack(alignment: .trailing, spacing: 1) {
                    Text(next.startAt.formatted(.dateTime.weekday(.abbreviated).hour().minute())).font(.footnote.weight(.semibold)).monospacedDigit()
                    Text(L("contacts.booked")).font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 2)
    }
}

/// One contact: how to reach them, what they told the assistant, and their calls. Edit changes the name, company,
/// email, address and note.
struct ContactPage: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    let contactId: String
    @State private var editing = false

    var body: some View {
        if let contact = store.contacts[contactId] {
            let calls = store.calls.filter { $0.contactId == contactId && $0.deletedAt == nil }
                .sorted { $0.startedAt > $1.startedAt }
            List {
                Section {
                    VStack(spacing: 10) {
                        Avatar(name: contact.name, size: 72)
                        Text(contact.displayName).font(.title2.bold())
                        if let company = contact.company, !company.isEmpty {
                            Text(company).foregroundStyle(.secondary)
                        }
                        if contact.blockedAt == nil, let url = Dialer.url(contact.phone) {
                            Button {
                                openURL(url)
                            } label: {
                                Label(L("contacts.call"), systemImage: "phone.fill").padding(.horizontal, 8)
                                    .foregroundStyle(Brand.onInk)
                            }
                            .buttonStyle(.glassProminent)
                            .padding(.top, 4)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section {
                    LabeledContent(L("contacts.phone"), value: Format.phone(contact.phone))
                    if let email = contact.email, !email.isEmpty { LabeledContent(L("contacts.email"), value: email) }
                    if let address = contact.address, !address.isEmpty { LabeledContent(L("contacts.address"), value: address) }
                    if let note = contact.note, !note.isEmpty { LabeledContent(L("contacts.note"), value: note) }
                }
                if !calls.isEmpty {
                    Section(L("contacts.calls")) {
                        ForEach(calls) { call in
                            NavigationLink(value: call.id) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(Inbox.title(call)).font(.headline)
                                    Text(Format.callTime(call.startedAt)).font(.subheadline).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .readableWidth()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if store.canEditContacts {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(L("contacts.edit")) { editing = true }
                            .accessibilityIdentifier("editContact")
                    }
                }
            }
            .sheet(isPresented: $editing) { ContactEditor(contact: contact) }
        } else {
            EmptyNote(title: L("contacts.notFound"), symbol: "person.crop.circle.badge.questionmark")
        }
    }
}

struct ContactEditor: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let contact: Contact
    @State private var name = ""
    @State private var company = ""
    @State private var email = ""
    @State private var address = ""
    @State private var note = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(L("contacts.name"), text: $name).textContentType(.name)
                    TextField(L("contacts.company"), text: $company).textContentType(.organizationName)
                }
                Section {
                    LabeledContent(L("contacts.phone"), value: Format.phone(contact.phone))
                    TextField(L("contacts.email"), text: $email)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField(L("contacts.address"), text: $address, axis: .vertical).textContentType(.fullStreetAddress)
                } footer: {
                    Text(L("contacts.phoneFixed"))
                }
                Section(L("contacts.note")) {
                    TextField(L("contacts.note"), text: $note, axis: .vertical).lineLimit(3...8)
                }
            }
            .navigationTitle(L("contacts.editTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L("common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("common.save")) {
                        store.updateContact(contact, name: name, company: company, email: email, address: address, note: note)
                        dismiss()
                    }
                    .accessibilityIdentifier("saveContact")
                }
            }
            .onAppear {
                name = contact.name ?? ""
                company = contact.company ?? ""
                email = contact.email ?? ""
                address = contact.address ?? ""
                note = contact.note ?? ""
            }
        }
    }
}
