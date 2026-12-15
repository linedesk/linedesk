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

describe('running an action', () => {
  const nullableText = { anyOf: [{ type: 'string' }, { type: 'null' }] }
  const action = {
    name: 'contact.update',
    description: 'Change a contact',
    input: {
      type: 'object',
      properties: {
        contactId: { type: 'string' },
        note: nullableText,
        company: nullableText,
        nested: { type: 'object', properties: { text: { type: ['string', 'null'] } } },
        size: { anyOf: [{ type: 'string' }, { type: 'number' }] },
      },
    },
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.LINEDESK_URL
    delete process.env.LINEDESK_API_KEY
  })
  it('sends digits as text to a field that takes text or null', async () => {
    process.env.LINEDESK_URL = 'https://linedesk.example.com'
    process.env.LINEDESK_API_KEY = 'ldp_test'
    const sent: unknown[] = []
    vi.stubGlobal('fetch', async (_url: string, init?: { body?: string }) => {
      if (init?.body) sent.push(JSON.parse(init.body))
      return Response.json({ actions: [action] })
    })
    const argv = ['contact.update', '--contactId', '1', '--note', '12345', '--company', 'null']
    const code = await main([...argv, '--nested.text', '67', '--size', '8'], { out: () => {}, err: () => {} })
    expect(code).toBe(0)
    expect(sent).toEqual([{ contactId: '1', note: '12345', company: null, nested: { text: '67' }, size: 8 }])
  })
})
