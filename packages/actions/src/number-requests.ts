// Numbers in countries whose carrier checks the business first (country-coverage.ts tier `documents`;
// docs/numbers-kyc.md). The carrier's requirements are read at runtime and turned into a form: the well-known ones come
// from the workspace's regulatory profile (company name, contact, address, website, use case, registration number,
// VAT or tax id), every other one is a field or a document of its own, kept per requirement (the carrier's id for a
// requirement is the same in every country). A requirement group is made once per workspace, country and number type
// (and area, where the carrier wants the address in the number's area); an approved group orders more numbers without a
// new review. Owners and admins only (settings:write), never an API key (not public). Handlers in
// apps/api/src/number-requests.ts.
import { type CountryCode, getCountryCallingCode } from 'libphonenumber-js/max'
import { z } from 'zod'
import { COVERAGE_NUMBER_TYPES, type CoverageNumberType } from './country-coverage.ts'
import { defineAction } from './define.ts'

/** Where a number request stands. `pending_review`: ordered, waiting for the carrier's review of its group. */
export const numberRequestStatuses = [
  'requested',
  'submitted',
  'pending_review',
  'approved',
  'active',
  'rejected',
  'cancelled',
  'needs_operator',
] as const
export type NumberRequestStatus = (typeof numberRequestStatuses)[number]
/**
 * Statuses in which the carrier still decides: refreshed from the carrier, counted against the open requests. Not
 * `needs_operator`: the carrier approved, but the number could not be set up; the operator acts (ALERT).
 */
export const OPEN_NUMBER_REQUEST_STATUSES: readonly NumberRequestStatus[] = [
  'requested',
  'submitted',
  'pending_review',
  'approved',
]

/** Where a requirement group (the business check of a country and number type) stands. */
export const numberGroupStatuses = ['pending_review', 'approved', 'declined', 'expired'] as const
export type NumberGroupStatus = (typeof numberGroupStatuses)[number]

/** Fields of the regulatory profile a requirement can be filled from. */
export const profileFields = [
  'legal_name',
  'contact',
  'address',
  'website',
  'use_case',
  'registration_number',
  'tax_id',
] as const
export type ProfileField = (typeof profileFields)[number]

/**
 * Where an address requirement wants the address: anywhere (`any`), in the number's country (`national`), or in the
 * number's own area (`area`: one group per area).
 */
export type AddressScope = 'any' | 'national' | 'area'

/**
 * Where the value of one carrier requirement comes from. `profile`: a field of the profile; `contact`: a part of the
 * contact (`info`: name, business name and phone in one line, as the carrier asks); `address`: the profile's address,
 * handed to the carrier as its own address object; `text` and `document`: a value or file of this requirement alone
 * (kept per requirement id); `unsupported`: something the business does at the carrier itself (an identity check by
 * video), which Linedesk cannot hand in: the country and type are not offered.
 */
export type RequirementSource =
  | { profile: 'legal_name' | 'website' | 'use_case' | 'registration_number' | 'tax_id' }
  | { contact: 'name' | 'email' | 'phone' | 'info' }
  | { address: AddressScope }
  | { text: true }
  | { document: true }
  /** A letter of intent naming the numbers ordered: made by the app per order and signed in the number step. */
  | { loi: true }
  /** The expected minutes a month: filled from the plan, editable. */
  | { forecast: true }
  | { unsupported: true }

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The scope of an address requirement, by its name. */
export function addressScopeOf(name: string): AddressScope {
  const text = plain(name)
  if (/matching the (did )?area|area code|geographic|\blocal\b/.test(text)) return 'area'
  if (/national|within the country|in-country|in germany|in italy/.test(text)) return 'national'
  return 'any'
}

/**
 * Where the value of a carrier requirement comes from, read from its type and name, so a new country needs no
 * mapping of its own. A textual requirement nothing here knows becomes a field of its own (`text`); a requirement in
 * another language than the profile's ("in German") too.
 */
/**
 * Requirements a business can't hand in through the app: signed letters and forms the carrier sends, its own identity
 * check, a traffic forecast. A country or number type that has one is not self-service (it stays on the foreign path).
 */
export const HARD_REQUIREMENT =
  /onfido|power of attorney|letter of authori[sz]ation|\bloa\b|\bpoa\b|service agreement form|numberops|tripartite|registration form|board resolution|memorandum|holding id|outbound script/i

export function requirementSource(requirement: { name: string; type: string }): RequirementSource {
  if (requirement.type === 'action' || HARD_REQUIREMENT.test(requirement.name)) return { unsupported: true }
  if (/letter of intent|\bloi\b/i.test(requirement.name)) return { loi: true }
  if (/traffic forecast|minutes per month/i.test(requirement.name)) return { forecast: true }
  if (requirement.type === 'document') return { document: true }
  if (requirement.type === 'address') return { address: addressScopeOf(requirement.name) }
  const text = plain(requirement.name)
  if (/\(in [a-z]+\)|ceo|date of birth|place of birth|purchaser|in-service|\buuid\b/.test(text)) return { text: true }
  if (/contact information/.test(text)) return { contact: 'info' }
  if (/e-?mail/.test(text)) return { contact: 'email' }
  if (/contact phone|phone number of/.test(text)) return { contact: 'phone' }
  if (/website|\burl\b/.test(text)) return { profile: 'website' }
  if (/use case|usage description|service usage/.test(text)) return { profile: 'use_case' }
  if (/^vat\b|^tax id/.test(text)) return { profile: 'tax_id' }
  if (/^(local )?company registration number/.test(text)) return { profile: 'registration_number' }
  if (/company name|legal name|end user name/.test(text)) return { profile: 'legal_name' }
  if (/^full name$/.test(text)) return { contact: 'name' }
  return { text: true }
}

/** The profile fields a source needs filled. */
export function profileFieldOf(source: RequirementSource): ProfileField | null {
  if ('profile' in source) return source.profile
  if ('contact' in source) return 'contact'
  if ('address' in source) return 'address'
  return null
}

const line = (max: number) => z.string().trim().min(1).max(max)
const optionalLine = (max: number) => z.string().trim().max(max).optional()

export const regulatoryAddressInput = z
  .object({
    street: line(200),
    extended: optionalLine(200),
    city: line(100),
    postal_code: line(20),
    region: optionalLine(100),
    country: z.string().regex(/^[A-Z]{2}$/),
  })
  .strict()

/** The id of a carrier requirement (Telnyx: a UUID). */
const requirementId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/)

/** Whether a number is one of the country's (its calling code). */
export function numberInCountry(e164: string, country: string): boolean {
  try {
    return e164.startsWith(`+${getCountryCallingCode(country as CountryCode)}`)
  } catch {
    return false
  }
}

/** Largest drawn signature (PNG), in bytes. */
export const LETTER_SIGNATURE_MAX_BYTES = 200_000

/** The signature on a letter of intent: the signer's name, typed, and optionally drawn (PNG, base64); confirmed. */
export const letterSignatureInput = z
  .object({
    signerName: z.string().trim().min(2).max(120),
    signerTitle: z.string().trim().max(120).optional(),
    drawn: z
      .string()
      .max(Math.ceil((LETTER_SIGNATURE_MAX_BYTES * 4) / 3) + 4)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .optional(),
    confirmed: z.literal(true),
  })
  .strict()
export type LetterSignature = z.infer<typeof letterSignatureInput>

/** `data` of numberRequest.letterOfIntent. */
export type LetterOfIntentData = { e164: string; date: string; pdf: string }

export const regulatoryProfileInput = z
  .object({
    legal_name: line(200),
    registration_number: optionalLine(100),
    tax_id: optionalLine(100),
    website: z.union([z.literal(''), z.string().trim().url().max(300)]).optional(),
    use_case: optionalLine(1000),
    address: regulatoryAddressInput,
    contact: z
      .object({
        first_name: line(100),
        last_name: line(100),
        email: z.string().trim().email().max(200),
        phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
      })
      .strict(),
    /** The values of requirements that are no profile field, by the carrier's requirement id. */
    values: z.record(requirementId, z.string().trim().max(2000)).default({}),
  })
  .strict()
export type RegulatoryProfileInput = z.infer<typeof regulatoryProfileInput>
export type RegulatoryProfile = z.output<typeof regulatoryProfileInput>
type RegulatoryAddress = RegulatoryProfile['address']
type RegulatoryContact = RegulatoryProfile['contact']

/**
 * A profile that may still miss parts: the saved one over what the workspace already knows (its name, the owner, the
 * address and tax ID from Checkout, the website; numberRequest.getProfile `suggested`). Only what is still missing is
 * asked for.
 */
export type RegulatoryDraft = Partial<Omit<RegulatoryProfile, 'address' | 'contact'>> & {
  address?: Partial<RegulatoryAddress>
  contact?: Partial<RegulatoryContact>
}

/**
 * The business address of onboarding's first step (one line, as people type it) split into the request form's fields,
 * so the owner does not type it twice: the first part is the street, the next the city; a postal code in front of the
 * city ("69115 Heidelberg") or in a later part ("OR 97202") goes into its own field, a state code before it into the
 * region. Only a suggestion: the owner checks it in the form. Empty for an empty line.
 */
export function addressFromLine(line: string | null | undefined): Partial<RegulatoryAddress> {
  const parts = (line ?? '')
    .split(/[,\n]/)
    .map(p => p.trim())
    .filter(Boolean)
  if (!parts.length) return {}
  // Read from the end, as Google writes it: [street parts…], city, [region], [country]. The country is a last part
  // without digits (from three parts on); the street keeps every part before the city ("Plaza América, local 1").
  const body = parts.length >= 3 && !/\d/.test(parts.at(-1)!) ? parts.slice(0, -1) : parts
  const address: Partial<RegulatoryAddress> = {}
  if (body.length >= 3) {
    const last = body.at(-1)!
    const statePostal = last.match(/^([A-Z]{2,3})\s+(\d{4,6}(?:-\d{4})?)$/)
    if (statePostal) {
      // "OR 97214": a state code and its postal code.
      address.region = statePostal[1]
      address.postal_code = statePostal[2]
      body.pop()
    } else if (POSTAL_ONLY.test(last)) {
      address.postal_code = last
      body.pop()
    } else if (!/\d/.test(last)) {
      // A part of its own between the city and the country: "…, Tegucigalpa, Francisco Morazán, Honduras".
      address.region = shortRegion(last)
      body.pop()
    }
  }
  const cityPart = body.length >= 2 ? body.pop() : undefined
  address.street = body.join(', ')
  if (cityPart) {
    const lead = cityPart.match(/^(\d{4,6})\s+(\S.*)$/)
    // A postal code after the city: "London NW1 6XE" (UK), "Toronto M5X 1A9" (Canada), "Tegucigalpa 11101".
    const trail = postalAfterCity(cityPart)
    if (lead) {
      address.postal_code ??= lead[1]
      address.city = lead[2]
    } else if (trail) {
      address.city = trail.city
      address.postal_code ??= trail.postal
    } else address.city = cityPart
  }
  return address
}

const POSTAL_ONLY = /^\d{4,6}(?:-\d{4})?$/

/** An administrative word in front of a region's name, with its "of" ("Departamento de", "Provincia di", "Estado do"). */
const REGION_PREFIX =
  /^(?:(?:departamento|département|provincia|província|province|estado|état|región|region|région|regione|distrito|governorate|prefectura)\s+(?:de\s+la|de\s+los|de\s+las|del|de|do|da|di|du|des|of)\s+|(?:departamento|département|provincia)\s+)/iu
/** The same word after the name, as Google writes it in English ("Francisco Morazán Department"). */
const REGION_SUFFIX = /(?<!\s)\s+(?:department|province|governorate|prefecture)$/iu

/**
 * A region (state, province, department) as forms and Stripe write it: its name without the administrative word,
 * "Departamento de Francisco Morazán" and "Francisco Morazán Department" → "Francisco Morazán". Codes ("OR", "BW") and
 * names without such a word stay as they are; a name that would be left empty does too.
 */
export function shortRegion(name: string): string {
  const text = name.trim().replace(/\s+/g, ' ')
  const short = text.replace(REGION_PREFIX, '').replace(REGION_SUFFIX, '').trim()
  return short.length >= 2 ? short : text
}

/** Postal codes written after the city: UK ("NW1 6XE"), Canada ("M5X 1A9"), digits ("11101", "97214-1234"). */
const TRAILING_POSTAL = [/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/, /^[A-Z]\d[A-Z]\d[A-Z]\d$/, /^\d{4,6}(?:-\d{4})?$/]

/** "London NW1 6XE" → London and NW1 6XE: the last one or two words, when they are a postal code. */
function postalAfterCity(part: string): { city: string; postal: string } | null {
  const words = part.split(/\s+/).filter(Boolean)
  for (const n of [2, 1]) {
    if (words.length <= n) continue
    const postal = words.slice(-n).join(' ')
    if (TRAILING_POSTAL.some(re => re.test(postal.replace(' ', '')))) {
      return { city: words.slice(0, -n).join(' '), postal }
    }
  }
  return null
}

/** The saved profile over the suggestion, field by field: what the business typed always wins. */
export function mergeDraft(suggested: RegulatoryDraft, saved: RegulatoryDraft | null): RegulatoryDraft {
  const defined = <T extends object>(o: T | undefined) =>
    Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v === 'string' && v.trim())) as Partial<T>
  return {
    ...defined(suggested),
    ...defined(saved ?? undefined),
    address: { ...defined(suggested.address), ...defined(saved?.address) },
    contact: { ...defined(suggested.contact), ...defined(saved?.contact) },
    values: { ...suggested.values, ...saved?.values },
  }
}

/** The draft as a complete profile, or null while a part the carrier always needs is missing or not valid. */
export function completeProfile(draft: RegulatoryDraft): RegulatoryProfile | null {
  const parsed = regulatoryProfileInput.safeParse({ values: {}, ...draft })
  return parsed.success ? parsed.data : null
}

/** The files a document can be: what the carrier takes and a phone camera or scanner makes. */
export const regulatoryDocumentTypes = ['application/pdf', 'image/png', 'image/jpeg'] as const
/** Largest document, in bytes: base64 in one action request stays under the API's 4 MB body limit. */
export const REGULATORY_DOCUMENT_MAX_BYTES = 2_500_000
/** Documents one workspace keeps at most. */
export const REGULATORY_DOCUMENTS_PER_WORKSPACE = 20

/** A document as the app lists it: never its content. */
export type RegulatoryDocumentSummary = {
  id: string
  /** The carrier requirement it was uploaded for. */
  requirementId: string
  filename: string
  contentType: string
  size: number
  createdAt: string
}

/**
 * One requirement of the carrier, as the form shows it. `name`, `description` and `example` are the carrier's own
 * words (English), shown as such and marked as the carrier's.
 */
export type RequirementField = {
  id: string
  name: string
  type: 'textual' | 'address' | 'document' | 'action'
  description?: string
  example?: string
  acceptance: { regex?: string; minLength?: number; maxLength?: number; values?: string[] }
  source: RequirementSource
}

/** Words of the carriers' requirement names written in lower case inside a label (they write Title Case). */
const LABEL_WORDS = new Set(
  'a an and or of in for the to by with on from proof address addresses physical worldwide recent utility bill bills invoice invoices statement bank lease rental agreement contract document documents copy identity identification verification company business corporate registration register extract certificate license licence number tax website url end user type local national regional permanent residence resident letter authorization authorisation signed owner representative legal entity name phone service services provider'.split(
    ' ',
  ),
)

/**
 * The text without its bracketed parts and the spaces before them ("Proof of Address (National)" → "Proof of
 * Address"): a part runs from "(" to the next ")"; an unclosed "(" stays. One pass, so a long name never costs more.
 */
export function withoutBrackets(text: string): string {
  let out = ''
  let from = 0
  for (;;) {
    const open = text.indexOf('(', from)
    const close = open < 0 ? -1 : text.indexOf(')', open + 1)
    if (close < 0) return out + text.slice(from)
    let start = open
    while (start > from && /\s/.test(text[start - 1]!)) start--
    out += text.slice(from, start)
    from = close + 1
  }
}

/**
 * A carrier requirement's name as a short label and the rest of it as a hint: "Proof of Address (National), Recent
 * Utility Bill or Invoice" → { label: "Proof of address", hint: "Recent utility bill or invoice" }. The carrier writes
 * Title Case with qualifiers in brackets; the label drops the brackets and keeps only what comes before the first comma,
 * in sentence case (acronyms and words like names keep their case). The carrier's full explanation stays in "What counts".
 */
export function requirementLabel(name: string): { label: string; hint: string | null } {
  const sentence = (text: string) =>
    withoutBrackets(text)
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((word, i) => {
        const lower = word.toLowerCase()
        if (i === 0)
          return word === word.toUpperCase() && word.length > 1 ? word : word[0]!.toUpperCase() + word.slice(1)
        return /^[A-Z][a-z]+$/.test(word) && LABEL_WORDS.has(lower) ? lower : word
      })
      .join(' ')
  const [head = '', ...rest] = name.split(',')
  const label = sentence(head) || name.trim()
  const hint = sentence(rest.join(','))
  return { label, hint: hint || null }
}

/**
 * How the form asks for a requirement of its own (`text` source): `choice` when the carrier takes only a fixed list
 * (its acceptable values: a pick list, nothing else is accepted), `date` when it wants a day (an ISO date pattern, or a
 * name saying "date of"), else `text`.
 */
export function requirementInput(field: Pick<RequirementField, 'name' | 'acceptance'>): 'choice' | 'date' | 'text' {
  if (field.acceptance.values?.length) return 'choice'
  const regex = field.acceptance.regex?.replace(/\\d/g, '[0-9]') ?? ''
  if (/^\^?\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$?$/.test(regex)) return 'date'
  if (/\bdate of\b|\(iso 8601/i.test(field.name)) return 'date'
  return 'text'
}

/**
 * Why a value of a requirement of its own won't pass the carrier's rules, before it is sent: not one of its values
 * (`choice`), too short or too long (`length`), not in its pattern (`format`); null when it passes or is empty (a
 * missing value is missingRequirements' part). A pattern JavaScript can't read is not checked: the carrier still is.
 */
export function requirementValueProblem(
  field: Pick<RequirementField, 'acceptance'>,
  value: string | undefined,
): 'choice' | 'length' | 'format' | null {
  const text = value?.trim() ?? ''
  if (!text) return null
  const { values, minLength, maxLength, regex } = field.acceptance
  if (values?.length && !values.includes(text)) return 'choice'
  if ((minLength !== undefined && text.length < minLength) || (maxLength !== undefined && text.length > maxLength))
    return 'length'
  if (regex) {
    let pattern: RegExp | null = null
    try {
      pattern = new RegExp(regex, 'u')
    } catch {
      pattern = null
    }
    if (pattern && !pattern.test(text)) return 'format'
  }
  return null
}

/** A requirement group of the workspace, as the app shows it. */
export type NumberGroupSummary = {
  id: string
  country: string
  numberType: CoverageNumberType
  /** The area the group is for, when the carrier wants the address in the number's area; else null. */
  locality: string | null
  status: NumberGroupStatus
  /** Why the carrier declined it, in its words; null: none given. */
  reason: string | null
  /** The requirements the carrier objected to (their ids), for the form to point at. */
  declined: string[]
  createdAt: string
  updatedAt: string
  decidedAt: string | null
}

/** A number request as the app shows it. */
export type NumberRequestSummary = {
  id: string
  groupId: string
  country: string
  numberType: CoverageNumberType
  locality: string | null
  status: NumberRequestStatus
  reason: string | null
  e164: string | null
  phoneNumberId: string | null
  /** The carrier's monthly price of the number when it was requested, in US cents (country-coverage.ts). */
  monthlyCents: number | null
  createdAt: string
  updatedAt: string
}

/** `data` of numberRequest.requirements: the form for a number in the country. */
export type NumberRequirementsData = {
  country: string
  numberType: CoverageNumberType
  /** Linedesk can order here: the server has numbers with documents on, its carrier supports it, nothing unsupported. */
  available: boolean
  /** Why not, when not: `off` (Server admin), `carrier` (the carrier cannot), `unsupported` (an identity check at the carrier), `country` (never sold, Germany's held numbers, or numbers there need no documents). */
  unavailable: 'off' | 'carrier' | 'unsupported' | 'country' | null
  fields: RequirementField[]
  /** The profile fields the requirements read. */
  profile: ProfileField[]
  /** The strictest address scope asked for; null: no address. */
  addressScope: AddressScope | null
  /** A number is picked by area (a local number with localities at the carrier). */
  byArea: boolean
  /** Numbers in stock at the carrier right now (read live): without, the check can still be done, the number follows. */
  inStock: boolean
  /** The carrier's prices of a number, in US cents (country-coverage.ts). */
  monthlyCents: number | null
  upfrontCents: number | null
}

/** `data` of numberRequest.areas. */
export type NumberAreasData = { country: string; areas: string[] }

/** `data` of numberRequest.getProfile. */
export type RegulatoryProfileData = {
  profile: RegulatoryProfile | null
  /** The saved profile over what the workspace already knows: the form starts from it. */
  suggested: RegulatoryDraft
  documents: RegulatoryDocumentSummary[]
  /** Other workspaces on the same bill whose profile can be copied (where the person is owner or admin). */
  copyFrom: { id: string; name: string }[]
}

/** `data` of numberRequest.list. */
export type NumberRequestListData = { groups: NumberGroupSummary[]; requests: NumberRequestSummary[] }

/** `data` of numbersWithDocuments.get and .set (Server admin). `byDefault`: nobody chose; on with Telnyx. */
export type NumbersWithDocumentsData = { on: boolean; byDefault: boolean }

/**
 * What a profile and the documents still lack for the fields: the ids of the requirements without a value. The same
 * rule in the app (live, while the form is filled) and the API (before anything goes to the carrier).
 */
export function missingRequirements(
  fields: readonly RequirementField[],
  profile: RegulatoryDraft | null,
  documents: readonly { requirementId: string }[],
): string[] {
  const has = (v: string | undefined) => !!v?.trim()
  const c = profile?.contact
  const a = profile?.address
  return fields
    .filter(field => {
      const s = field.source
      if ('unsupported' in s) return true
      // Made and signed with the order (numberRequest.create `letter`), filled from the plan.
      if ('loi' in s || 'forecast' in s) return false
      if ('document' in s) return !documents.some(d => d.requirementId === field.id)
      if ('text' in s) return !has(profile?.values?.[field.id])
      if ('profile' in s) return !has(profile?.[s.profile] as string | undefined)
      if ('address' in s) return !(has(a?.street) && has(a?.city) && has(a?.postal_code) && has(a?.country))
      const name = has(c?.first_name) && has(c?.last_name)
      if (s.contact === 'name') return !name
      if (s.contact === 'email') return !has(c?.email)
      if (s.contact === 'phone') return !has(c?.phone)
      return !(name && has(c?.email) && has(c?.phone) && has(profile?.legal_name))
    })
    .map(field => field.id)
}

const country = z
  .string()
  .regex(/^[A-Za-z]{2}$/)
  .transform(c => c.toUpperCase())
const numberType = z.enum(COVERAGE_NUMBER_TYPES).optional()

export const numbersWithDocumentsGet = defineAction({
  name: 'numbersWithDocuments.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Whether businesses on this server can order numbers in countries where the carrier checks the business first (requirement groups). On by default with Telnyx.',
  input: z.object({}).strict(),
  permission: 'instance:admin',
  readOnly: true,
})

export const numbersWithDocumentsSet = defineAction({
  name: 'numbersWithDocuments.set',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Turn numbers with documents on or off for this server. Off: no new requests; groups and requests already made stay and are still followed.',
  input: z.object({ on: z.boolean() }).strict(),
  permission: 'instance:admin',
})

export const numberRequestRequirements = defineAction({
  name: 'numberRequest.requirements',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "What a number in `country` needs before the carrier activates it, read from the carrier: each requirement with where its value comes from (the workspace's regulatory profile, a field or a document of its own), whether a number is picked by area, and the carrier's price.",
  input: z.object({ country, numberType }).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestAreas = defineAction({
  name: 'numberRequest.areas',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'The places the carrier has numbers of the country in stock, filtered by `query` (a city). Empty query: all of them, at most `limit`.',
  input: z
    .object({
      country,
      numberType,
      query: z.string().trim().max(100).default(''),
      limit: z.number().int().min(1).max(100).default(30),
    })
    .strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestGetProfile = defineAction({
  name: 'numberRequest.getProfile',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The workspace's regulatory profile (company, contact, address and the values of other requirements) and its uploaded documents by name; document contents are never returned.",
  input: z.object({}).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestSaveProfile = defineAction({
  name: 'numberRequest.saveProfile',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Save the workspace's regulatory profile: who holds its numbers in countries where the carrier checks the business. Replaces the saved one.",
  input: regulatoryProfileInput,
  permission: 'settings:write',
  // Names, address, phone and email of the business: the command log keeps ids only.
  logged: 'ids',
})

export const numberRequestCopyProfile = defineAction({
  name: 'numberRequest.copyProfile',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Copy the regulatory profile and documents of another workspace on the same bill into this one (a partner's client workspaces are each their own business: copy only when it is the same one). Replaces this workspace's profile; documents are added.",
  input: z.object({ fromWorkspaceId: z.string().min(1).max(100) }).strict(),
  permission: 'settings:write',
  logged: 'ids',
})

/** The base64 length of the largest document. */
const MAX_BASE64 = Math.ceil(REGULATORY_DOCUMENT_MAX_BYTES / 3) * 4

export const numberRequestUploadDocument = defineAction({
  name: 'numberRequest.uploadDocument',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Upload a document for a carrier requirement (`requirementId` from numberRequest.requirements): a PDF, PNG or JPEG of at most 2.5 MB, base64 in `content`. Stored encrypted; only ever sent to the carrier. Replaces the document kept for that requirement.',
  input: z
    .object({
      requirementId,
      filename: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .regex(/^[^/\\\0]+$/),
      contentType: z.enum(regulatoryDocumentTypes),
      content: z
        .string()
        .min(1)
        .max(MAX_BASE64)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    })
    .strict(),
  permission: 'settings:write',
  // The document itself never goes into the command log, nor its filename (often a person's name).
  sensitive: ['content'],
  logged: 'ids',
})

export const numberRequestDeleteDocument = defineAction({
  name: 'numberRequest.deleteDocument',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Delete an uploaded document for good. A group already handed to the carrier keeps the copy the carrier has.',
  input: z.object({ documentId: z.string().min(1).max(100) }).strict(),
  permission: 'settings:write',
})

export const numberRequestCreate = defineAction({
  name: 'numberRequest.create',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Order a number in a country where the carrier checks the business first. With an approved group for the country and type (and area) the number is ordered at once; otherwise the profile and documents go to the carrier as a requirement group, and the number follows after its review (usually 1 to 3 business days; check numberRequest.list). `locality`: a place of numberRequest.areas, for a local number. Costs the carrier's monthly price once the number is active.",
  input: z
    .object({
      country,
      numberType,
      locality: z.string().trim().min(1).max(100).optional(),
      assistantId: z.string().min(1).optional(),
      /** The number numberRequest.letterOfIntent named: the letter is signed for exactly this number. */
      e164: z
        .string()
        .regex(/^\+[1-9]\d{6,14}$/)
        .optional(),
      /** Where the carrier asks for a letter of intent: the person's signature on numberRequest.letterOfIntent's letter. */
      letter: letterSignatureInput.optional(),
    })
    .strict(),
  permission: 'settings:write',
  logged: 'ids',
  sensitive: ['letter'],
})

/** One address the owner can pick while typing it (Google Places Autocomplete). */
export type AddressSuggestion = { placeId: string; main: string; secondary: string }
/** A picked address in the request form's parts; parts Google does not know are missing. */
export type AddressParts = Partial<RegulatoryAddress>

/**
 * `data` of numberRequest.addressSuggestions. `lookup` false: this install has no business lookup (Google Places) or
 * it did not answer; the form's fields are typed as they are.
 */
export type AddressSuggestionsData = { lookup: boolean; results: AddressSuggestion[] }
/** `data` of numberRequest.addressDetails: the picked address, null when Google did not answer. */
export type AddressDetailsData = { address: AddressParts | null }

/** A Google place ID: letters, digits, - and _ (it goes into a URL path). */
const placeIdInput = z.string().regex(/^[A-Za-z0-9_-]{10,300}$/)
/** The autocomplete session (one per address typed): Google bills its keystrokes and the pick together. */
const addressSession = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)

export const numberRequestAddressSuggestions = defineAction({
  name: 'numberRequest.addressSuggestions',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Addresses in `country` that start like `query`, from Google Places (when the install has business lookup), to fill the business address of a number request faster. Read only; typing the address by hand always works. `session`: one random id per address typed, passed again to numberRequest.addressDetails.',
  input: z
    .object({
      query: z.string().trim().min(3).max(200),
      country,
      session: addressSession,
      // The language the suggestions are written in (the person's UI language); else the workspace's.
      language: z.string().trim().max(10).optional(),
    })
    .strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestAddressDetails = defineAction({
  name: 'numberRequest.addressDetails',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'The parts (street, floor or suite, postal code, city, region, country) of an address picked from numberRequest.addressSuggestions, for the form to fill. Read only.',
  input: z
    .object({ placeId: placeIdInput, session: addressSession, language: z.string().trim().max(10).optional() })
    .strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestLetterOfIntent = defineAction({
  name: 'numberRequest.letterOfIntent',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Where the carrier asks for a signed letter of intent (valid one month, naming the numbers): picks a free number and answers the letter for it as a PDF (base64) to show before signing, with the number and date. numberRequest.create then takes that `e164` and the signature as `letter`; every further number needs a fresh letter.',
  input: z.object({ country, numberType, locality: z.string().trim().min(1).max(100).optional() }).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestList = defineAction({
  name: 'numberRequest.list',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The workspace's business checks (requirement groups) by country and number type, and its number requests, newest first, with where each stands and the carrier's reason for a rejection.",
  input: z.object({}).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const numberRequestRefresh = defineAction({
  name: 'numberRequest.refresh',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Ask the carrier where the workspace's open checks and number requests stand now, and set up numbers it approved. Free; the server also asks every 15 minutes.",
  input: z.object({}).strict(),
  permission: 'settings:write',
})

export const numberRequestCancel = defineAction({
  name: 'numberRequest.cancel',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Cancel an open number request: its order at the carrier is cancelled, nothing is bought. If the carrier completed the order meanwhile, the number is set up instead and the answer says `cancelled: false`.',
  input: z.object({ requestId: z.string().min(1).max(100) }).strict(),
  permission: 'settings:write',
})
