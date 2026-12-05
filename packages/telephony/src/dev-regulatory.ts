// The `dev` carrier's numbers that need the business checked first: an in-memory stand-in for Telnyx's requirements,
// inventory, requirement groups and number orders, so the whole number request flow runs in tests and local development
// without a carrier or money. Nothing leaves the process. The carrier's review is decided by `decideDevReview` (tests)
// or by LINEDESK_DEV_KYC_OUTCOME (`approved` or `declined`; unset: stays under review), read when a group or order is read.
import { DEV_REQUIREMENTS } from './dev-requirements.data.ts'
import type { CarrierRequirement, KycGroup, NumberOrder, RegulatoryEvent, RegulatoryNumbers } from './provider.ts'

/** What `dev` asks for in a country and type it has no data of: the UK's local requirements. */
const FALLBACK = 'GB:local'

/** The places `dev` has numbers in, with the area code its numbers there start with. Other countries: none known. */
const DEV_LOCALITIES: Record<string, Record<string, string>> = {
  GB: { LONDON: '20', MANCHESTER: '161', BIRMINGHAM: '121', GLASGOW: '141', EDINBURGH: '131', BRISTOL: '117' },
  FR: { PARIS: '1', LYON: '4', MARSEILLE: '4', TOULOUSE: '5' },
  AU: { SYDNEY: '2', MELBOURNE: '3', BRISBANE: '7', PERTH: '8' },
  ZA: { JOHANNESBURG: '11', 'CAPE TOWN': '21', DURBAN: '31', PRETORIA: '12' },
  IE: { DUBLIN: '1', CORK: '21', GALWAY: '91' },
}

/** Calling codes of the countries `dev` hands out numbers in; any other: 999 (not a real code). */
const CALLING_CODES: Record<string, string> = {
  GB: '44',
  DK: '45',
  PK: '92',
  SV: '503',
  FR: '33',
  AU: '61',
  ZA: '27',
  JP: '81',
  IE: '353',
  AT: '43',
  BE: '32',
  CH: '41',
  NL: '31',
  ES: '34',
  IT: '39',
  SE: '46',
  BR: '55',
  MX: '52',
}

type Review = { status: 'pending' | 'approved' | 'declined'; reason?: string }
type Order = { e164: string; groupRef: string; cancelled: boolean; customerReference: string }

const groups = new Map<string, { review: Review; customerReference: string; values: number }>()
const orders = new Map<string, Order>()
const uploads = new Map<string, number>()
let next = 0
const newRef = (prefix: string) => `${prefix}_${++next}`

/** The review as decided by a test, else LINEDESK_DEV_KYC_OUTCOME, else still pending. */
function reviewOf(groupRef: string): Review {
  const stored = groups.get(groupRef)?.review
  if (stored && stored.status !== 'pending') return stored
  const outcome = process.env.LINEDESK_DEV_KYC_OUTCOME
  if (outcome === 'approved') return { status: 'approved' }
  // i18n-ignore: the dev carrier's stand-in for the carrier's own words
  if (outcome === 'declined') return { status: 'declined', reason: 'The proof of address is older than 3 months.' }
  return { status: 'pending' }
}

/** Decides the carrier's review of a requirement group (by its ref or by an order that uses it). Tests only. */
export function decideDevReview(ref: string, decision: 'approved' | 'declined', reason?: string) {
  const groupRef = orders.get(ref)?.groupRef ?? ref
  const group = groups.get(groupRef)
  if (!group) throw new Error(`dev: no requirement group or order ${ref}`)
  group.review = { status: decision, ...(reason ? { reason } : {}) }
}

/** How many documents were "uploaded" to the dev carrier (tests check what leaves the database). */
export const devUploadCount = () => uploads.size

function group(ref: string): KycGroup {
  const review = reviewOf(ref)
  if (review.status === 'approved') return { ref, status: 'approved' }
  if (review.status === 'declined')
    return { ref, status: 'declined', ...(review.reason ? { reason: review.reason } : {}) }
  return { ref, status: 'pending_approval' }
}

function order(ref: string): NumberOrder {
  const o = orders.get(ref)
  if (!o) throw new Error(`dev: no number order ${ref}`)
  if (o.cancelled) return { ref, status: 'cancelled', e164: o.e164, requirementsMet: false }
  const review = reviewOf(o.groupRef)
  if (review.status === 'approved')
    return {
      ref,
      status: 'success',
      e164: o.e164,
      requirementsMet: true,
      number: { e164: o.e164, providerRef: `dev_${o.e164}` },
    }
  if (review.status === 'declined')
    return {
      ref,
      status: 'failure',
      e164: o.e164,
      requirementsMet: false,
      ...(review.reason ? { reason: review.reason } : {}),
    }
  return { ref, status: 'pending', e164: o.e164, requirementsMet: false }
}

export const devRegulatory: RegulatoryNumbers = {
  async requirements(country, type): Promise<CarrierRequirement[]> {
    return [...(DEV_REQUIREMENTS[`${country}:${type}`] ?? DEV_REQUIREMENTS[FALLBACK] ?? [])]
  },
  async localities(country, type) {
    return type === 'local' ? Object.keys(DEV_LOCALITIES[country] ?? {}) : []
  },
  async availableNumbers({ country, type, locality, limit }) {
    const code = CALLING_CODES[country] ?? '999'
    const area = (locality && DEV_LOCALITIES[country]?.[locality.toUpperCase()]) || (type === 'local' ? '20' : '800')
    if (locality && type === 'local' && !DEV_LOCALITIES[country]?.[locality.toUpperCase()]) return []
    // National numbers of 10 digits in the UK (20 7946 0xxx), 9 elsewhere.
    const length = country === 'GB' ? 10 : 9
    return Array.from(
      { length: limit },
      (_, i) => `+${code}${`${area}79460000`.slice(0, length - 3)}${String(i).padStart(3, '0')}`,
    )
  },
  async createAddress() {
    return newRef('dev_address')
  },
  async uploadDocument(file) {
    const ref = newRef('dev_document')
    uploads.set(ref, file.content.byteLength)
    return ref
  },
  async submitRequirementGroup({ customerReference, values }) {
    const ref = newRef('dev_group')
    groups.set(ref, { review: { status: 'pending' }, customerReference, values: values.length })
    return group(ref)
  },
  async getRequirementGroup(ref) {
    if (!groups.has(ref)) throw new Error(`dev: no requirement group ${ref}`)
    return group(ref)
  },
  async orderNumber({ e164, requirementGroupRef, customerReference }) {
    const ref = newRef('dev_order')
    orders.set(ref, { e164, groupRef: requirementGroupRef, cancelled: false, customerReference })
    return order(ref)
  },
  async getNumberOrder(ref) {
    return order(ref)
  },
  async cancelNumberOrder(ref) {
    const o = orders.get(ref)
    if (!o) throw new Error(`dev: no number order ${ref}`)
    if (order(ref).status === 'pending') o.cancelled = true
    return order(ref)
  },
  // `dev` signs nothing: the API reads the order again and never trusts the body.
  parseRegulatoryWebhook({ rawBody }): RegulatoryEvent | null {
    const event = JSON.parse(rawBody) as Partial<RegulatoryEvent>
    if (event.kind !== 'number_order' && event.kind !== 'requirement_group') return null
    return {
      id: String(event.id ?? 'dev_event'),
      kind: event.kind,
      providerEventType: String(event.providerEventType ?? `dev.${event.kind}`),
      ...(event.ref ? { ref: String(event.ref) } : {}),
      ...(event.customerReference ? { customerReference: String(event.customerReference) } : {}),
    }
  },
}
