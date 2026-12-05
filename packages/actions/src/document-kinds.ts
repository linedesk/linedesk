// What counts as a document the carrier asks for in a number request, in our own short words: a small table of
// document kinds, and the carrier's requirement types mapped onto it (per country where the documents have their own
// names). The carrier's own explanation of a requirement is long, in English and often about another country (a Spain
// example for Honduras, staging run 2026-12-05); it is never shown to the owner (LIN-1017). The form shows
// "Utility bill (power, water, phone) · Bank statement · Lease or tax bill, issued in the last 3 months, with the
// business name and address" instead: the kinds are keys of settings `phone.request.doc.kind.*`, the condition of
// `phone.request.doc.rule`.

/** A kind of document the owner has at hand. */
export type DocumentKind =
  | 'utility_bill'
  | 'bank_statement'
  | 'lease_or_tax_bill'
  | 'passport'
  | 'id_card'
  | 'drivers_license'
  | 'business_registration'
  | 'business_license'
  | 'tax_registration'
  | 'us_articles'
  | 'gb_companies_house'
  | 'de_handelsregister'
  | 'de_gewerbe'
  | 'fr_kbis'

/** What a requirement is for: where the business is, who the person is, that the business exists, or one of the two. */
export type DocumentPurpose = 'address' | 'identity' | 'registration' | 'identity_or_registration'

/**
 * How the form explains a document requirement: the kinds that count (the first ones are the most common), how recent
 * it must be (`months`, null: any date while valid), and what it must show (`shows`).
 */
export type DocumentRule = {
  purpose: DocumentPurpose
  kinds: DocumentKind[]
  months: number | null
  shows: 'business_address' | 'person_name' | 'business_name' | 'person_or_business'
}

const ADDRESS_KINDS: DocumentKind[] = ['utility_bill', 'bank_statement', 'lease_or_tax_bill']
const IDENTITY_KINDS: DocumentKind[] = ['passport', 'id_card', 'drivers_license']
const REGISTRATION_KINDS: DocumentKind[] = ['business_registration', 'business_license']

/** Where a country's register documents have names of their own (the generic kinds stand for every other country). */
const REGISTRATION_BY_COUNTRY: Partial<Record<string, DocumentKind[]>> = {
  US: ['us_articles', 'business_license'],
  GB: ['gb_companies_house'],
  DE: ['de_handelsregister', 'de_gewerbe'],
  FR: ['fr_kbis'],
}

/** A proof of address older than this is refused by the carriers we know (their "recent" means 3 months). */
const ADDRESS_MONTHS = 3

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The carrier's requirement type, from its name: what the document is for; null when the name does not say. */
export function documentPurpose(name: string): DocumentPurpose | null {
  const text = plain(name)
  if (/proof of (?:address|residence)|address proof|utility bill/.test(text)) return 'address'
  const identity = /passport|\bid\b|identity|identification|identity card/.test(text)
  const registration =
    /registration|incorporation|register|extract|business licen[cs]e|company|certificate of (?:good standing|contractor|person in charge)/.test(
      text,
    )
  if (identity && registration) return 'identity_or_registration'
  if (identity) return 'identity'
  if (registration) return 'registration'
  return null
}

/** "Within 3 Months", "Within 1 Month" in the requirement's name: how recent the document must be. */
function monthsInName(name: string): number | null {
  const match = plain(name).match(/within (\d{1,2}) months?/)
  return match ? Number(match[1]) : null
}

/**
 * The short explanation of a document requirement for a number from `country` (ISO 3166-1 alpha-2): its kinds, how
 * recent, and what it must show. Null when the requirement's name says nothing we know (the form then shows only the
 * requirement's label).
 */
export function documentRule(name: string, country: string): DocumentRule | null {
  const purpose = documentPurpose(name)
  if (!purpose) return null
  const registration = REGISTRATION_BY_COUNTRY[country.toUpperCase()] ?? REGISTRATION_KINDS
  const months = monthsInName(name)
  switch (purpose) {
    case 'address':
      return { purpose, kinds: ADDRESS_KINDS, months: months ?? ADDRESS_MONTHS, shows: 'business_address' }
    case 'identity':
      return { purpose, kinds: IDENTITY_KINDS, months, shows: 'person_name' }
    case 'registration':
      return { purpose, kinds: registration, months, shows: 'business_name' }
    case 'identity_or_registration':
      return { purpose, kinds: [...registration, 'passport', 'id_card'], months, shows: 'person_or_business' }
  }
}
