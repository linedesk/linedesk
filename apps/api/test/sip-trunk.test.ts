// A workspace's own phone system (sip-trunk.ts): a number connected with sipTrunk.connectNumber is answered through
// the workspace's own LiveKit trunk, which holds exactly its numbers and its user name and password; the install's
// trunk never gets it, no carrier is asked, and the password leaves the server once. LiveKit is a fake here that
// keeps trunks and dispatch rules and refuses, as LiveKit does, a number on two trunks.
// Reads every workspace's numbers and writes the install's trunks, so this file has a database of its own (INSTANCE_WIDE_FILES).

import { commands, phone_numbers, provider_settings } from '@linedesk/db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../src/db.ts'
import { INBOUND_TRUNK_NAME, syncInboundTrunk } from '../src/inbound-trunk.ts'
import { actions } from '@linedesk/actions'
import { mayRunWhileImpersonating } from '../src/impersonation-guard.ts'
import { installDestinations, workspaceOutboundCountries } from '../src/outbound-policy.ts'
import { removeSipTrunks, SIP_NUMBERS_MAX, sipHostProblem, sipTestFailure, sipTrunkName } from '../src/sip-trunk.ts'
import { sipTrustedStatus } from '../src/admin-overview.ts'
import { act, addMember, agent, createWorkspace, type User, type Workspace } from './helpers.ts'

const env = {
  LIVEKIT_URL: 'ws://livekit.test:7880',
  LIVEKIT_API_KEY: 'lk-key',
  LIVEKIT_API_SECRET: 'lk-secret-lk-secret-lk-secret-lk',
  LIVEKIT_SIP_ENDPOINT: 'sip.linedesk.test',
}

type Trunk = {
  sip_trunk_id: string
  name: string
  numbers: string[]
  auth_username?: string
  auth_password?: string
  allowed_addresses?: string[]
  metadata?: string
  max_call_duration?: string
  include_headers?: string
  headers_to_attributes?: Record<string, string>
}
type Rule = { sip_dispatch_rule_id: string; name: string; trunk_ids: string[] }

/** LiveKit's SIP API, keeping state; answers with the proto field names, as LiveKit's Twirp server does. */
function fakeLivekit() {
  const trunks: Trunk[] = [{ sip_trunk_id: 'ST_install', name: INBOUND_TRUNK_NAME, numbers: ['+15035550100'] }]
  const rules: Rule[] = [{ sip_dispatch_rule_id: 'SDR_1', name: INBOUND_TRUNK_NAME, trunk_ids: ['ST_install'] }]
  const outbound: Record<string, any>[] = []
  const dials: Record<string, any>[] = []
  /** What the next dial answers: nothing (answered), or LiveKit's refusal text. */
  const dial: { fail: string | null } = { fail: null }
  const requests: { method: string; body: Record<string, any> }[] = []
  let next = 1
  const conflict = (id: string, numbers: string[]) =>
    trunks.some(t => t.sip_trunk_id !== id && t.numbers.some(n => numbers.includes(n)))
  const refused = (msg: string) => Response.json({ code: 'invalid_argument', msg }, { status: 400 })
  const stored = (id: string, t: Record<string, any>): Trunk => ({
    sip_trunk_id: id,
    name: t.name,
    numbers: t.numbers ?? [],
    auth_username: t.authUsername,
    auth_password: t.authPassword,
    allowed_addresses: t.allowedAddresses,
    metadata: t.metadata,
    max_call_duration: t.maxCallDuration,
    include_headers: t.includeHeaders,
    headers_to_attributes: t.headersToAttributes,
  })
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = String(input).split('/').pop()!
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, any>
    requests.push({ method, body })
    if (method === 'ListSIPInboundTrunk') return Response.json({ items: trunks })
    if (method === 'ListSIPDispatchRule') return Response.json({ items: rules })
    if (method === 'ListSIPOutboundTrunk') return Response.json({ items: outbound })
    if (method === 'CreateSIPParticipant') {
      dials.push(body)
      return dial.fail ? Response.json({ code: 'unavailable', msg: dial.fail }, { status: 503 }) : Response.json({})
    }
    if (method === 'CreateSIPOutboundTrunk') {
      outbound.push({ sip_trunk_id: `ST_out${next++}`, ...body.trunk })
      return Response.json(outbound.at(-1))
    }
    if (method === 'CreateSIPInboundTrunk') {
      const id = `ST_own${next++}`
      if (conflict(id, body.trunk.numbers)) return refused('Conflicting inbound SIP Trunks')
      trunks.push(stored(id, body.trunk))
      return Response.json(trunks.at(-1))
    }
    if (method === 'UpdateSIPInboundTrunk') {
      const index = trunks.findIndex(t => t.sip_trunk_id === body.sipTrunkId)
      if (index < 0) return refused('trunk id must be set')
      const numbers: string[] = body.replace ? body.replace.numbers : body.update.numbers.set
      if (conflict(body.sipTrunkId, numbers)) return refused('Conflicting inbound SIP Trunks')
      trunks[index] = body.replace ? stored(body.sipTrunkId, body.replace) : { ...trunks[index]!, numbers }
      return Response.json(trunks[index])
    }
    if (method === 'DeleteSIPTrunk' && outbound.some(t => t.sip_trunk_id === body.sipTrunkId)) {
      outbound.splice(
        outbound.findIndex(t => t.sip_trunk_id === body.sipTrunkId),
        1,
      )
      return Response.json({})
    }
    if (method === 'DeleteSIPTrunk') {
      trunks.splice(
        trunks.findIndex(t => t.sip_trunk_id === body.sipTrunkId),
        1,
      )
      return Response.json({})
    }
    if (method === 'CreateSIPDispatchRule') {
      rules.push({ sip_dispatch_rule_id: `SDR_made${next++}`, name: body.name, trunk_ids: body.trunkIds, ...body })
      return Response.json(rules.at(-1))
    }
    if (method === 'UpdateSIPDispatchRule') {
      const rule = rules.find(r => r.sip_dispatch_rule_id === body.sipDispatchRuleId)!
      rule.trunk_ids = body.update.trunkIds.set
      return Response.json(rule)
    }
    return Response.json({ code: 'bad_route', msg: 'no fake' }, { status: 404 })
  }) as unknown as typeof globalThis.fetch
  const own = (workspaceId: string) => trunks.find(t => t.name === sipTrunkName(workspaceId))
  return { fetch, requests, trunks, rules, outbound, dials, dial, own, install: () => trunks[0]! }
}

const inWs = (who: User, ws: Workspace) => ({ headers: { ...who.headers, 'x-workspace-id': ws.id } })
const number = () => `+4930${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
const rowOf = async (e164: string) => (await db.select().from(phone_numbers).where(eq(phone_numbers.e164, e164)))[0]

let a: Workspace
let b: Workspace
// Their own workspaces: a workspace connects only a few numbers an hour (SIP_CONNECTS_PER_HOUR).
let c: Workspace
let d: Workspace
let e: Workspace
let f: Workspace
let g: Workspace
let member: User
let livekit: ReturnType<typeof fakeLivekit>

beforeAll(async () => {
  a = await createWorkspace('Brightwater Plumbing & Heating')
  b = await createWorkspace('Rosewood Dental')
  c = await createWorkspace('Cedar Hill Electric')
  d = await createWorkspace('Maple Street Bakery')
  e = await createWorkspace('Juniper Veterinary')
  f = await createWorkspace('Harbor Auto Repair')
  g = await createWorkspace('Lakeside Physio')
  member = await addMember(a.id, 'member')
})
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  livekit = fakeLivekit()
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  vi.stubGlobal('fetch', livekit.fetch)
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await db.delete(phone_numbers).where(eq(phone_numbers.carrier_account, 'sip'))
  await db.delete(provider_settings).where(eq(provider_settings.provider, 'sip'))
})

describe('permission', () => {
  test('members and the agent may neither read, connect nor make a password; another workspace is refused', async () => {
    for (const [name, input] of [
      ['sipTrunk.get', {}],
      ['sipTrunk.connectNumber', { e164: number() }],
      ['sipTrunk.newPassword', {}],
    ] as const) {
      expect((await act(inWs(member, a), name, input)).status).toBe(403)
      expect((await act(agent(a.id), name, input)).status).toBe(403)
      expect((await act(inWs(a.owner, b), name, input)).status).toBe(403)
    }
    expect(livekit.requests).toEqual([])
  })

  test('support access never gets the password, even with edits on', () => {
    for (const name of ['sipTrunk.connectNumber', 'sipTrunk.newPassword'])
      expect(mayRunWhileImpersonating(actions.get(name)!, { edits: true })).toBe(false)
    expect(mayRunWhileImpersonating(actions.get('sipTrunk.get')!)).toBe(true)
  })
})

describe('a number nobody proved they hold', () => {
  test('opens no country for outbound calls, for the workspace or the install', async () => {
    const before = {
      install: await db.transaction(tx => installDestinations(tx, {})),
      workspace: await db.transaction(tx =>
        workspaceOutboundCountries(tx, a.id, { strict: true, env: {}, route: 'install' }),
      ),
    }
    expect((await act(a.owner, 'sipTrunk.connectNumber', { e164: '+5371234567' })).status).toBe(200)
    expect(await db.transaction(tx => installDestinations(tx, {}))).toEqual(before.install)
    expect(
      await db.transaction(tx => workspaceOutboundCountries(tx, a.id, { strict: true, env: {}, route: 'install' })),
    ).toEqual(before.workspace)
    expect(before.install).not.toContain('CU')
  })

  test(`a workspace connects at most ${SIP_NUMBERS_MAX}`, async () => {
    await db.insert(phone_numbers).values(
      Array.from({ length: SIP_NUMBERS_MAX }, () => ({
        id: `pn_${crypto.randomUUID()}`,
        workspace_id: b.id,
        e164: number(),
        provider: 'byo_sip' as const,
        carrier_account: 'sip' as const,
      })),
    )
    const res = await act(b.owner, 'sipTrunk.connectNumber', { e164: number() })
    expect(res.status).toBe(409)
    expect(res.body.error).toContain(String(SIP_NUMBERS_MAX))
  })
})

describe('sipTrunk.connectNumber', () => {
  test('the first number makes the credentials, shows the password once and gets a trunk of its own', async () => {
    const e164 = number()
    const res = await act(a.owner, 'sipTrunk.connectNumber', { e164 })
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data).toMatchObject({ available: true, host: 'sip.linedesk.test', port: 5060, transport: 'tcp' })
    expect(data.username).toMatch(/^ld[0-9a-f]{16}$/)
    expect(data.password).toMatch(/^[A-Za-z0-9]{32}$/)

    expect(await rowOf(e164)).toMatchObject({
      workspace_id: a.id,
      provider: 'byo_sip',
      carrier_account: 'sip',
      purchased: false,
      mode: 'new',
      assistant_id: a.assistant.id,
      verified_at: null,
    })
    // Its own trunk: exactly this number, these credentials, the install trunk's headers and call length.
    expect(livekit.own(a.id)).toMatchObject({
      numbers: [e164],
      auth_username: data.username,
      auth_password: data.password,
      // Not every header: the phone system's Proxy-Authorization would reach the call room.
      include_headers: 'SIP_X_HEADERS',
      max_call_duration: '7200s',
    })
    // Never on the install's trunk (carriers' addresses, no password), which keeps the carrier numbers only.
    expect(livekit.install().numbers).not.toContain(e164)
    expect(livekit.install().numbers).toContain(a.number)
    // The dispatch rule takes the own trunk's calls too.
    expect(livekit.rules[0]!.trunk_ids).toEqual(['ST_install', livekit.own(a.id)!.sip_trunk_id])

    // Stored encrypted, and the command log has no password.
    const stored = await db.select().from(provider_settings).where(eq(provider_settings.workspace_id, a.id))
    expect(stored.map(r => r.field).sort()).toEqual(['password', 'username'])
    expect(JSON.stringify(stored)).not.toContain(data.password)
    const logged = await db
      .select()
      .from(commands)
      .where(and(eq(commands.workspace_id, a.id), eq(commands.action, 'sipTrunk.connectNumber')))
    expect(logged.length).toBeGreaterThan(0)
    expect(JSON.stringify(logged)).not.toContain(data.password)

    // Reading it again never shows the password.
    const read = await act(a.owner, 'sipTrunk.get', {})
    expect(read.body.data).toEqual({
      available: true,
      host: 'sip.linedesk.test',
      port: 5060,
      transport: 'tcp',
      username: data.username,
      active: true,
      outbound: null,
      trusted: null,
      providerAddresses: { twilio: expect.any(Array), telnyx: expect.any(Array) },
    })
  })

  test('a second number joins the same trunk with the same credentials, and no password is shown again', async () => {
    const [first, second] = [number(), number()]
    const one = (await act(a.owner, 'sipTrunk.connectNumber', { e164: first })).body.data
    const two = await act(a.owner, 'sipTrunk.connectNumber', { e164: second })
    expect(two.status).toBe(200)
    expect(two.body.data).toMatchObject({ username: one.username, password: null })
    expect(livekit.own(a.id)!.numbers.sort()).toEqual([first, second].sort())
    expect(livekit.own(a.id)!.auth_password).toBe(one.password)
    expect(livekit.trunks.filter(t => t.name === sipTrunkName(a.id))).toHaveLength(1)
  })

  test("each workspace has its own trunk and credentials; a number is one workspace's only", async () => {
    const [mine, theirs] = [number(), number()]
    const one = (await act(a.owner, 'sipTrunk.connectNumber', { e164: mine })).body.data
    const two = (await act(b.owner, 'sipTrunk.connectNumber', { e164: theirs })).body.data
    expect(two.username).not.toBe(one.username)
    expect(two.password).not.toBe(one.password)
    expect(livekit.own(a.id)).toMatchObject({ numbers: [mine], auth_username: one.username })
    expect(livekit.own(b.id)).toMatchObject({
      numbers: [theirs],
      auth_username: two.username,
      auth_password: two.password,
    })
    // A number that is set up anywhere (another workspace's phone system, a carrier number) is refused.
    expect((await act(b.owner, 'sipTrunk.connectNumber', { e164: mine })).status).toBe(409)
    expect((await act(b.owner, 'sipTrunk.connectNumber', { e164: a.number })).status).toBe(409)
    expect(livekit.own(b.id)!.numbers).toEqual([theirs])
    // b reads only its own user name.
    expect((await act(b.owner, 'sipTrunk.get', {})).body.data.username).toBe(two.username)
  })

  test('refused on a server without a SIP address: nothing stored, nothing asked', async () => {
    vi.stubEnv('LIVEKIT_SIP_ENDPOINT', '')
    const e164 = number()
    const res = await act(a.owner, 'sipTrunk.connectNumber', { e164 })
    expect(res.status).toBe(409)
    expect(await rowOf(e164)).toBeUndefined()
    expect((await act(a.owner, 'sipTrunk.get', {})).body.data).toMatchObject({
      available: false,
      host: null,
      username: null,
    })
  })

  test('a number must be in international format', async () => {
    for (const e164 of ['030111111', '4930111111', '21'])
      expect((await act(a.owner, 'sipTrunk.connectNumber', { e164 })).status).toBe(422)
  })
})

describe('sipTrunk.newPassword', () => {
  test('the trunk gets the new password in place; the old one is gone', async () => {
    const e164 = number()
    const before = (await act(a.owner, 'sipTrunk.connectNumber', { e164 })).body.data
    const id = livekit.own(a.id)!.sip_trunk_id
    const res = await act(a.owner, 'sipTrunk.newPassword', {})
    expect(res.status).toBe(200)
    expect(res.body.data.username).toBe(before.username)
    expect(res.body.data.password).toMatch(/^[A-Za-z0-9]{32}$/)
    expect(res.body.data.password).not.toBe(before.password)
    expect(livekit.own(a.id)).toMatchObject({
      sip_trunk_id: id,
      numbers: [e164],
      auth_password: res.body.data.password,
    })
    const logged = await db
      .select()
      .from(commands)
      .where(and(eq(commands.workspace_id, a.id), eq(commands.action, 'sipTrunk.newPassword')))
    expect(JSON.stringify(logged)).not.toContain(res.body.data.password)
  })
})

describe('trusted addresses (sipTrunk.setTrusted)', () => {
  test('the trunk takes calls from the addresses without the password; null brings the password back', async () => {
    const e164 = number()
    const made = (await act(e.owner, 'sipTrunk.connectNumber', { e164 })).body.data
    const id = livekit.own(e.id)!.sip_trunk_id
    const twilio = ['54.172.60.0/30', '35.156.191.128/30']
    const res = await act(e.owner, 'sipTrunk.setTrusted', { addresses: twilio })
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ trusted: twilio, username: made.username })
    expect(livekit.own(e.id)).toMatchObject({
      sip_trunk_id: id,
      numbers: [e164],
      auth_username: '',
      auth_password: '',
      allowed_addresses: twilio,
    })
    const back = await act(e.owner, 'sipTrunk.setTrusted', { addresses: null })
    expect(back.body.data.trusted).toBeNull()
    expect(livekit.own(e.id)).toMatchObject({ auth_username: made.username, auth_password: made.password })
    expect(livekit.own(e.id)!.allowed_addresses).toBeUndefined()
  })

  test('on LiveKit Cloud before support enabled address lists: refused (the trunk would take anyone)', async () => {
    vi.stubEnv('LIVEKIT_URL', 'wss://brightwater-x1y2.livekit.cloud')
    const refused = await act(e.owner, 'sipTrunk.setTrusted', { addresses: ['185.45.152.1'] })
    expect(refused.status).toBe(409)
    expect(refused.body.error).toMatch(/cannot limit calls to trusted addresses/)
    // Back to the password is always allowed.
    expect((await act(e.owner, 'sipTrunk.setTrusted', { addresses: null })).status).toBe(200)
    vi.stubEnv('LIVEKIT_CLOUD_ALLOWLIST', 'enabled')
    expect((await act(e.owner, 'sipTrunk.setTrusted', { addresses: ['185.45.152.1'] })).status).toBe(200)
    expect(await sipTrustedStatus()).toBeNull()
    // Set before the lists stopped applying (a move to LiveKit Cloud): kept, and Server admin counts it, no names.
    vi.stubEnv('LIVEKIT_CLOUD_ALLOWLIST', '')
    const status = await sipTrustedStatus()
    expect(status).toEqual({
      ok: false,
      message: expect.stringMatching(/^\d+ workspaces?'s? own phone systems? sends? calls from trusted addresses/),
    })
    expect(status!.message).not.toContain(e.id)
    expect((await act(e.owner, 'sipTrunk.setTrusted', { addresses: null })).status).toBe(200)
    expect(await sipTrustedStatus()).toBeNull()
  })

  test('refuses what is not an address, a range wider than /16, and members', async () => {
    for (const addresses of [['0.0.0.0/0'], ['10.0.0.0/8'], ['sip.twilio.com'], ['300.1.1.1'], []])
      expect((await act(e.owner, 'sipTrunk.setTrusted', { addresses })).status).toBe(422)
    expect(
      (await act(e.owner, 'sipTrunk.setTrusted', { addresses: ['2600:1f18::/32', '185.45.152.0/24'] })).status,
    ).toBe(200)
    expect((await act(inWs(member, a), 'sipTrunk.setTrusted', { addresses: ['185.45.152.1'] })).status).toBe(403)
    expect(mayRunWhileImpersonating(actions.get('sipTrunk.setTrusted')!, { edits: true })).toBe(false)
  })
})

describe('phoneNumber.release', () => {
  test('takes the number off the own trunk; the last one removes the trunk and its place in the dispatch rule', async () => {
    const [first, second] = [number(), number()]
    await act(a.owner, 'sipTrunk.connectNumber', { e164: first })
    await act(a.owner, 'sipTrunk.connectNumber', { e164: second })
    const id = livekit.own(a.id)!.sip_trunk_id

    const one = await act(a.owner, 'phoneNumber.release', { phoneNumberId: (await rowOf(first))!.id, confirm: first })
    expect(one.status).toBe(200)
    // No carrier has the number: nothing released or un-routed there.
    expect(one.body.data).toEqual({ releasedAtCarrier: false, unroutedAtCarrier: false })
    expect(livekit.own(a.id)).toMatchObject({ sip_trunk_id: id, numbers: [second] })

    await act(a.owner, 'phoneNumber.release', { phoneNumberId: (await rowOf(second))!.id, confirm: second })
    expect(livekit.own(a.id)).toBeUndefined()
    expect(livekit.rules[0]!.trunk_ids).toEqual(['ST_install'])
    expect(livekit.install().numbers).toContain(a.number)
  })
})

describe('putting calls through (sipTrunk.setOutbound)', () => {
  const settings = { host: '8.8.4.4:5070', transport: 'udp', username: 'linedesk', password: 'pbx-secret-pbx-secret' }

  test('stores the settings, never returns the password, and LiveKit gets a trunk through the phone system', async () => {
    const e164 = number()
    await act(c.owner, 'sipTrunk.connectNumber', { e164 })
    // Before it is set up: the agent is told there is no route, so the assistant takes a message. Never the install's trunk.
    const none = await act(agent(c.id), 'carrier.transferTrunk', { from: e164 })
    expect(none.status).toBe(409)

    const res = await act(c.owner, 'sipTrunk.setOutbound', { outbound: settings })
    expect(res.status).toBe(200)
    expect(res.body.data.outbound).toEqual({ host: '8.8.4.4:5070', transport: 'udp', username: 'linedesk' })
    expect(JSON.stringify(res.body)).not.toContain(settings.password)
    const logged = await db
      .select()
      .from(commands)
      .where(and(eq(commands.workspace_id, c.id), eq(commands.action, 'sipTrunk.setOutbound')))
    expect(JSON.stringify(logged)).not.toContain(settings.password)
    expect(
      JSON.stringify(await db.select().from(provider_settings).where(eq(provider_settings.workspace_id, c.id))),
    ).not.toContain(settings.password)

    expect(livekit.outbound).toHaveLength(1)
    expect(livekit.outbound[0]).toMatchObject({
      address: '8.8.4.4:5070',
      transport: 'SIP_TRANSPORT_UDP',
      numbers: [e164],
      authUsername: 'linedesk',
      authPassword: settings.password,
    })
    // The agent gets the trunk's name, never a credential; another workspace's agent gets nothing.
    const route = await act(agent(c.id), 'carrier.transferTrunk', { from: e164 })
    expect(route.body.data).toEqual({ carrier: 'sip', trunkName: livekit.outbound[0]!.name })
    expect((await act(agent(b.id), 'carrier.transferTrunk', { from: e164 })).status).toBe(409)

    // The country of the phone system's number is where its transfers may go; the install's list never adds to it.
    expect(
      await db.transaction(tx => workspaceOutboundCountries(tx, c.id, { strict: true, env: {}, route: 'sip' })),
    ).toEqual(['DE'])

    // A change without the password is refused: with the stored one a new host would be sent its digest.
    const first = livekit.outbound[0]!.sip_trunk_id
    const { password: _, ...withoutPassword } = settings
    expect(
      (await act(c.owner, 'sipTrunk.setOutbound', { outbound: { ...withoutPassword, host: '8.8.8.8' } })).status,
    ).toBe(422)
    expect(livekit.outbound[0]!.sip_trunk_id).toBe(first)
    // A change with it: the trunk of the old settings goes.
    const changed = await act(c.owner, 'sipTrunk.setOutbound', { outbound: { ...settings, username: 'maya' } })
    expect(changed.status).toBe(200)
    expect(livekit.outbound).toHaveLength(1)
    expect(livekit.outbound[0]).toMatchObject({ authUsername: 'maya', authPassword: settings.password })
    // The name carries no guessable mark of the password.
    expect(livekit.outbound[0]!.name).toMatch(new RegExp(`^linedesk-sipout-${c.id}-[0-9a-f]{16}$`))
    expect(livekit.outbound[0]!.sip_trunk_id).not.toBe(first)

    // A trunk LiveKit lost is written again when the agent asks, for that number.
    livekit.outbound.splice(0)
    const again = await act(agent(c.id), 'carrier.provisionTransferTrunk', { from: e164 })
    expect(again.body.data.trunkId).toBe(livekit.outbound[0]!.sip_trunk_id)

    // Removed: no trunk, no route.
    expect((await act(c.owner, 'sipTrunk.setOutbound', { outbound: null })).body.data.outbound).toBeNull()
    expect(livekit.outbound).toEqual([])
    expect((await act(agent(c.id), 'carrier.transferTrunk', { from: e164 })).status).toBe(409)
  })

  test('the trunk follows the numbers: gone with the last one', async () => {
    const e164 = number()
    await act(c.owner, 'sipTrunk.connectNumber', { e164 })
    await act(c.owner, 'sipTrunk.setOutbound', { outbound: settings })
    const second = number()
    await act(c.owner, 'sipTrunk.connectNumber', { e164: second })
    expect(livekit.outbound).toHaveLength(1)
    expect([...livekit.outbound[0]!.numbers].sort()).toEqual([e164, second].sort())
    for (const n of [e164, second])
      await act(c.owner, 'phoneNumber.release', { phoneNumberId: (await rowOf(n))!.id, confirm: n })
    expect(livekit.outbound).toEqual([])
  })

  test('a private, internal or unknown host is refused; members and the agent may not set it', async () => {
    await act(c.owner, 'sipTrunk.connectNumber', { e164: number() })
    for (const host of ['10.0.0.5', '127.0.0.1:5060', '169.254.169.254', '192.168.1.20'])
      expect((await act(c.owner, 'sipTrunk.setOutbound', { outbound: { ...settings, host } })).status).toBe(409)
    for (const host of ['redis', 'localhost', 'pbx', 'http://pbx.example.com', 'pbx.example.com/x'])
      expect((await act(c.owner, 'sipTrunk.setOutbound', { outbound: { ...settings, host } })).status).toBe(422)
    expect(livekit.outbound).toEqual([])
    expect((await act(inWs(member, a), 'sipTrunk.setOutbound', { outbound: settings })).status).toBe(403)
    expect((await act(agent(c.id), 'sipTrunk.setOutbound', { outbound: settings })).status).toBe(403)

    // A name is refused when any of its addresses is private, or when it does not resolve.
    const resolve = (addresses: string[]) => (async () => addresses.map(address => ({ address, family: 4 }))) as never
    expect(await sipHostProblem('pbx.brightwater.example', {}, resolve(['8.8.4.4']))).toBeNull()
    expect(await sipHostProblem('pbx.brightwater.example', {}, resolve(['8.8.4.4', '10.0.0.5']))).toBe('private')
    expect(await sipHostProblem('pbx.brightwater.example', {}, resolve([]))).toBe('private')
    expect(await sipHostProblem('db.internal', {}, resolve(['8.8.4.4']))).toBe('private')
    // Never this server's own addresses: ports its firewall closes to the outside are open from inside.
    expect(await sipHostProblem('8.8.4.4:6379', { LIVEKIT_NODE_IP: '8.8.4.4' })).toBe('private')
    expect(
      await sipHostProblem(
        'pbx.brightwater.example',
        { LIVEKIT_SIP_ENDPOINT: 'sip.linedesk.test' },
        resolve(['8.8.4.4']),
      ),
    ).toBe('private')
    // A user name or password that could break the sign-in header is refused.
    for (const bad of [{ username: 'a\r\nb' }, { username: 'a"b' }, { password: 'a b' }, { password: 'a"b' }])
      expect((await act(a.owner, 'sipTrunk.setOutbound', { outbound: { ...settings, ...bad } })).status).toBe(422)
    // A closed network may allow private hosts, never loopback or link-local ones (cloud metadata).
    expect(await sipHostProblem('10.0.0.5', { SIP_ALLOW_PRIVATE_HOSTS: 'true' })).toBeNull()
    expect(await sipHostProblem('169.254.169.254', { SIP_ALLOW_PRIVATE_HOSTS: 'true' })).toBe('private')
    expect(await sipHostProblem('127.0.0.1', { SIP_ALLOW_PRIVATE_HOSTS: 'true' })).toBe('private')
  })
})

describe('sipTrunk.testCall', () => {
  test('rings one phone through the phone system and says what happened', async () => {
    const e164 = number()
    const mobile = '+4915112345678'
    // Nothing set up yet: refused before anything is dialled.
    expect((await act(e.owner, 'sipTrunk.testCall', { to: mobile })).status).toBe(409)
    await act(e.owner, 'sipTrunk.connectNumber', { e164 })
    expect((await act(e.owner, 'sipTrunk.testCall', { to: mobile })).status).toBe(409)
    await act(e.owner, 'sipTrunk.setOutbound', {
      outbound: { host: '8.8.4.4', transport: 'tcp', username: 'linedesk', password: 'pbx-secret-pbx-secret' },
    })

    const ok = await act(e.owner, 'sipTrunk.testCall', { to: mobile })
    expect(ok.body.data).toEqual({ ok: true })
    expect(livekit.dials).toHaveLength(1)
    expect(livekit.dials[0]).toMatchObject({
      sipTrunkId: livekit.outbound[0]!.sip_trunk_id,
      sipCallTo: mobile,
      sipNumber: e164,
      waitUntilAnswered: true,
    })

    // The phone system refuses the sign-in: said as that, with its status.
    livekit.dial.fail = 'max auth retry attempts reached for SIP invite (last response 401: Unauthorized)'
    expect((await act(e.owner, 'sipTrunk.testCall', { to: mobile })).body.data).toEqual({
      ok: false,
      reason: 'sign_in',
    })

    // The same rules as a transfer: only the countries of the phone system's numbers, never one of the workspace's own numbers.
    livekit.dial.fail = null
    const before = livekit.dials.length
    expect((await act(e.owner, 'sipTrunk.testCall', { to: '+15035550199' })).status).toBe(409)
    expect((await act(e.owner, 'sipTrunk.testCall', { to: e164 })).status).toBe(409)
    expect((await act(inWs(member, a), 'sipTrunk.testCall', { to: mobile })).status).toBe(403)
    expect(livekit.dials).toHaveLength(before)
  })

  test('what a failed call says of the setup', () => {
    expect(sipTestFailure(407, '', false).reason).toBe('sign_in')
    expect(sipTestFailure(403, '', false).reason).toBe('refused')
    expect(sipTestFailure(486, '', false).reason).toBe('busy')
    expect(sipTestFailure(480, '', false).reason).toBe('no_answer')
    expect(sipTestFailure(null, 'no answer (timed out)', true).reason).toBe('no_answer')
    expect(sipTestFailure(null, 'dial tcp: connection refused', false)).toEqual({
      ok: false,
      reason: 'unreachable',
    })
  })
})

describe('what the first review left open', () => {
  test('a number another workspace typed in stays there: nothing proves who holds it, so nobody takes it over', async () => {
    const e164 = number()
    expect((await act(f.owner, 'sipTrunk.connectNumber', { e164 })).status).toBe(200)
    expect((await act(g.owner, 'sipTrunk.connectNumber', { e164 })).status).toBe(409)
    expect((await rowOf(e164))!.workspace_id).toBe(f.id)
    expect(livekit.own(g.id)).toBeUndefined()
  })

  test('reading the settings says whether the call service has them', async () => {
    const e164 = number()
    await act(f.owner, 'sipTrunk.connectNumber', { e164 })
    expect((await act(f.owner, 'sipTrunk.get', {})).body.data.active).toBe(true)
    // The write after a new password did not reach LiveKit: said, until the next sync puts it right.
    livekit.own(f.id)!.metadata = 'linedesk:old'
    expect((await act(f.owner, 'sipTrunk.get', {})).body.data.active).toBe(false)
    await syncInboundTrunk({ env, fetch: livekit.fetch })
    expect((await act(f.owner, 'sipTrunk.get', {})).body.data.active).toBe(true)
  })

  test("a deleted workspace's trunks go at once, in and out", async () => {
    const e164 = number()
    await act(f.owner, 'sipTrunk.connectNumber', { e164 })
    await act(f.owner, 'sipTrunk.setOutbound', {
      outbound: { host: '8.8.4.4', transport: 'tcp', username: 'linedesk', password: 'pbx-secret-pbx-secret' },
    })
    expect(livekit.own(f.id)).toBeDefined()
    expect(livekit.outbound).toHaveLength(1)
    await removeSipTrunks(f.id, { env, fetch: livekit.fetch })
    expect(livekit.own(f.id)).toBeUndefined()
    expect(livekit.outbound).toEqual([])
    // Other workspaces' trunks stay.
    expect(livekit.install()).toBeDefined()
  })

  test('one harmless header reaches the call room, so the agent does not warn that headers are missing', async () => {
    await act(f.owner, 'sipTrunk.connectNumber', { e164: number() })
    expect(livekit.own(f.id)).toMatchObject({
      include_headers: 'SIP_X_HEADERS',
      headers_to_attributes: { 'User-Agent': 'sip.h.user-agent' },
    })
  })
})

describe('an install without a carrier', () => {
  test('gets its dispatch rule from the API, as setup-sip makes it, for the own trunks', async () => {
    // Never ran setup-sip: no install trunk and no dispatch rule.
    livekit.trunks.splice(0)
    livekit.rules.splice(0)
    const e164 = number()
    expect((await act(b.owner, 'sipTrunk.connectNumber', { e164 })).status).toBe(200)
    const own = livekit.own(b.id)!
    expect(own.numbers).toEqual([e164])
    expect(livekit.rules).toHaveLength(1)
    expect(livekit.rules[0]).toMatchObject({
      name: INBOUND_TRUNK_NAME,
      rule: { dispatchRuleIndividual: { roomPrefix: 'call-' } },
      roomConfig: { agents: [{ agentName: 'linedesk' }] },
    })
    // Other workspaces here have carrier numbers: the install's trunk is made for them too, and bound to the rule.
    const install = livekit.trunks.filter(t => t.name === INBOUND_TRUNK_NAME).map(t => t.sip_trunk_id)
    expect(livekit.rules[0]!.trunk_ids.sort()).toEqual([...install, own.sip_trunk_id].sort())
    // Made once: the next sync leaves it.
    await syncInboundTrunk({ env, fetch: livekit.fetch })
    expect(livekit.rules).toHaveLength(1)
  })
})

describe('the sync', () => {
  test('puts right a trunk LiveKit lost, a wrong password and a trunk of a workspace without numbers', async () => {
    const e164 = number()
    const data = (await act(d.owner, 'sipTrunk.connectNumber', { e164 })).body.data
    // LiveKit lost its trunks (a Redis without its volume), and has one left over from a deleted workspace.
    livekit.trunks.splice(1)
    livekit.trunks.push({ sip_trunk_id: 'ST_gone', name: sipTrunkName('ws_deleted'), numbers: ['+4930999'] })
    livekit.rules[0]!.trunk_ids = ['ST_install', 'ST_gone']
    await syncInboundTrunk({ env, fetch: livekit.fetch })
    expect(livekit.own(d.id)).toMatchObject({
      numbers: [e164],
      auth_username: data.username,
      auth_password: data.password,
    })
    expect(livekit.own('ws_deleted')).toBeUndefined()
    expect(livekit.rules[0]!.trunk_ids).toEqual(['ST_install', livekit.own(d.id)!.sip_trunk_id])

    // A password LiveKit does not have yet (the write after sipTrunk.newPassword failed): written by the next sync.
    livekit.own(d.id)!.auth_password = 'old'
    livekit.own(d.id)!.metadata = 'linedesk:old'
    await syncInboundTrunk({ env, fetch: livekit.fetch })
    expect(livekit.own(d.id)!.auth_password).toBe(data.password)

    // A trunk LiveKit refuses (b's number is still on another trunk) does not keep a's from its new password.
    const stuck = number()
    await db.insert(phone_numbers).values({
      id: `pn_${crypto.randomUUID()}`,
      workspace_id: b.id,
      e164: stuck,
      provider: 'byo_sip',
      carrier_account: 'sip',
    })
    livekit.trunks.push({ sip_trunk_id: 'ST_other', name: 'an-operators-own', numbers: [stuck] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await act(b.owner, 'sipTrunk.newPassword', {})
    livekit.own(d.id)!.metadata = 'linedesk:old'
    livekit.own(d.id)!.auth_password = 'old'
    await expect(syncInboundTrunk({ env, fetch: livekit.fetch })).rejects.toThrow('CreateSIPInboundTrunk')
    expect(livekit.own(d.id)!.auth_password).toBe(data.password)
    expect(livekit.own(b.id)).toBeUndefined()
    livekit.trunks.splice(
      livekit.trunks.findIndex(t => t.sip_trunk_id === 'ST_other'),
      1,
    )
    await db.delete(phone_numbers).where(eq(phone_numbers.e164, stuck))

    // Already right: nothing is written.
    const writes = livekit.requests.length
    await syncInboundTrunk({ env, fetch: livekit.fetch })
    expect(
      livekit.requests
        .slice(writes)
        .map(r => r.method)
        .sort(),
    ).toEqual(['ListSIPDispatchRule', 'ListSIPInboundTrunk'])
  })
})
