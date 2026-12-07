import SwiftUI

/// The caller of a call: their contact (a deleted one reads as an unknown caller) and the call's key facts that fill
/// the contact's empty fields (apps/web/src/call/ContactSide.tsx).
extension Store {
    func caller(of call: Call) -> Contact? {
        contact(of: call).flatMap { $0.deletedAt == nil ? $0 : nil }
    }

    func suggestions(for call: Call, contact: Contact?) -> [SuggestedField: String] {
        guard let contact else { return [:] }
        return FactSuggestions.suggestions(call.fields, contact: contact, ownLabels: FactSuggestions.ownLabels)
    }

    /// Every call of the caller, this one included, newest first.
    func callerCalls(_ call: Call) -> [Call] {
        calls
            .filter { other in
                guard other.deletedAt == nil else { return false }
                if other.id == call.id { return true }
                if let contactId = call.contactId { return other.contactId == contactId }
                return other.fromNumber == call.fromNumber
            }
            .sorted { $0.startedAt > $1.startedAt }
    }
}

/// The header's name and the line under it: the name, else the number; an unknown caller without a contact.
private func callerLines(_ contact: Contact?, number: String) -> (name: String, sub: String?) {
    let phone = Format.phone(contact?.phone ?? number)
    guard let contact else { return (L("call.contact.unknownCaller"), phone) }
    if let name = contact.name, !name.isEmpty { return (name, phone) }
    return (phone, contact.company.flatMap { $0.isEmpty ? nil : $0 })
}

/// The caller beside the call on a wide screen (iPad, the open iPhone Duo), as the web's contact panel
/// (apps/web/src/contacts/ContactPanel.tsx): who it is with Call and Edit, the facts with "From this call · Keep" for a
/// field the call filled, the empty fields folded into one button, and every call of the caller.
struct ContactColumn: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    let call: Call
    /// Opens another call of the caller in place of this one; nil: a link pushes it.
    var open: ((String) -> Void)?
    @State private var editing: Contact?

    var body: some View {
        let contact = store.caller(of: call)
        let suggested = store.suggestions(for: call, contact: contact)
        VStack(alignment: .leading, spacing: 20) {
            header(contact)
            if let contact {
                facts(contact, suggested: suggested)
            } else {
                Text(L("call.contact.notLinked")).font(.footnote).foregroundStyle(.secondary)
            }
            calls
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .sheet(item: $editing) { ContactEditor(contact: $0) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("contactColumn")
    }

    @ViewBuilder private func header(_ contact: Contact?) -> some View {
        let lines = callerLines(contact, number: call.fromNumber)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Avatar(name: contact?.name, size: 44)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text(lines.name).font(.headline).lineLimit(1)
                        if contact?.blockedAt != nil {
                            Text(L("contacts.blocked"))
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 6).padding(.vertical, 1)
                                .background(Color(.systemGray6), in: .capsule)
                        }
                    }
                    if let sub = lines.sub {
                        Text(sub).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            }
            HStack(spacing: 8) {
                let number = contact?.phone ?? call.fromNumber
                if contact?.blockedAt == nil, number.hasPrefix("+"), let url = Dialer.url(number) {
                    Button(L("contacts.call"), systemImage: "phone") { openURL(url) }
                }
                if let contact, store.canEditContacts {
                    Button(L("contacts.edit"), systemImage: "pencil") { editing = contact }
                        .accessibilityIdentifier("editCallContact")
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .tint(Brand.ink)
        }
    }

    @ViewBuilder private func facts(_ contact: Contact, suggested: [SuggestedField: String]) -> some View {
        let folded = ContactFold.folded(contact, suggested: suggested)
        VStack(alignment: .leading, spacing: 14) {
            fact(L("contacts.phone"), Format.phone(contact.phone))
                .contextMenu {
                    Button(L("contacts.copyNumber"), systemImage: "doc.on.doc") {
                        UIPasteboard.general.string = contact.phone
                    }
                }
            field(.company, L("contacts.company"), contact.company, contact: contact, suggested: suggested)
            field(.email, L("contacts.email"), contact.email, contact: contact, suggested: suggested)
            field(.address, L("contacts.address"), contact.address, contact: contact, suggested: suggested)
            if let note = contact.note, !note.isEmpty {
                fact(L("contacts.note"), note)
            }
            if !folded.isEmpty, store.canEditContacts {
                Button {
                    editing = contact
                } label: {
                    Label(FoldLabel.text(folded), systemImage: "plus")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("showFields")
            }
        }
    }

    /// A field with the contact's value; empty, the call's key fact for it with Keep; else nothing (folded).
    @ViewBuilder private func field(_ field: SuggestedField, _ label: String, _ value: String?, contact: Contact,
                                    suggested: [SuggestedField: String]) -> some View {
        if let value, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            fact(label, value)
        } else if let suggestion = suggested[field] {
            VStack(alignment: .leading, spacing: 2) {
                fact(label, suggestion)
                KeepFromCall(field: field, value: suggestion, contact: contact)
            }
        }
    }

    private func fact(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.subheadline).textSelection(.enabled)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var calls: some View {
        let calls = store.callerCalls(call)
        return VStack(alignment: .leading, spacing: 6) {
            Text(L("contacts.calls"))
                .font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
            ForEach(calls) { other in
                let current = other.id == call.id
                let row = VStack(alignment: .leading, spacing: 1) {
                    Text(Inbox.title(other)).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Text(current ? L("call.contact.thisCall") : Format.callTime(other.startedAt))
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10).padding(.vertical, 8)
                .background(current ? Color(.tertiarySystemFill) : Color.clear, in: .rect(cornerRadius: 10))
                .contentShape(.rect)
                if current {
                    row.accessibilityAddTraits(.isSelected)
                } else if let open {
                    Button { open(other.id) } label: { row }.buttonStyle(.plain)
                } else {
                    NavigationLink(value: other.id) { row }.buttonStyle(.plain)
                }
            }
        }
    }
}

/// "From this call · Keep" under a field that shows a key fact of the call: Keep saves it to the contact.
struct KeepFromCall: View {
    @Environment(Store.self) private var store
    let field: SuggestedField
    let value: String
    let contact: Contact

    var body: some View {
        HStack(spacing: 4) {
            Text(L("call.contact.fromThisCall"))
            if store.canEditContacts {
                Text("·")
                Button(L("call.contact.keep")) { store.keep(field, value: value, for: contact) }
                    .fontWeight(.semibold)
                    .foregroundStyle(Brand.ink)
                    .buttonStyle(.plain)
                    .accessibilityHint(L("call.contact.keepHint"))
                    .accessibilityIdentifier("keep-\(field.rawValue)")
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
    }
}

/// "+ Company, email": the empty fields that fold into one button, in the app's language.
enum FoldLabel {
    static func text(_ folded: [ContactFold]) -> String {
        let names = folded.map { field -> String in
            switch field {
            case .company: return L("call.contact.fold.company")
            case .email: return L("call.contact.fold.email")
            case .address: return L("call.contact.fold.address")
            case .note: return L("call.contact.fold.note")
            }
        }
        let list = names.formatted(.list(type: .and, width: .narrow))
        return String(list.prefix(1)).uppercased(with: .current) + String(list.dropFirst())
    }
}

/// On a phone: the caller as a compact section under the summary; a tap opens the contact. The call's key facts that
/// fill an empty field show here with Keep.
struct ContactSummary: View {
    @Environment(Store.self) private var store
    let call: Call
    @State private var opened: Contact?

    var body: some View {
        let contact = store.caller(of: call)
        let suggested = store.suggestions(for: call, contact: contact)
        let lines = callerLines(contact, number: call.fromNumber)
        VStack(alignment: .leading, spacing: 10) {
            Text(L("call.contact.label"))
                .font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
            Button {
                opened = contact
            } label: {
                HStack(spacing: 12) {
                    Avatar(name: contact?.name, size: 36)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(lines.name).font(.headline).lineLimit(1)
                        if let sub = lines.sub {
                            Text(sub).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 8)
                    if contact != nil {
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(contact == nil)
            .accessibilityIdentifier("openContact")
            if let contact {
                ForEach(SuggestedField.allCases.filter { suggested[$0] != nil }, id: \.self) { field in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(label(field)).font(.caption).foregroundStyle(.secondary)
                        Text(suggested[field] ?? "").font(.subheadline)
                        KeepFromCall(field: field, value: suggested[field] ?? "", contact: contact)
                    }
                }
            } else {
                Text(L("call.contact.notLinked")).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
        .sheet(item: $opened) { contact in
            NavigationStack {
                ContactPage(contactId: contact.id)
                    .navigationDestination(for: String.self) { CallPage(callId: $0, view: nil, path: .constant([])) }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(L("common.done")) { opened = nil }
                        }
                    }
            }
        }
    }

    private func label(_ field: SuggestedField) -> String {
        switch field {
        case .company: return L("contacts.company")
        case .email: return L("contacts.email")
        case .address: return L("contacts.address")
        }
    }
}
