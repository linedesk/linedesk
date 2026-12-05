import { CLIENT_PROTOCOL } from '@linedesk/actions'
import { describe, expect, it } from 'vitest'
import type { TableSink } from './adapter.ts'
import { pollAdapter } from './poll.ts'
import type { WorkspaceRefusal } from './refusal.ts'
import { eventually, quietFor } from './testing.ts'

type Row = { id: string; version: number; title?: string }
type Change = { row: Row } | { removed: string }
type Answer = { reset?: boolean; changes?: Change[]; cursor: string; more?: boolean }

/** A stand-in for GET /v1/poll/:table: answers from a queue, or 'later' (never). Records each request. */
function fakeServer() {
  const requests: { url: URL; headers: Headers }[] = []
  const answers: (Answer | { status: number; body?: unknown } | 'down')[] = []
  const fetch = (async (input: string, init: RequestInit) => {
    requests.push({ url: new URL(input, 'http://x'), headers: new Headers(init.headers) })
    const next = answers.shift()
    if (next === 'down') throw new TypeError('network')
    if (!next) return new Promise<Response>(() => {}) // the server takes its time
    if ('status' in next) return new Response(JSON.stringify(next.body ?? {}), { status: next.status })
    const body = { reset: false, changes: [], more: false, ...next }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'x-workspace-state': 'active' } })
  }) as unknown as typeof globalThis.fetch
  return { fetch, requests, answers }
}

function memorySink(saved?: unknown) {
  const rows = new Map<string, Row>()
  let cursor = saved
  const refusals: WorkspaceRefusal[] = []
  const states: string[] = []
  const reach: boolean[] = []
  let upserts = 0
  const sink: TableSink = {
    refuse: r => void refusals.push(r),
    workspaceState: s => void states.push(s),
    reachable: ok => void reach.push(ok),
    upsert: r => {
      upserts += r.length
      r.forEach(row => rows.set(row.id, row as never))
    },
    remove: ids => ids.forEach(id => rows.delete(id)),
    replaceAll: r => {
      rows.clear()
      r.forEach(row => rows.set(row.id, row as never))
    },
    loadCursor: async () => cursor,
    saveCursor: c => {
      cursor = c
    },
  }
  return { sink, rows, refusals, states, reach, cursor: () => cursor, upserts: () => upserts }
}

const row = (id: string, version: number, title?: string): Change => ({ row: { id, version, title } })
const slow = { delayMs: () => 5, liveMs: 1_000_000, pollMs: 1_000_000 }

describe('poll adapter', () => {
  it('loads a table afresh without a cursor, with the workspace, account and protocol on every request', async () => {
    const server = fakeServer()
    const store = memorySink()
    server.answers.push({ reset: true, changes: [row('a', 1), row('b', 2)], cursor: 'c1' })
    const stop = pollAdapter('', { ...slow, fetch: server.fetch, workspaceId: 'ws_a', account: 'u1' }).start(
      'calls',
      store.sink,
    )
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect([...store.rows.keys()]).toEqual(['a', 'b'])
    const { url, headers } = server.requests[0]!
    expect(url.pathname).toBe('/v1/poll/calls')
    expect(url.searchParams.get('workspace')).toBe('ws_a')
    expect(url.searchParams.get('cursor')).toBeNull()
    expect(headers.get('x-workspace-id')).toBe('ws_a')
    expect(headers.get('x-linedesk-account')).toBe('u1')
    expect(headers.get('x-linedesk-client')).toBe(String(CLIENT_PROTOCOL))
    expect(store.states).toEqual(['active'])
    expect(store.reach).toEqual([true])
    stop()
  })

  it('a fresh load replaces the table once all its pages are in, rows deleted meanwhile included', async () => {
    const server = fakeServer()
    const store = memorySink()
    store.rows.set('old', { id: 'old', version: 1 })
    server.answers.push(
      { reset: true, changes: [row('a', 1), row('b', 2)], cursor: 'p1', more: true },
      { changes: [{ removed: 'a' }, row('c', 3)], cursor: 'c2' },
    )
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c2' }))
    expect([...store.rows.keys()].sort()).toEqual(['b', 'c'])
    expect(server.requests[1]!.url.searchParams.get('cursor')).toBe('p1')
    stop()
  })

  it('a second reset in the middle of a fresh load starts the buffer again', async () => {
    const server = fakeServer()
    const store = memorySink()
    server.answers.push(
      { reset: true, changes: [row('a', 1)], cursor: 'p1', more: true },
      { reset: true, changes: [row('b', 2)], cursor: 'c1' },
    )
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect([...store.rows.keys()]).toEqual(['b'])
    stop()
  })

  it('continues from the saved cursor, applies changes and deletes in order, and skips rows it already has', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'c0' })
    store.rows.set('a', { id: 'a', version: 1 })
    server.answers.push({ changes: [row('a', 5, 'new'), { removed: 'b' }, row('c', 6)], cursor: 'c1' })
    server.answers.push({ changes: [row('a', 5, 'new'), row('c', 6)], cursor: 'c2' }) // the server sends recent rows again
    const adapter = pollAdapter('', { ...slow, fetch: server.fetch })
    const stop = adapter.start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect(server.requests[0]!.url.searchParams.get('cursor')).toBe('c0')
    expect(store.rows.get('a')?.title).toBe('new')
    expect(store.upserts()).toBe(2)
    await adapter.refresh!(['calls'])
    expect(store.cursor()).toEqual({ poll: 'c2' })
    expect(store.upserts()).toBe(2)
    stop()
  })

  it('a cursor of another kind (Electric) is not sent: the table loads afresh', async () => {
    const server = fakeServer()
    const store = memorySink({ offset: '0_0', handle: 'h1' })
    server.answers.push({ reset: true, changes: [row('a', 1)], cursor: 'c1' })
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect(server.requests[0]!.url.searchParams.get('cursor')).toBeNull()
    stop()
  })

  it('the server not taking the cursor (reset) replaces the table', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'too-old' })
    store.rows.set('gone', { id: 'gone', version: 1 })
    server.answers.push({ reset: true, changes: [row('a', 2)], cursor: 'c1' })
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect([...store.rows.keys()]).toEqual(['a'])
    stop()
  })

  it('refresh reads every table at once, live ones too, and resolves once a read that started after it is done', async () => {
    const server = fakeServer()
    const calls = memorySink({ poll: 'c0' })
    const numbers = memorySink({ poll: 'n0' })
    const adapter = pollAdapter('', { ...slow, fetch: server.fetch, liveTables: ['calls'] })
    server.answers.push({ cursor: 'c1' }, { cursor: 'n1' })
    const stops = [adapter.start('calls', calls.sink), adapter.start('phone_numbers', numbers.sink)]
    await eventually(() => expect(server.requests).toHaveLength(2))
    await eventually(() => expect(numbers.cursor()).toEqual({ poll: 'n1' }))
    server.answers.push({ changes: [row('x', 9)], cursor: 'c2' }, { changes: [row('n', 9)], cursor: 'n2' })
    await adapter.refresh!()
    expect(calls.rows.has('x')).toBe(true)
    expect(numbers.rows.has('n')).toBe(true)
    stops.forEach(s => s())
  })

  it('a refresh during a read waits for the read after it', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'c0' })
    const adapter = pollAdapter('', { ...slow, fetch: server.fetch })
    const stop = adapter.start('calls', store.sink) // its first read waits on the server
    await eventually(() => expect(server.requests).toHaveLength(1))
    let done = false
    void Promise.resolve(adapter.refresh!(['calls'])).then(() => (done = true))
    await quietFor()
    expect(done).toBe(false)
    stop()
    await eventually(() => expect(done).toBe(true)) // a stopped table answers who waits
  })

  it('refresh with fresh reads from the start and replaces the table', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'c0' })
    server.answers.push({ cursor: 'c1' })
    const adapter = pollAdapter('', { ...slow, fetch: server.fetch })
    const stop = adapter.start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    store.rows.set('stale', { id: 'stale', version: 1 })
    server.answers.push({ reset: true, changes: [row('a', 1)], cursor: 'c2' })
    await adapter.refresh!(['calls'], { fresh: true })
    expect(server.requests[1]!.url.searchParams.get('cursor')).toBeNull()
    expect([...store.rows.keys()]).toEqual(['a'])
    stop()
  })

  it('tries again after a network error or a 5xx, and says the server cannot be reached meanwhile', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'c0' })
    server.answers.push('down', { status: 503 }, { changes: [row('a', 1)], cursor: 'c1' })
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.cursor()).toEqual({ poll: 'c1' }))
    expect(store.reach).toEqual([false, false, true])
    expect(server.requests.map(r => r.url.searchParams.get('cursor'))).toEqual(['c0', 'c0', 'c0'])
    stop()
  })

  it('stops for good on a refusal and tells the sink', async () => {
    const server = fakeServer()
    const store = memorySink({ poll: 'c0' })
    server.answers.push({ status: 403, body: { code: 'workspace_switched', activeWorkspaceId: 'ws_b' } })
    const stop = pollAdapter('', { ...slow, fetch: server.fetch }).start('calls', store.sink)
    await eventually(() => expect(store.refusals).toEqual([{ code: 'workspace_switched', activeWorkspaceId: 'ws_b' }]))
    await quietFor()
    expect(server.requests).toHaveLength(1)
    stop()
  })

  it('reads live tables every few seconds and the others less often', async () => {
    const server = fakeServer()
    const live = memorySink({ poll: 'c0' })
    const other = memorySink({ poll: 'n0' })
    for (let i = 0; i < 50; i++) server.answers.push({ cursor: `c${i}` })
    const adapter = pollAdapter('', { fetch: server.fetch, liveTables: ['calls'], liveMs: 5, pollMs: 1_000_000 })
    const stops = [adapter.start('calls', live.sink), adapter.start('phone_numbers', other.sink)]
    await eventually(() =>
      expect(server.requests.filter(r => r.url.pathname.endsWith('/calls')).length).toBeGreaterThan(3),
    )
    expect(server.requests.filter(r => r.url.pathname.endsWith('/phone_numbers'))).toHaveLength(1)
    stops.forEach(s => s())
  })
})
