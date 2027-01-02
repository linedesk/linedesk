import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../src/index.ts'

describe('the server address', () => {
  afterEach(() => {
    delete process.env.LINEDESK_URL
    delete process.env.LINEDESK_API_KEY
  })
  it('refuses plain http to another machine, also from LINEDESK_URL', async () => {
    process.env.LINEDESK_URL = 'http://linedesk.example.com'
    process.env.LINEDESK_API_KEY = 'ldp_test'
    const err: string[] = []
    const code = await main(['whoami'], { out: () => {}, err: t => err.push(t) })
    expect(code).toBe(1)
    expect(err.join('\n')).toContain('https://')
  })
})

describe('--help', () => {
  const action = {
    name: 'call.markDone',
    description: 'Mark a call done',
    input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.LINEDESK_URL
    delete process.env.LINEDESK_API_KEY
  })
  const run = async (argv: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const calls: { url: string; method?: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: { method?: string }) => {
      calls.push({ url, ...(init?.method ? { method: init.method } : {}) })
      return new Response(JSON.stringify({ actions: [action] }), { status: 200 })
    })
    const code = await main(argv, { out: t => out.push(t), err: t => err.push(t) })
    return { code, out: out.join('\n'), err: err.join('\n'), calls }
  }
  it('shows usage for the own commands, with no key and no server', async () => {
    for (const argv of [
      ['--help'],
      ['login', '--help'],
      ['whoami', '--help'],
      ['get', '--help'],
      ['help', 'login', '--help'],
    ]) {
      const r = await run(argv)
      expect(r.code).toBe(0)
      expect(r.out).toContain('linedesk: run Linedesk from the terminal')
      expect(r.calls).toEqual([])
    }
  })
  it('shows the fields of an action and sends no action', async () => {
    process.env.LINEDESK_URL = 'https://linedesk.example.com'
    process.env.LINEDESK_API_KEY = 'ldp_test'
    for (const argv of [
      ['call.markDone', '--help'],
      ['run', 'call.markDone', '--help'],
      ['help', 'call.markDone', '--help'],
    ]) {
      const r = await run(argv)
      expect(r.code).toBe(0)
      expect(r.out).toContain('call.markDone: Mark a call done')
      expect(r.out).toContain('--id')
      expect(r.calls.every(c => c.method === 'GET')).toBe(true)
      expect(r.calls.some(c => c.url.includes('/v1/actions/'))).toBe(false)
    }
  })
})

describe('--json input', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  it('refuses a missing JSON value without sending an action', async () => {
    vi.stubEnv('LINEDESK_URL', 'https://linedesk.example.com')
    vi.stubEnv('LINEDESK_API_KEY', 'ldp_test')
    const action = {
      name: 'call.markDone',
      description: 'Mark a call done',
      input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    }
    const calls: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init?: { method?: string }) => {
      calls.push(init?.method ?? 'GET')
      return new Response(JSON.stringify({ actions: [action] }), { status: 200 })
    })
    const err: string[] = []
    const code = await main(['call.markDone', '--id', 'c_1', '--json'], { out: () => {}, err: t => err.push(t) })
    expect(code).toBe(1)
    expect(err.join('\n')).toContain('--json requires a JSON object')
    expect(calls).not.toContain('POST')
  })
})
