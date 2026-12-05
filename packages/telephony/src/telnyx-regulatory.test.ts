// Numbers that need the business checked first: the Telnyx adapter against mocked HTTP, and the dev stand-in. Never a
// real key.
import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  createTelnyxProvider,
  decideDevReview,
  devProvider,
  type RegulatoryNumbers,
  telnyxGroupStatus,
  telnyxOrderStatus,
  TelephonyError,
} from './index.ts'

// biome-ignore lint/suspicious/noExplicitAny: request bodies are asserted on in the tests
type Call = { method: string; path: string; body?: any }
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const rawPublicKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const NOW = 1_800_000_000_000
const NUMBER = '+442079460001'

function mockTelnyx(route: (call: Call) => { status?: number; json: unknown } | undefined) {
  const calls: Call[] = []
  const fakeFetch: typeof fetch = async (url, init) => {
    const call = {
      method: init!.method!,
      path: decodeURIComponent(String(url).replace('https://api.telnyx.com/v2', '')),
      body: init!.body ? JSON.parse(String(init!.body)) : undefined,
    }
    calls.push(call)
    const { status = 200, json } = route(call) ?? {
      status: 404,
      json: { errors: [{ detail: `no mock for ${call.method} ${call.path}` }] },
    }
    return Response.json(json, { status })
  }
  const provider = createTelnyxProvider({
    apiKey: 'KEY',
    publicKey: rawPublicKey,
    fetch: fakeFetch,
    wait: async () => {},
    now: () => NOW,
  })
  return { regulatory: provider.regulatory!, calls }
}

function signed(body: object, timestamp = NOW / 1000) {
  const rawBody = JSON.stringify(body)
  const signature = sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64')
  return { rawBody, headers: { 'telnyx-timestamp': String(timestamp), 'telnyx-signature-ed25519': signature } }
}

const requirementType = (id: string, name: string, type: string, extra: object = {}) => ({
  id,
  name,
  type,
  record_type: 'requirement_type',
  acceptance_criteria: { regex: null, min_length: null, max_length: null, acceptable_values: [] },
  ...extra,
})

describe('telnyx regulatory numbers', () => {
  test('reads the requirement types of exactly the country, type and ordering, with their rules', async () => {
    const { regulatory, calls } = mockTelnyx(() => ({
      json: {
        data: [
          {
            country_code: 'GB',
            phone_number_type: 'local',
            action: 'ordering',
            requirement_types: [
              requirementType('r1', 'Company Website URL', 'textual', {
                description: 'A live website.',
                example: 'https://example.com',
              }),
              requirementType('r2', 'Worldwide Physical Address', 'address'),
              requirementType('r3', 'End User Type', 'textual', {
                acceptance_criteria: { acceptable_values: ['Business', 'Individual'], max_length: 20, regex: '^\\w+$' },
              }),
              requirementType('r4', 'ID Verification', 'action'),
            ],
          },
          {
            country_code: 'GB',
            phone_number_type: 'local',
            action: 'porting',
            requirement_types: [requirementType('r9', 'LOA', 'document')],
          },
        ],
      },
    }))
    expect(await regulatory.requirements('GB', 'local')).toEqual([
      {
        id: 'r1',
        name: 'Company Website URL',
        type: 'textual',
        description: 'A live website.',
        example: 'https://example.com',
        acceptance: {},
      },
      { id: 'r2', name: 'Worldwide Physical Address', type: 'address', acceptance: {} },
      {
        id: 'r3',
        name: 'End User Type',
        type: 'textual',
        acceptance: { regex: '^\\w+$', maxLength: 20, values: ['Business', 'Individual'] },
      },
      { id: 'r4', name: 'ID Verification', type: 'action', acceptance: {} },
    ])
    expect(calls[0]!.path).toBe(
      '/requirements?filter[country_code]=GB&filter[phone_number_type]=local&filter[action]=ordering',
    )
  })

  test('reads the localities of the inventory page by page, without the empty group', async () => {
    const { regulatory, calls } = mockTelnyx(call => {
      const page = Number(/page\[number\]=(\d+)/.exec(call.path)?.[1])
      return {
        json: {
          data: page === 1 ? [{ group: '' }, { group: 'LONDON' }, { group: 'BATH' }] : [{ group: 'YORK' }],
          meta: { total_pages: 2 },
        },
      }
    })
    expect(await regulatory.localities('GB', 'local')).toEqual(['LONDON', 'BATH', 'YORK'])
    expect(calls).toHaveLength(2)
    expect(calls[0]!.path).toContain('filter[groupBy]=locality')
  })

  test('a country the inventory does not know: the places come from the free numbers', async () => {
    const { regulatory, calls } = mockTelnyx(call =>
      call.path.startsWith('/inventory_coverage')
        ? { status: 400, json: { errors: [{ detail: 'filter[country_code]: Invalid enum value BR' }] } }
        : {
            json: {
              data: [
                {
                  phone_number: '+5521',
                  region_information: [{ region_type: 'location', region_name: 'RIO DE JANEIRO' }],
                },
                { phone_number: '+5585', region_information: [{ region_type: 'location', region_name: 'FORTALEZA' }] },
                {
                  phone_number: '+5521',
                  region_information: [{ region_type: 'location', region_name: 'RIO DE JANEIRO' }],
                },
                {
                  phone_number: '+5511',
                  best_effort: true,
                  region_information: [{ region_type: 'location', region_name: 'SAO PAULO' }],
                },
              ],
            },
          },
    )
    expect(await regulatory.localities('BR', 'local')).toEqual(['RIO DE JANEIRO', 'FORTALEZA'])
    expect(calls[1]!.path).toContain('/available_phone_numbers?filter[country_code]=BR&filter[phone_number_type]=local')
  })

  test('searches free numbers by locality; none in stock is an empty list', async () => {
    const { regulatory, calls } = mockTelnyx(call =>
      call.path.includes('YORK')
        ? { status: 400, json: { errors: [{ code: '10031', detail: 'No numbers found' }] } }
        : { json: { data: [{ phone_number: NUMBER }, { phone_number: '+442079460002', best_effort: true }] } },
    )
    expect(await regulatory.availableNumbers({ country: 'GB', type: 'local', locality: 'LONDON', limit: 5 })).toEqual([
      NUMBER,
    ])
    expect(calls[0]!.path).toContain('filter[locality]=LONDON')
    expect(await regulatory.availableNumbers({ country: 'GB', type: 'local', locality: 'YORK', limit: 5 })).toEqual([])
  })

  test('submits a requirement group with every value and reads its status and reasons', async () => {
    const { regulatory, calls } = mockTelnyx(call => {
      if (call.method === 'POST' && call.path === '/requirement_groups') return { json: { data: { id: 'g1' } } }
      if (call.path === '/requirement_groups/g1/submit_for_approval')
        return { json: { data: { id: 'g1', status: 'pending-approval' } } }
      if (call.path === '/requirement_groups/g1')
        return {
          json: {
            data: {
              id: 'g1',
              status: 'declined',
              regulatory_requirements: [
                { requirement_id: 'r1', status: 'approved' },
                { requirement_id: 'r2', status: 'declined', reason: 'Bill older than 3 months' },
              ],
            },
          },
        }
      return undefined
    })
    const group = await regulatory.submitRequirementGroup({
      country: 'GB',
      type: 'local',
      customerReference: 'nrg_1',
      values: [
        { requirementId: 'r1', value: 'https://example.com' },
        { requirementId: 'r2', value: 'doc_1' },
      ],
    })
    expect(group).toEqual({ ref: 'g1', status: 'pending_approval' })
    expect(calls[0]!.body).toEqual({
      country_code: 'GB',
      phone_number_type: 'local',
      action: 'ordering',
      customer_reference: 'nrg_1',
      regulatory_requirements: [
        { requirement_id: 'r1', field_value: 'https://example.com' },
        { requirement_id: 'r2', field_value: 'doc_1' },
      ],
    })
    expect(await regulatory.getRequirementGroup('g1')).toEqual({
      ref: 'g1',
      status: 'declined',
      reason: 'Bill older than 3 months',
      declined: [{ requirementId: 'r2', reason: 'Bill older than 3 months' }],
    })
  })

  test('orders with the group, reads the order and cancels a pending one by its sub-orders', async () => {
    let status = 'pending'
    const { regulatory, calls } = mockTelnyx(call => {
      if (call.method === 'POST' && call.path === '/number_orders')
        return { json: { data: { id: 'o1', status: 'pending', phone_numbers: [{ phone_number: NUMBER }] } } }
      if (call.path === '/number_orders/o1')
        return {
          json: {
            data: { id: 'o1', status, phone_numbers: [{ phone_number: NUMBER }], sub_number_orders_ids: ['s1'] },
          },
        }
      if (call.path.startsWith('/phone_numbers?')) return { json: { data: [{ id: 'pn1', phone_number: NUMBER }] } }
      if (call.path === '/sub_number_orders/s1/cancel') return { json: { data: {} } }
      return undefined
    })
    const order = await regulatory.orderNumber({ e164: NUMBER, requirementGroupRef: 'g1', customerReference: 'nr_1' })
    expect(order).toMatchObject({ ref: 'o1', status: 'pending', e164: NUMBER })
    expect(calls[0]!.body.phone_numbers).toEqual([{ phone_number: NUMBER, requirement_group_id: 'g1' }])
    expect((await regulatory.cancelNumberOrder('o1')).status).toBe('cancelled')
    expect(calls.some(c => c.path === '/sub_number_orders/s1/cancel')).toBe(true)
    status = 'success'
    expect(await regulatory.getNumberOrder('o1')).toMatchObject({
      status: 'success',
      number: { e164: NUMBER, providerRef: 'pn1' },
    })
  })

  test('verifies the webhook signature and names the order', () => {
    const { regulatory } = mockTelnyx(() => undefined)
    const event = signed({
      data: { id: 'e1', event_type: 'number_order.complete', payload: { id: 'o1', customer_reference: 'nr_1' } },
    })
    expect(regulatory.parseRegulatoryWebhook(event)).toEqual({
      id: 'e1',
      kind: 'number_order',
      ref: 'o1',
      customerReference: 'nr_1',
      providerEventType: 'number_order.complete',
    })
    expect(() => regulatory.parseRegulatoryWebhook({ ...event, rawBody: event.rawBody.replace('o1', 'o2') })).toThrow(
      TelephonyError,
    )
  })

  test('statuses in one shape', () => {
    expect(telnyxGroupStatus('pending-approval')).toBe('pending_approval')
    expect(telnyxGroupStatus('no-longer-eligible')).toBe('expired')
    expect(telnyxGroupStatus('something new')).toBe('pending_approval')
    expect(telnyxOrderStatus('canceled')).toBe('cancelled')
    expect(telnyxOrderStatus('weird')).toBe('pending')
  })
})

describe('dev regulatory stand-in', () => {
  const dev = devProvider.regulatory as RegulatoryNumbers
  afterEach(() => vi.unstubAllEnvs())

  test("has the carrier's requirements of the sample countries, and the UK's for others", async () => {
    const gb = await dev.requirements('GB', 'local')
    expect(gb.map(r => r.type).sort()).toEqual(['address', 'document', 'document', 'textual', 'textual', 'textual'])
    expect((await dev.requirements('AU', 'mobile')).some(r => r.type === 'action')).toBe(true)
    expect(await dev.requirements('XX', 'local')).toEqual(gb)
  })

  test('an order waits for the review, then completes or fails', async () => {
    const [e164] = await dev.availableNumbers({ country: 'GB', type: 'local', locality: 'London', limit: 1 })
    expect(e164).toMatch(/^\+4420\d{8}$/)
    const group = await dev.submitRequirementGroup({ country: 'GB', type: 'local', customerReference: 'x', values: [] })
    const order = await dev.orderNumber({ e164: e164!, requirementGroupRef: group.ref, customerReference: 'x' })
    expect(order.status).toBe('pending')
    decideDevReview(order.ref, 'approved')
    expect((await dev.getNumberOrder(order.ref)).status).toBe('success')
    expect((await dev.getRequirementGroup(group.ref)).status).toBe('approved')
    vi.stubEnv('LINEDESK_DEV_KYC_OUTCOME', 'declined')
    const other = await dev.submitRequirementGroup({ country: 'GB', type: 'local', customerReference: 'y', values: [] })
    expect((await dev.getRequirementGroup(other.ref)).status).toBe('declined')
  })
})
