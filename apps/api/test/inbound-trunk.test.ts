// LiveKit's inbound trunk takes calls to exactly the connected numbers (inbound-trunk.ts): written after a number is
// set up or released, never written empty, never anything but the numbers. LiveKit is a fake here (its Twirp API)
// that reads and answers with LiveKit's own protobuf types, as LiveKit's server does: requests decoded strictly,
// answers with the proto field names (`sip_trunk_id`) and every field, Twirp's default.
// Reads every workspace's numbers, so this file has a database of its own (INSTANCE_WIDE_FILES).

import { phone_numbers } from '@linedesk/db'
import { devProvider, inboundAllowlistFromEnv } from '@linedesk/telephony'
import {
  ListSIPInboundTrunkResponse,
  ListUpdate,
  SIPInboundTrunkInfo,
  SIPInboundTrunkUpdate,
  UpdateSIPInboundTrunkRequest,
} from '@livekit/protocol'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../src/db.ts'
import { INBOUND_TRUNK_NAME, requestInboundTrunkSync, syncInboundTrunk } from '../src/inbound-trunk.ts'
import { act, createWorkspace, randomNumber, type Workspace } from './helpers.ts'

vi.mock('../src/provider-settings.ts', async importOriginal => {
  const original = await importOriginal<typeof import('../src/provider-settings.ts')>()
  return { ...original, telephonyProvider: async () => devProvider }
})

const env = {
  LIVEKIT_URL: 'ws://livekit.test:7880',
  LIVEKIT_API_KEY: 'lk-key',
  LIVEKIT_API_SECRET: 'lk-secret-lk-secret-lk-secret-lk',
}

type Trunk = { sipTrunkId: string; name: string; numbers?: string[]; allowedAddresses?: string[] }
type Rule = { sip_dispatch_rule_id: string; name: string; trunk_ids: string[] }

/**
 * LiveKit's SIP API with these inbound trunks and dispatch rules (by default the install's, bound to its trunk);
 * records every request. `refuseAddresses`: a trunk with an address list is refused (LiveKit Cloud before support
 * enabled it). `refuseUpdate`: a change of a trunk's numbers is refused.
 */
function fakeLivekit(
  trunks: Trunk[],
  {
    failWith,
    rules = trunks
      .filter(t => t.name === INBOUND_TRUNK_NAME)
      .map(t => ({ sip_dispatch_rule_id: `SDR_${t.sipTrunkId}`, name: INBOUND_TRUNK_NAME, trunk_ids: [t.sipTrunkId] })),
    refuseAddresses = false,
    refuseUpdate = false,
  }: { failWith?: number; rules?: Rule[]; refuseAddresses?: boolean; refuseUpdate?: boolean } = {},
) {
  const requests: { method: string; body: Record<string, unknown> }[] = []
  let next = 1
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = String(input).split('/').pop()!
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    requests.push({ method, body })
    if (failWith) return Response.json({ code: 'unavailable', msg: 'unavailable' }, { status: failWith })
    if (method === 'ListSIPInboundTrunk')
      return Response.json(
        new ListSIPInboundTrunkResponse({ items: trunks.map(t => new SIPInboundTrunkInfo(t)) }).toJson({
          useProtoFieldName: true,
          emitDefaultValues: true,
        }),
      )
    if (method === 'ListSIPDispatchRule') return Response.json({ items: rules })
    if (method === 'CreateSIPInboundTrunk') {
      // As LiveKit: every field read strictly.
      const trunk = SIPInboundTrunkInfo.fromJson((body as { trunk: never }).trunk)
      if (refuseAddresses && trunk.allowedAddresses.length)
        return Response.json(
          { code: 'permission_denied', msg: 'allowed addresses are not enabled for this project' },
          { status: 403 },
        )
      trunk.sipTrunkId = `ST_made${next++}`
      trunks.push({
        sipTrunkId: trunk.sipTrunkId,
        name: trunk.name,
        numbers: trunk.numbers,
        allowedAddresses: trunk.allowedAddresses,
      })
      return Response.json(trunk.toJson({ useProtoFieldName: true, emitDefaultValues: true }))
    }
    if (method === 'CreateSIPDispatchRule') {
      const made = {
        sip_dispatch_rule_id: `SDR_made${next++}`,
        name: String(body.name),
        trunk_ids: body.trunkIds as string[],
      }
      rules.push(made)
      return Response.json(made)
    }
    if (method === 'UpdateSIPInboundTrunk') {
      if (refuseUpdate)
        return Response.json({ code: 'invalid_argument', msg: 'number on another trunk' }, { status: 400 })
      // As LiveKit: an unknown field is refused, a request without the trunk id too.
      const request = UpdateSIPInboundTrunkRequest.fromJson(body as never)
      if (!request.sipTrunkId)
        return Response.json({ code: 'invalid_argument', msg: 'trunk id must be set' }, { status: 400 })
      const trunk = trunks.find(t => t.sipTrunkId === request.sipTrunkId)
      if (!trunk || request.action.case !== 'update' || !request.action.value.numbers)
        return Response.json({ code: 'invalid_argument', msg: 'unexpected request' }, { status: 400 })
      trunk.numbers = request.action.value.numbers.set
      return Response.json(new SIPInboundTrunkInfo(trunk).toJson({ useProtoFieldName: true, emitDefaultValues: true }))
    }
    return Response.json({ code: 'bad_route', msg: 'no fake' }, { status: 404 })
  }) as unknown as typeof globalThis.fetch
  const writes = () => requests.filter(r => !r.method.startsWith('List'))
  return { fetch, requests, writes, trunks, rules }
}

const connected = async () =>
  (await db.select({ e164: phone_numbers.e164 }).from(phone_numbers)).map(row => row.e164).sort()

let ws: Workspace
beforeAll(async () => {
  // The first test needs a database without numbers; every workspace below comes with one.
  await db.delete(phone_numbers)
})
beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('no number connected: the trunk keeps its numbers (an empty list would leave or open it)', async () => {
  expect(await connected()).toEqual([])
  const livekit = fakeLivekit([{ sipTrunkId: 'ST_in', name: INBOUND_TRUNK_NAME, numbers: ['+15035550100'] }])
  expect(await syncInboundTrunk({ env, fetch: livekit.fetch })).toEqual({ status: 'no-numbers' })
  expect(livekit.writes()).toEqual([])
})

test('without LiveKit settings nothing is asked', async () => {
  const livekit = fakeLivekit([])
  expect(await syncInboundTrunk({ env: {}, fetch: livekit.fetch })).toEqual({ status: 'off' })
  expect(livekit.requests).toEqual([])
})

test('writes exactly the connected numbers, only the numbers, and only the trunk of its name', async () => {
  ws = await createWorkspace('Brightwater Plumbing & Heating')
  const numbers = await connected()
  const ours = {
    sipTrunkId: 'ST_in',
    name: INBOUND_TRUNK_NAME,
    numbers: ['+15035550100'],
    allowedAddresses: ['192.0.2.1'],
  }
  const other = { sipTrunkId: 'ST_oncall', name: 'linedesk-oncall-test', numbers: ['+15035550199'] }
  const livekit = fakeLivekit([ours, other])

  expect(await syncInboundTrunk({ env, fetch: livekit.fetch })).toEqual({
    status: 'updated',
    added: numbers,
    removed: ['+15035550100'],
  })
  // A field update of the numbers alone: addresses, headers and call length stay setup-sip's. The body is the one
  // LiveKit's SDK sends (updateSipInboundTrunkFields), so the trunk id read from LiveKit's answer reaches it.
  const sdkRequest = new UpdateSIPInboundTrunkRequest({
    sipTrunkId: 'ST_in',
    action: { case: 'update', value: new SIPInboundTrunkUpdate({ numbers: new ListUpdate({ set: numbers }) }) },
  }).toJson()
  expect(livekit.writes()).toEqual([{ method: 'UpdateSIPInboundTrunk', body: sdkRequest }])
  expect(sdkRequest).toEqual({ sipTrunkId: 'ST_in', update: { numbers: { set: numbers } } })
  expect(ours.numbers).toEqual(numbers)
  expect(ours.allowedAddresses).toEqual(['192.0.2.1'])
  expect(other.numbers).toEqual(['+15035550199'])

  // Already right: nothing is written.
  const again = fakeLivekit([{ ...ours, numbers: [...numbers].reverse() }])
  expect(await syncInboundTrunk({ env, fetch: again.fetch })).toEqual({ status: 'unchanged' })
  expect(again.writes()).toEqual([])
})

test('no trunk yet: made as setup-sip makes it, with the dispatch rule that sends its calls to the agent', async () => {
  const numbers = await connected()
  const livekit = fakeLivekit([{ sipTrunkId: 'ST_x', name: 'something-else', numbers: ['+15035550100'] }])
  expect(await syncInboundTrunk({ env, fetch: livekit.fetch })).toEqual({ status: 'created', numbers })
  const [create, rule] = livekit.writes()
  expect(create).toEqual({
    method: 'CreateSIPInboundTrunk',
    body: {
      trunk: {
        name: INBOUND_TRUNK_NAME,
        numbers,
        allowedAddresses: inboundAllowlistFromEnv({}).addresses,
        includeHeaders: 'SIP_ALL_HEADERS',
        maxCallDuration: '7200s',
        media: { encryption: 'SIP_MEDIA_ENCRYPT_DISABLE' },
      },
    },
  })
  expect(rule).toMatchObject({
    method: 'CreateSIPDispatchRule',
    body: {
      name: INBOUND_TRUNK_NAME,
      trunkIds: ['ST_made1'],
      rule: { dispatchRuleIndividual: { roomPrefix: 'call-' } },
      roomConfig: { agents: [{ agentName: 'linedesk' }] },
    },
  })
  expect(livekit.writes()).toHaveLength(2)

  // Made once: the next sync only checks.
  expect(await syncInboundTrunk({ env, fetch: livekit.fetch })).toEqual({ status: 'unchanged' })
  expect(livekit.writes()).toHaveLength(2)
})

test('the trunk follows LIVEKIT_SIP_ALLOWED_ADDRESSES and LIVEKIT_SIP_TLS', async () => {
  const livekit = fakeLivekit([])
  await syncInboundTrunk({
    env: { ...env, LIVEKIT_SIP_ALLOWED_ADDRESSES: '192.0.2.0/24', LIVEKIT_SIP_TLS: 'require' },
    fetch: livekit.fetch,
  })
  expect(livekit.trunks[0]).toMatchObject({ name: INBOUND_TRUNK_NAME, allowedAddresses: ['192.0.2.0/24'] })
  expect(livekit.writes()[0]!.body).toMatchObject({ trunk: { media: { encryption: 'SIP_MEDIA_ENCRYPT_REQUIRE' } } })
})

test('LiveKit Cloud refusing the address list: no trunk at all, never one open to every address', async () => {
  const cloud = { ...env, LIVEKIT_URL: 'wss://brightwater-x1y2.livekit.cloud' }
  const alert = vi.spyOn(console, 'error').mockImplementation(() => {})
  const livekit = fakeLivekit([], { refuseAddresses: true })
  await expect(syncInboundTrunk({ env: cloud, fetch: livekit.fetch })).rejects.toThrow('CreateSIPInboundTrunk')
  expect(alert.mock.calls.flat().join(' ')).toMatch(
    /ALERT .*LiveKit Cloud refused the carrier address list.*LIVEKIT_SIP_ALLOWED_ADDRESSES=any/,
  )
  expect(livekit.trunks).toEqual([])
  expect(livekit.writes().filter(w => w.method === 'CreateSIPInboundTrunk')).toHaveLength(1)

  // Anywhere else the refusal is LiveKit's own error.
  const own = fakeLivekit([], { refuseAddresses: true })
  await expect(syncInboundTrunk({ env, fetch: own.fetch })).rejects.toThrow('CreateSIPInboundTrunk')
  expect(own.trunks).toEqual([])

  // An open trunk only when the operator asks for it.
  const open = fakeLivekit([], { refuseAddresses: true })
  expect(
    await syncInboundTrunk({ env: { ...cloud, LIVEKIT_SIP_ALLOWED_ADDRESSES: 'any' }, fetch: open.fetch }),
  ).toMatchObject({ status: 'created' })
  expect(open.trunks).toMatchObject([{ name: INBOUND_TRUNK_NAME, allowedAddresses: [] }])
})

test('the install trunk failing still writes the dispatch rule with the trunks known, then throws', async () => {
  const livekit = fakeLivekit([{ sipTrunkId: 'ST_in', name: INBOUND_TRUNK_NAME, numbers: ['+15035550100'] }], {
    rules: [],
    refuseUpdate: true,
  })
  await expect(syncInboundTrunk({ env, fetch: livekit.fetch })).rejects.toThrow('UpdateSIPInboundTrunk')
  expect(livekit.rules).toMatchObject([{ name: INBOUND_TRUNK_NAME, trunk_ids: ['ST_in'] }])
})

test('a number set up takes calls when the command answers, and a released one no longer', async () => {
  const trunk: Trunk = { sipTrunkId: 'ST_in', name: INBOUND_TRUNK_NAME, numbers: await connected() }
  const livekit = fakeLivekit([trunk])
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  vi.stubGlobal('fetch', livekit.fetch)

  // A German number attached: as any other, it is added to the trunk.
  const e164 = `+4930${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
  const res = await act(ws.owner, 'phoneNumber.setup', { e164 })
  expect(res.status).toBe(200)
  expect(trunk.numbers).toContain(e164)
  expect(trunk.numbers).toEqual(await connected())

  const [row] = await db.select().from(phone_numbers).where(eq(phone_numbers.e164, e164))
  const released = await act(ws.owner, 'phoneNumber.release', { phoneNumberId: row!.id, confirm: e164 })
  expect(released.status).toBe(200)
  expect(trunk.numbers).not.toContain(e164)
  expect(trunk.numbers).toEqual(await connected())
})

test('requests while a sync runs share one more sync, which sees every number committed before it', async () => {
  const trunk: Trunk = { sipTrunkId: 'ST_in', name: INBOUND_TRUNK_NAME, numbers: await connected() }
  const livekit = fakeLivekit([trunk])
  const first = requestInboundTrunkSync({ env, fetch: livekit.fetch })
  const added = randomNumber()
  await db
    .insert(phone_numbers)
    .values({ id: `pn_${crypto.randomUUID()}`, workspace_id: ws.id, e164: added, provider: 'dev' })
  const second = requestInboundTrunkSync({ env, fetch: livekit.fetch })
  const third = requestInboundTrunkSync({ env, fetch: livekit.fetch })
  expect(third).toBe(second)
  await Promise.all([first, second])
  expect(livekit.requests.filter(r => r.method === 'ListSIPInboundTrunk')).toHaveLength(2)
  expect(trunk.numbers).toContain(added)
  expect(trunk.numbers).toEqual(await connected())
})

test('LiveKit failing: logged as an ALERT, never thrown, and tried again later', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  try {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = fakeLivekit([], { failWith: 503 })
    expect(await requestInboundTrunkSync({ env, fetch: down.fetch })).toBeNull()
    // LiveKit's reason (its Twirp error) is in the line, so a refusal can be told apart from the log alone.
    expect(errors.mock.calls.flat().join(' ')).toMatch(/ALERT inbound trunk: .*HTTP 503 \(unavailable: unavailable\)/)
    expect(down.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(15_000)
    await vi.waitFor(() => expect(down.requests).toHaveLength(2))
  } finally {
    vi.useRealTimers()
  }
})
