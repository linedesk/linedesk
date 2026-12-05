import { expect, test, vi } from 'vitest'
import { ActionError, apiClientFromEnv, apiUrlFromEnv, apiUrlProblem, createApiClient } from './api-client.ts'

const client = (response: () => Response) => {
  const fakeFetch = vi.fn<typeof fetch>(async () => response())
  return { api: createApiClient({ baseUrl: 'http://api.test', token: 'agent-token', fetch: fakeFetch }), fakeFetch }
}

test('providerSettings reads the agent endpoint with the agent token', async () => {
  const body = { stt: null, llm: { provider: 'openrouter', api_key: 'sk-or-secret', model: null }, tts: null }
  const { api, fakeFetch } = client(() => Response.json(body))
  expect(await api.providerSettings()).toEqual(body)
  const [url, init] = fakeFetch.mock.calls[0]!
  expect(String(url)).toBe('http://api.test/v1/agent/provider-config')
  expect((init!.headers as Record<string, string>).authorization).toBe('Bearer agent-token')
})

test('providerSettings errors carry the status and the API error text, never the body', async () => {
  const forbidden = (await client(() =>
    Response.json({ ok: false, error: 'missing permission agent' }, { status: 403 }),
  )
    .api.providerSettings()
    .catch((e: Error) => e)) as Error
  expect(forbidden).toBeInstanceOf(ActionError)
  expect(forbidden.message).toBe('provider-config failed (403): missing permission agent')

  const conflict = (await client(() =>
    Response.json({ ok: false, error: 'stored keys cannot be decrypted: check SECRETS_KEY' }, { status: 409 }),
  )
    .api.providerSettings()
    .catch((e: Error) => e)) as Error
  expect(conflict.message).toBe('provider-config failed (409): stored keys cannot be decrypted: check SECRETS_KEY')

  const notJson = (await client(
    () => new Response('<html>Bad Gateway</html>', { status: 502, statusText: 'Bad Gateway' }),
  )
    .api.providerSettings()
    .catch((e: Error) => e)) as Error
  expect(notJson.message).toBe('provider-config failed (502): Bad Gateway')

  // A 200 whose body is not JSON comes back as null; the config check rejects it without echoing anything.
  expect(await client(() => new Response('not json')).api.providerSettings()).toBeNull()
})

test('run drops U+FFFD from speech text and keeps every other letter, so the API never refuses a call write', async () => {
  const { api, fakeFetch } = client(() => Response.json({ ok: true, rows: [] }))
  const R = String.fromCharCode(0xfffd)
  const def = { name: 'call.note' } as never
  await api.run(def, { text: `Gespr${R}ch über 日本語`, list: [`a${R}`] } as never)
  const [, init] = fakeFetch.mock.calls[0]!
  expect(JSON.parse(String(init!.body))).toEqual({ text: 'Gesprch über 日本語', list: ['a'] })
})

test('apiUrlProblem: https anywhere, plain http only on loopback, private addresses and service names', () => {
  for (const ok of [
    'https://linedesk.example.com',
    'https://app.example.herokuapp.com',
    'http://localhost:3100',
    'http://team.localhost:3100',
    'http://proxy:3100',
    'http://proxy.railway.internal:3100',
    'http://127.0.0.1:3100',
    'http://10.0.0.5:3100',
    'http://172.20.1.2',
    'http://192.168.1.10',
    'http://[::1]:3100',
    'http://[fd00::2]:3100',
  ])
    expect(apiUrlProblem(ok), ok).toBeNull()
  for (const bad of [
    'http://linedesk.example.com',
    'http://app.example.herokuapp.com',
    'http://internal.example.com',
    'http://proxy.internal.example.com',
    'http://203.0.113.7:3100',
    'http://172.32.0.1',
    'http://[2001:db8::1]:3100',
  ])
    expect(apiUrlProblem(bad), bad).toMatch(/unencrypted/)
  expect(apiUrlProblem('ftp://proxy')).toMatch(/https:\/\/ or http:\/\//)
  expect(apiUrlProblem('not a url')).toMatch(/not a valid address/)
})

test('apiClientFromEnv refuses an http address on the internet before sending the token anywhere', () => {
  expect(() =>
    apiClientFromEnv({ AGENT_API_TOKEN: 'agent-token', LINEDESK_API_URL: 'http://linedesk.example.com' }),
  ).toThrow(/unencrypted/)
  expect(() =>
    apiClientFromEnv({ AGENT_API_TOKEN: 'agent-token', LINEDESK_API_URL: 'http://proxy:3100' }),
  ).not.toThrow()
})

test('apiUrlFromEnv: LINEDESK_API_URL first, else LINEDESK_API_HOST on the internal port, else localhost', () => {
  expect(apiUrlFromEnv({ LINEDESK_API_URL: 'https://x.example.com', LINEDESK_API_HOST: 'linedesk-abc' })).toBe(
    'https://x.example.com',
  )
  expect(apiUrlFromEnv({ LINEDESK_API_HOST: 'linedesk-abc' })).toBe('http://linedesk-abc:3100')
  expect(apiUrlFromEnv({ LINEDESK_API_HOST: ' linedesk-abc:4000 ' })).toBe('http://linedesk-abc:4000')
  expect(apiUrlFromEnv({})).toBe('http://localhost:3100')
  expect(apiUrlFromEnv({ LINEDESK_API_HOST: 'fd12::7' })).toBe('http://[fd12::7]:3100')
  expect(apiUrlFromEnv({ LINEDESK_API_HOST: '[fd12::7]' })).toBe('http://[fd12::7]:3100')
  expect(apiUrlFromEnv({ LINEDESK_API_HOST: '[fd12::7]:4000' })).toBe('http://[fd12::7]:4000')
  expect(apiUrlProblem(apiUrlFromEnv({ LINEDESK_API_HOST: 'fd12::7' }))).toBeNull()
  // A Render host name is one label, so plain http passes; a public name does not.
  expect(apiUrlProblem(apiUrlFromEnv({ LINEDESK_API_HOST: 'linedesk-abc' }))).toBeNull()
  expect(apiUrlProblem(apiUrlFromEnv({ LINEDESK_API_HOST: 'linedesk.onrender.com' }))).toMatch(/unencrypted/)
})
