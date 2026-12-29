import Foundation

/// The contact fields a call's key fact can fill.
enum SuggestedField: String, CaseIterable, Hashable {
    case company, email, address
}

/// The call's key facts (calls.fields) that fill an empty field of the caller's contact: the call page shows them in
/// that field with "From this call · Keep" (apps/web/src/call/factSuggestions.ts). The labels come from the after-call
/// summary, in English or in the workspace's language, so a fact matches by its label (English or the field's own label
/// in the app's language); an email also matches by its value.
enum FactSuggestions {
    /// The summary's English labels for each field: matched against data, never shown.
    private static let english: [SuggestedField: Set<String>] = [
        .address: ["address", "service address", "street address", "home address"],
        .email: ["email", "e mail", "email address"],
        .company: ["company", "company name", "business", "business name"],
    ]

    /// The web's order (address, email, company): the first field whose labels match wins.
    private static let order: [SuggestedField] = [.address, .email, .company]

    /// The fields' own labels in the app's language.
    static var ownLabels: [SuggestedField: String] {
        [.address: L("contacts.address"), .email: L("contacts.email"), .company: L("contacts.company")]
    }

    /// Lower case, every run of characters that are not letters or digits one space, trimmed: "E-mail:" is "e mail".
    static func normal(_ label: String) -> String {
        var out = ""
        var gap = false
        for character in label.lowercased() {
            if character.isLetter || character.isNumber {
                if gap, !out.isEmpty { out.append(" ") }
                out.append(character)
                gap = false
            } else {
                gap = true
            }
        }
        return out
    }

    static func isEmail(_ value: String) -> Bool {
        value.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
    }

    static func field(of fact: CallField, ownLabels: [SuggestedField: String]) -> SuggestedField? {
        let label = normal(fact.label)
        for field in order where english[field]?.contains(label) == true || label == normal(ownLabels[field] ?? "") {
            return field
        }
        return isEmail(fact.value.trimmingCharacters(in: .whitespacesAndNewlines)) ? .email : nil
    }

    /// The first fact for each field the contact has empty; an email only when it looks like one.
    static func suggestions(_ fields: [CallField], contact: Contact, ownLabels: [SuggestedField: String])
        -> [SuggestedField: String]
    {
        var out: [SuggestedField: String] = [:]
        for fact in fields {
            let text = fact.value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty, let field = Self.field(of: fact, ownLabels: ownLabels), out[field] == nil,
                  Self.value(of: field, in: contact).isEmpty
            else { continue }
            if field == .email, !isEmail(text) { continue }
            out[field] = text
        }
        return out
    }

    /// The contact's value of a field, trimmed ("" when empty).
    static func value(of field: SuggestedField, in contact: Contact) -> String {
        let value: String?
        switch field {
        case .company: value = contact.company
        case .email: value = contact.email
        case .address: value = contact.address
        }
        return (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// `contact.update` with one field kept from a call, the way the web's Keep saves it.
    static func keep(_ field: SuggestedField, value: String, contact: Contact) -> RowChange {
        let text: JSONValue = .string(value)
        return RowChange(
            action: "contact.update", input: ["contactId": .string(contact.id), field.rawValue: text], table: "contacts",
            rowId: contact.id, patch: [field.rawValue: text])
    }
}

/// The fields of the contact panel that fold into one "+ Company, email" button while empty and with no suggestion.
enum ContactFold: String, CaseIterable, Hashable {
    case company, email, address, note

    /// The fields empty on the contact and with no suggestion from the call, in the order they show.
    static func folded(_ contact: Contact, suggested: [SuggestedField: String]) -> [ContactFold] {
        allCases.filter { field in
            let value: String?
            switch field {
            case .company: value = contact.company
            case .email: value = contact.email
            case .address: value = contact.address
            case .note: value = contact.note
            }
            let empty = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            return empty && SuggestedField(rawValue: field.rawValue).flatMap { suggested[$0] } == nil
        }
    }
}
