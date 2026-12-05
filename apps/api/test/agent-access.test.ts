// The voice agent's token: only from inside the install (never through the public site), guessing it
// is throttled, it must be long, and the S3 secret never goes to the agent: the API starts S3 recordings.
import { agentPublicEntryProblem, agentTokenProblem, DEV_AGENT_TOKEN } from '@linedesk/actions'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { agentEntryAllowed, agentTokenBucket, INVALID_AGENT_TOKENS_PER_IP } from '../src/context.ts'
import { issueCallToken } from '../src/agent-token.ts'
import { s3EgressRequest } from '../src/recording-egress.ts'
import { assistants, calls } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { db } from '../src/db.ts'
import { act, agent, createWorkspace, FROM, randomIp, request, type Workspace } from './helpers.ts'

let ws: Workspace

beforeAll(async () => {
  ws = await createWorkspace('Agent Access')
})

describe('where the agent token works', () => {
  test('through the public site (Caddy marks it) it counts for nothing, inside the install it works', async () => {
    const publicEntry = { 'x-linedesk-entry': 'public' }
    expect((await request(agent(), 'GET', '/v1/agent/provider-config', undefined, publicEntry)).status).toBe(401)
    expect(
      (await act({ headers: { ...agent(ws.id).headers, ...publicEntry } }, 'call.flagUrgent', { callId: ws.call.id }))
        .status,
    ).toBe(401)
    expect(
      (await request(agent(), 'GET', '/v1/agent/provider-config', undefined, { 'x-linedesk-entry': 'internal' }))
        .status,
    ).toBe(200)
    expect((await request(agent(), 'GET', '/v1/agent/provider-config')).status).toBe(200)
  })

  test('only the internal listener counts; without the entry header only outside production', () => {
    const off = { publicEntry: false }
    expect(agentEntryAllowed('internal', { ...off, production: true })).toBe(true)
    expect(agentEntryAllowed('public', { ...off, production: false })).toBe(false)
    expect(agentEntryAllowed('public', { ...off, production: true, proto: 'https' })).toBe(false)
    expect(agentEntryAllowed('anything', { ...off, production: false })).toBe(false)
    // Straight to api:3100 on the install's network, around the proxy.
    expect(agentEntryAllowed(null, { ...off, production: true })).toBe(false)
    expect(agentEntryAllowed(null, { ...off, production: false })).toBe(true)
  })

  test('AGENT_PUBLIC_ENTRY=on: also the public site, over HTTPS only', () => {
    const on = { publicEntry: true, production: true }
    expect(agentEntryAllowed('public', { ...on, proto: 'https' })).toBe(true)
    expect(agentEntryAllowed('public', { ...on, proto: 'http' })).toBe(false)
    expect(agentEntryAllowed('public', { ...on, proto: null })).toBe(false)
    expect(agentEntryAllowed('public', { ...on, proto: 'https,http' })).toBe(false)
    expect(agentEntryAllowed('anything', { ...on, proto: 'https' })).toBe(false)
    expect(agentEntryAllowed(null, { ...on, proto: 'https' })).toBe(false)
    expect(agentEntryAllowed('internal', { ...on, proto: 'http' })).toBe(true)
  })

  test('AGENT_PUBLIC_ENTRY=on through the API: the agent token works on the public site over HTTPS, never over HTTP', async () => {
    vi.stubEnv('AGENT_PUBLIC_ENTRY', 'on')
    try {
      const https = { 'x-linedesk-entry': 'public', 'x-forwarded-proto': 'https' }
      const http = { 'x-linedesk-entry': 'public', 'x-forwarded-proto': 'http' }
      expect((await request(agent(), 'GET', '/v1/agent/provider-config', undefined, https)).status).toBe(200)
      expect((await request(agent(), 'GET', '/v1/agent/provider-config', undefined, http)).status).toBe(401)
    } finally {
      vi.unstubAllEnvs()
    }
    const https = { 'x-linedesk-entry': 'public', 'x-forwarded-proto': 'https' }
    expect((await request(agent(), 'GET', '/v1/agent/provider-config', undefined, https)).status).toBe(401)
  })

  test('AGENT_PUBLIC_ENTRY=on: wrong tokens on the public site lock the address out, a valid one (also a call token) still works', async () => {
    vi.stubEnv('AGENT_PUBLIC_ENTRY', 'on')
    try {
      const ip = randomIp()
      const from = (token?: string) => ({
        headers: {
          ...agent(undefined, token).headers,
          [FROM]: ip,
          'x-linedesk-entry': 'public',
          'x-forwarded-proto': 'https',
        },
      })
      for (let i = 1; i < INVALID_AGENT_TOKENS_PER_IP; i++)
        expect((await request(from(`guess-${i}`), 'GET', '/v1/agent/provider-config')).status).toBe(401)
      expect((await request(from('guess-again'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
      expect((await request(from('ldcall_forged.sig'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
      expect((await request(from(), 'GET', '/v1/agent/provider-config')).status).toBe(200)
      const callToken = issueCallToken(ws.id, ws.call.id)
      expect(
        (await act({ headers: { ...from(callToken).headers } }, 'call.flagUrgent', { callId: ws.call.id })).status,
      ).toBe(200)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  test('AGENT_PUBLIC_ENTRY: on or off only, and on needs a long random agent token', () => {
    const strong = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'.repeat(2)
    expect(agentPublicEntryProblem({})).toBeNull()
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'off', AGENT_API_TOKEN: 'short' })).toBeNull()
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'on', AGENT_API_TOKEN: strong })).toBeNull()
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'true', AGENT_API_TOKEN: strong })).toMatch(/on or off/)
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'on' })).toMatch(/at least 64/)
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'on', AGENT_API_TOKEN: strong.slice(0, 48) })).toMatch(
      /at least 64/,
    )
    expect(agentPublicEntryProblem({ AGENT_PUBLIC_ENTRY: 'on', AGENT_API_TOKEN: 'ab'.repeat(40) })).toMatch(/random/)
  })

  test('an address that guesses wrong tokens is refused for a while; the right token still works there', async () => {
    const ip = randomIp()
    const from = (token?: string) => ({ headers: { ...agent(undefined, token).headers, [FROM]: ip } })
    for (let i = 1; i < INVALID_AGENT_TOKENS_PER_IP; i++) {
      expect((await request(from(`guess-${i}`), 'GET', '/v1/agent/provider-config')).status).toBe(401)
    }
    // The last allowed guess is answered with 429 at once, and so is every wrong token after it.
    expect((await request(from('guess-again'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
    expect((await request(from('guess-more'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
    // Someone sharing the agent's address cannot lock the agent out: a valid token always works.
    expect((await request(from(), 'GET', '/v1/agent/provider-config')).status).toBe(200)
    expect((await request(agent(), 'GET', '/v1/agent/provider-config')).status).toBe(200)
  })

  test('behind the voice link each voice server has its own count: one with a stale token locks out no other', async () => {
    // Every voice server reaches the API from the voice link's one address; the link names the voice server.
    const link = randomIp()
    const from = (node: string | null, token?: string) => ({
      headers: {
        ...agent(undefined, token).headers,
        [FROM]: link,
        'x-linedesk-entry': 'internal',
        ...(node ? { 'x-linedesk-voice-node': node } : {}),
      },
    })
    for (let i = 1; i < INVALID_AGENT_TOKENS_PER_IP; i++) {
      expect((await request(from('10.8.0.2', `stale-${i}`), 'GET', '/v1/agent/provider-config')).status).toBe(401)
    }
    expect((await request(from('10.8.0.2', 'stale-again'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
    // Another voice server's wrong tokens still count on their own (401, not 429).
    expect((await request(from('10.8.0.3', 'stale-1'), 'GET', '/v1/agent/provider-config')).status).toBe(401)
    expect((await request(from('10.8.0.3'), 'GET', '/v1/agent/provider-config')).status).toBe(200)
    expect((await request(from(null), 'GET', '/v1/agent/provider-config')).status).toBe(200)
  })

  test('the voice server header counts only on the internal listener: changing it elsewhere opens no new count', async () => {
    const ip = randomIp()
    // Straight to the API (no entry header; outside production only), a new made-up voice server on every guess.
    const from = (i: number, token?: string) => ({
      headers: { ...agent(undefined, token).headers, [FROM]: ip, 'x-linedesk-voice-node': `10.9.0.${i}` },
    })
    for (let i = 1; i < INVALID_AGENT_TOKENS_PER_IP; i++) {
      expect((await request(from(i, `guess-${i}`), 'GET', '/v1/agent/provider-config')).status).toBe(401)
    }
    expect((await request(from(100, 'guess-again'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
    expect((await request(from(101, 'guess-more'), 'GET', '/v1/agent/provider-config')).status).toBe(429)
  })

  test('the count: per address, per voice server only on the internal listener and only for an IPv4 address', () => {
    const headers = (entry: string | null, node?: string) =>
      new Headers({
        ...(entry ? { 'x-linedesk-entry': entry } : {}),
        ...(node ? { 'x-linedesk-voice-node': node } : {}),
      })
    expect(agentTokenBucket(headers('internal', '10.8.0.2'), '172.18.0.5')).toBe('172.18.0.5 voice 10.8.0.2')
    expect(agentTokenBucket(headers('internal'), '172.18.0.5')).toBe('172.18.0.5')
    expect(agentTokenBucket(headers('public', '10.8.0.2'), '172.18.0.5')).toBe('172.18.0.5')
    expect(agentTokenBucket(headers(null, '10.8.0.2'), '172.18.0.5')).toBe('172.18.0.5')
    for (const junk of ['x'.repeat(200), '10.8.0.256', 'fd00::2', '10.8.0.2, 10.8.0.3'])
      expect(agentTokenBucket(headers('internal', junk), '172.18.0.5')).toBe('172.18.0.5')
  })
})

test('the token must be at least 32 characters and not a placeholder (the .env.example value only off a server)', () => {
  expect(agentTokenProblem(undefined)).toMatch('not set')
  expect(agentTokenProblem('change-me')).toMatch('placeholder')
  expect(agentTokenProblem('a'.repeat(31))).toMatch('shorter than 32')
  expect(agentTokenProblem('a'.repeat(32))).toBeNull()
  expect(agentTokenProblem(DEV_AGENT_TOKEN)).toBeNull()
  expect(agentTokenProblem(DEV_AGENT_TOKEN, { production: true })).toMatch('placeholder')
})

describe('S3 recordings are started by the API', () => {
  const env = {
    RECORDING_STORE: 's3',
    S3_ENDPOINT: 'https://s3.test',
    S3_BUCKET: 'calls',
    S3_ACCESS_KEY_ID: 'key-id',
    S3_SECRET_ACCESS_KEY: 'bucket-secret-0123456789',
    LIVEKIT_URL: 'ws://livekit.test:7880',
    LIVEKIT_API_KEY: 'lk-key',
    LIVEKIT_API_SECRET: 'lk-secret-lk-secret-lk-secret-lk-secret',
  }
  const before = { ...process.env }
  afterEach(() => {
    process.env = { ...before }
    vi.restoreAllMocks()
  })

  /** LiveKit's egress service: remembers the rooms it records; `starts` lists each start request. */
  function fakeEgress() {
    const realFetch = globalThis.fetch
    const recording = new Map<string, string>()
    const starts: Record<string, unknown>[] = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const target = String(url)
      if (!target.startsWith('http://livekit.test')) return realFetch(url, init)
      const body = JSON.parse(String(init!.body))
      if (target.endsWith('/ListEgress')) {
        const id = recording.get(body.room_name)
        return Response.json({ items: id ? [{ egress_id: id, room_name: body.room_name }] : [] })
      }
      expect(target).toBe('http://livekit.test:7880/twirp/livekit.Egress/StartRoomCompositeEgress')
      starts.push(body)
      const id = `EG_${starts.length}`
      recording.set(body.room_name, id)
      return Response.json({ egress_id: id })
    })
    return { starts, fetchSpy }
  }

  test('call.startRecording asks LiveKit egress to write the call into the bucket, with the keys only the API has', async () => {
    Object.assign(process.env, env)
    const { starts } = fakeEgress()
    const res = await act(agent(ws.id), 'call.startRecording', { callId: ws.call.id })
    expect(res).toMatchObject({ status: 200, body: { data: { egressId: 'EG_1' } } })
    expect(starts).toHaveLength(1)
    expect(starts[0]).toMatchObject({
      audio_only: true,
      file_outputs: [
        {
          file_type: 'OGG',
          filepath: `${ws.id}/${ws.call.id}.ogg`,
          s3: { bucket: 'calls', secret: env.S3_SECRET_ACCESS_KEY },
        },
      ],
    })
    // The agent's settings never carry the secret.
    expect(JSON.stringify((await request(agent(), 'GET', '/v1/agent/provider-config')).body)).not.toContain(
      env.S3_SECRET_ACCESS_KEY,
    )
  })

  test('a repeated start returns the egress already recording the call, and starts no second one', async () => {
    Object.assign(process.env, env)
    const own = await createWorkspace('Agent Access Retry')
    const { starts } = fakeEgress()
    const first = await act(agent(own.id), 'call.startRecording', { callId: own.call.id })
    const again = await act(agent(own.id), 'call.startRecording', { callId: own.call.id })
    expect(first.body.data).toEqual({ egressId: 'EG_1' })
    expect(again.body.data).toEqual({ egressId: 'EG_1' })
    expect(starts).toHaveLength(1)
  })

  test('refused once the call has ended, and when its assistant does not record calls', async () => {
    Object.assign(process.env, env)
    const { starts } = fakeEgress()
    const ended = await createWorkspace('Agent Access Ended')
    await db.update(calls).set({ status: 'completed' }).where(eq(calls.id, ended.call.id))
    expect((await act(agent(ended.id), 'call.startRecording', { callId: ended.call.id })).body.error).toBe(
      'the call has ended',
    )
    const unrecorded = await createWorkspace('Agent Access No Recording')
    await db.update(assistants).set({ record_calls: false }).where(eq(assistants.id, unrecorded.assistant.id))
    await db.update(calls).set({ assistant_id: unrecorded.assistant.id }).where(eq(calls.id, unrecorded.call.id))
    expect((await act(agent(unrecorded.id), 'call.startRecording', { callId: unrecorded.call.id })).body.error).toBe(
      "the call's assistant does not record calls",
    )
    expect(starts).toHaveLength(0)
  })

  test("refused when the store is not S3, for another workspace's call, and for members", async () => {
    Object.assign(process.env, { ...env, RECORDING_STORE: 'file' })
    expect((await act(agent(ws.id), 'call.startRecording', { callId: ws.call.id })).body.error).toBe(
      'the recording storage in effect is not S3',
    )
    const other = await createWorkspace('Agent Access Other')
    expect((await act(agent(other.id), 'call.startRecording', { callId: ws.call.id })).body.error).toBe(
      'call not found',
    )
    expect((await act(ws.owner, 'call.startRecording', { callId: ws.call.id })).status).toBe(403)
  })

  test('names what is missing, never the values', () => {
    expect(() => s3EgressRequest('room', 'ws_1/call_1.ogg', { endpoint: 'https://s3.test', bucket: 'calls' })).toThrow(
      'S3 recording storage is missing: access_key_id, secret_access_key',
    )
  })
})
