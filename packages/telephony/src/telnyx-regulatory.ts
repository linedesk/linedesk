// Telnyx numbers that need the business checked first (docs/numbers-kyc.md): the requirements of a country and number
// type, the localities with numbers in stock, addresses, documents, requirement groups, and number orders that wait for
// the group's approval. https://developers.telnyx.com/docs/numbers/phone-numbers/regulatory-requirements
// The API (apps/api/src/number-requests.ts) is the only caller.
import {
  type CarrierRequirement,
  type CarrierRequirementType,
  type KycGroup,
  type KycGroupStatus,
  type NumberOrder,
  type NumberOrderStatus,
  type OwnedNumber,
  type RegulatoryEvent,
  type RegulatoryNumbers,
  type RequirementAcceptance,
  TelephonyError,
  type WebhookRequest,
} from './provider.ts'

// biome-ignore lint/suspicious/noExplicitAny: Telnyx JSON, read field by field
type Json = Record<string, any>

export interface TelnyxRegulatoryDeps {
  request: (method: string, path: string, body?: Json) => Promise<Json>
  /** The id of a number on the account (exact match), else undefined. */
  findNumberId: (e164: string) => Promise<string | undefined>
  /** Throws TelephonyError when the webhook is not signed by Telnyx. */
  verifySignature: (headers: WebhookRequest['headers'], rawBody: string) => void
}

/** Pages of the inventory read at most (250 localities each). */
const LOCALITY_PAGES = 8

const GROUP_STATUSES: readonly KycGroupStatus[] = ['unapproved', 'pending_approval', 'approved', 'declined', 'expired']
/** Telnyx writes `pending-approval`; `no-longer-eligible` counts as expired. Anything unknown: still under review. */
export function telnyxGroupStatus(status: unknown): KycGroupStatus {
  const s = String(status ?? '')
    .toLowerCase()
    .replaceAll('-', '_')
  if (s === 'no_longer_eligible') return 'expired'
  return (GROUP_STATUSES as readonly string[]).includes(s) ? (s as KycGroupStatus) : 'pending_approval'
}

/** Telnyx order statuses; `canceled` and `cancelled` both occur. Anything unknown counts as pending. */
export function telnyxOrderStatus(status: unknown): NumberOrderStatus {
  const s = String(status ?? '').toLowerCase()
  if (s === 'success' || s === 'failure') return s
  if (s === 'canceled' || s === 'cancelled') return 'cancelled'
  return 'pending'
}

const TYPES: readonly CarrierRequirementType[] = ['textual', 'address', 'document', 'action']
const typeOf = (value: unknown): CarrierRequirementType => {
  const t = String(value ?? '').toLowerCase()
  return (TYPES as readonly string[]).includes(t) ? (t as CarrierRequirementType) : 'textual'
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

function acceptanceOf(criteria: Json | null | undefined): RequirementAcceptance {
  if (!criteria) return {}
  const values = Array.isArray(criteria.acceptable_values)
    ? (criteria.acceptable_values as unknown[]).map(String).filter(Boolean)
    : []
  const regex = text(criteria.regex)
  const minLength = count(criteria.min_length)
  const maxLength = count(criteria.max_length)
  return {
    ...(regex ? { regex } : {}),
    ...(minLength !== undefined ? { minLength } : {}),
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(values.length ? { values } : {}),
  }
}

/** One requirement type of `GET /v2/requirements` in one shape. */
export function telnyxRequirement(q: Json): CarrierRequirement {
  const description = text(q.description)
  const example = text(q.example)
  return {
    id: String(q.id),
    name: String(q.name ?? ''),
    type: typeOf(q.type),
    ...(description ? { description } : {}),
    ...(example ? { example } : {}),
    acceptance: acceptanceOf(q.acceptance_criteria),
  }
}

/** What Telnyx says about the declined requirements of a group, if anything. */
function declinedOf(group: Json): { reason?: string; declined: { requirementId: string; reason?: string }[] } {
  const rows = (group.regulatory_requirements ?? []) as Json[]
  const declined = rows
    .filter(r => telnyxGroupStatus(r.status) === 'declined' || text(r.reason ?? r.status_reason ?? r.rejection_reason))
    .map(r => {
      const reason = text(r.reason ?? r.comments ?? r.status_reason ?? r.rejection_reason)
      return { requirementId: String(r.requirement_id ?? r.id ?? ''), ...(reason ? { reason } : {}) }
    })
  const reason = text(group.reason) ?? declined.find(d => d.reason)?.reason
  return { ...(reason ? { reason } : {}), declined }
}

export function createTelnyxRegulatory({
  request,
  findNumberId,
  verifySignature,
}: TelnyxRegulatoryDeps): RegulatoryNumbers {
  const group = (data: Json): KycGroup => {
    const status = telnyxGroupStatus(data.status)
    if (status !== 'declined' && status !== 'expired') return { ref: String(data.id), status }
    const { reason, declined } = declinedOf(data)
    return { ref: String(data.id), status, ...(reason ? { reason } : {}), ...(declined.length ? { declined } : {}) }
  }

  async function order(data: Json): Promise<NumberOrder> {
    const e164 = String(data.phone_numbers?.[0]?.phone_number ?? '')
    const status = telnyxOrderStatus(data.status)
    let number: OwnedNumber | undefined
    if (status === 'success' && e164) {
      const id = await findNumberId(e164)
      if (id) number = { e164, providerRef: id }
    }
    return {
      ref: String(data.id),
      status,
      e164,
      requirementsMet: data.requirements_met === true,
      ...(number ? { number } : {}),
    }
  }

  /** The places of the free numbers one search finds (up to 250), for a country the inventory doesn't know. */
  async function localitiesInStock(country: string, type: string): Promise<string[]> {
    const query = new URLSearchParams({
      'filter[country_code]': country,
      'filter[phone_number_type]': type,
      'filter[features][]': 'voice',
      'filter[limit]': '250',
      'filter[best_effort]': 'false',
    })
    const answer = await request('GET', `/available_phone_numbers?${query}`).catch((e: unknown) => {
      if (e instanceof TelephonyError && e.status === 400) return null
      throw e
    })
    const found = new Set<string>()
    for (const n of (answer?.data ?? []) as Json[]) {
      if (n.best_effort === true) continue
      for (const r of (n.region_information ?? []) as Json[]) {
        const name = r.region_type === 'location' ? text(r.region_name) : ''
        if (name) found.add(name)
      }
    }
    return [...found]
  }

  return {
    async requirements(country, type) {
      const query = new URLSearchParams({
        'filter[country_code]': country,
        'filter[phone_number_type]': type,
        'filter[action]': 'ordering',
      })
      const { data } = await request('GET', `/requirements?${query}`)
      // Only the rows for exactly this country, type and ordering (porting rules differ).
      const rows = ((data ?? []) as Json[]).filter(
        r =>
          (r.country_code ?? country) === country &&
          (r.phone_number_type ?? type) === type &&
          (r.action ?? 'ordering') === 'ordering',
      )
      const seen = new Set<string>()
      return rows
        .flatMap(r => ((r.requirement_types ?? []) as Json[]).map(telnyxRequirement))
        .filter(q => !seen.has(q.id) && seen.add(q.id))
    },

    async localities(country, type) {
      const found: string[] = []
      for (let page = 1; page <= LOCALITY_PAGES; page++) {
        const query = new URLSearchParams({
          'filter[country_code]': country,
          'filter[phone_number_type]': type,
          'filter[groupBy]': 'locality',
          'page[size]': '250',
          'page[number]': String(page),
        })
        const answer = await request('GET', `/inventory_coverage?${query}`).catch((e: unknown) => {
          // The inventory knows only some countries (Brazil, Argentina, the Philippines and others answer 400
          // "Invalid enum value") although Telnyx sells their numbers: then the places come from a number search.
          if (page === 1 && e instanceof TelephonyError && e.status === 400) return null
          throw e
        })
        if (!answer) return localitiesInStock(country, type)
        for (const row of (answer.data ?? []) as Json[]) {
          const name = text(row.group)
          if (name && !found.includes(name)) found.push(name)
        }
        if (page >= Number(answer.meta?.total_pages ?? 1)) break
      }
      return found
    },

    async availableNumbers({ country, type, locality, limit }) {
      const query = new URLSearchParams({
        'filter[country_code]': country,
        'filter[phone_number_type]': type,
        'filter[features][]': 'voice',
        'filter[limit]': String(limit),
        'filter[best_effort]': 'false',
      })
      if (locality) query.set('filter[locality]', locality)
      const answer = await request('GET', `/available_phone_numbers?${query}`).catch((e: unknown) => {
        // None in stock: Telnyx answers 400 (10031 no numbers, 10015 no coverage) rather than an empty list.
        if (e instanceof TelephonyError && e.status === 400) return null
        throw e
      })
      return ((answer?.data ?? []) as Json[])
        .filter(n => n.best_effort !== true)
        .map(n => String(n.phone_number ?? ''))
        .filter(Boolean)
    },

    async createAddress(address) {
      const { data } = await request('POST', '/addresses', {
        business_name: address.businessName,
        first_name: address.firstName,
        last_name: address.lastName,
        street_address: address.street,
        ...(address.extendedAddress ? { extended_address: address.extendedAddress } : {}),
        locality: address.locality,
        ...(address.administrativeArea ? { administrative_area: address.administrativeArea } : {}),
        postal_code: address.postalCode,
        country_code: address.countryCode,
        ...(address.phoneNumber ? { phone_number: address.phoneNumber } : {}),
        ...(address.customerReference ? { customer_reference: address.customerReference } : {}),
      })
      return String(data.id)
    },

    async uploadDocument(file) {
      // Base64 JSON. A document not linked to a requirement within 30 minutes is deleted by Telnyx, so it is uploaded
      // right before the requirement group is made.
      const { data } = await request('POST', '/documents', {
        file: Buffer.from(file.content).toString('base64'),
        filename: file.filename,
        ...(file.customerReference ? { customer_reference: file.customerReference } : {}),
      })
      return String(data.id)
    },

    async submitRequirementGroup({ country, type, customerReference, values }) {
      const { data: created } = await request('POST', '/requirement_groups', {
        country_code: country,
        phone_number_type: type,
        action: 'ordering',
        customer_reference: customerReference,
        regulatory_requirements: values.map(v => ({ requirement_id: v.requirementId, field_value: v.value })),
      })
      const { data } = await request(
        'POST',
        `/requirement_groups/${encodeURIComponent(String(created.id))}/submit_for_approval`,
      )
      return group({ ...created, ...data })
    },

    async getRequirementGroup(ref) {
      const { data } = await request('GET', `/requirement_groups/${encodeURIComponent(ref)}`)
      return group(data)
    },

    async orderNumber({ e164, requirementGroupRef, customerReference }) {
      const { data } = await request('POST', '/number_orders', {
        phone_numbers: [{ phone_number: e164, requirement_group_id: requirementGroupRef }],
        customer_reference: customerReference,
      })
      if (telnyxOrderStatus(data.status) === 'failure')
        throw new TelephonyError('telnyx', `number order ${data.id} for ${e164} failed`, undefined, 'not_activated')
      return order({ ...data, phone_numbers: data.phone_numbers ?? [{ phone_number: e164 }] })
    },

    async getNumberOrder(ref) {
      const { data } = await request('GET', `/number_orders/${encodeURIComponent(ref)}`)
      return order(data)
    },

    async cancelNumberOrder(ref) {
      const { data } = await request('GET', `/number_orders/${encodeURIComponent(ref)}`)
      // Finished (completed, failed or cancelled before): nothing to cancel, the caller learns what it is.
      if (telnyxOrderStatus(data.status) !== 'pending') return order(data)
      // A sub-order the carrier refuses to cancel throws: the caller does not take the order for cancelled.
      for (const id of ((data.sub_number_orders_ids ?? []) as unknown[]).map(String))
        await request('PATCH', `/sub_number_orders/${encodeURIComponent(id)}/cancel`)
      return { ...(await order(data)), status: 'cancelled', requirementsMet: false }
    },

    parseRegulatoryWebhook({ headers, rawBody }): RegulatoryEvent | null {
      verifySignature(headers, rawBody)
      const { data } = JSON.parse(rawBody) as Json
      const type = typeof data?.event_type === 'string' ? data.event_type : ''
      if (!data?.id || !type) throw new TelephonyError('telnyx', 'webhook body has no event')
      const payload = (data.payload ?? {}) as Json
      const customerReference = typeof payload.customer_reference === 'string' ? payload.customer_reference : undefined
      const base = { id: String(data.id), providerEventType: type, ...(customerReference ? { customerReference } : {}) }
      if (/^number_order\./.test(type))
        return { ...base, kind: 'number_order', ...(payload.id ? { ref: String(payload.id) } : {}) }
      if (/^sub_number_order\./.test(type)) {
        const ref = payload.order_request_id ?? payload.number_order_id
        return { ...base, kind: 'number_order', ...(ref ? { ref: String(ref) } : {}) }
      }
      if (/requirement_group/.test(type))
        return { ...base, kind: 'requirement_group', ...(payload.id ? { ref: String(payload.id) } : {}) }
      return null
    },
  }
}
