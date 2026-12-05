// Read sync without Electric (READ_SYNC=poll, src/poll-sync.ts): the caller's workspace only, the shape proxy's
// filter, deletes, and no row lost to a transaction that commits after a later one.
import { call_events, calls, tableNames, transcript_segments, webhook_endpoints } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, test } from 'vitest'
import { db, pool } from '../src/db.ts'
import {
  decodeCursor,
  encodeCursor,
  ensurePollIndexes,
  FALLBACK_LAG_MS,
  keepMarks,
  MAX_MARKS,
  pollDbPool,
  pollIndexName,
  readSyncMode,
  settleMarks,
  SLOW_TX_MS,
} from '../src/poll-sync.ts'
import { shapeFilter, shapeShowsNothing } from '../src/records.ts'
import { addMember, agent, createWorkspace, request, type Caller, type User, type Workspace } from './helpers.ts'

let a: Workspace
let b: Workspace
let memberOfA: User

beforeAll(async () => {
  a = await createWorkspace('Brightwater Plumbing & Heating')
  b = await createWorkspace('Other Business')
  memberOfA = await addMember(a.id, 'member')
  owners(a, b)
})

type Change = { row?: Record<string, unknown> & { id: string }; removed?: string }
type Answer = { reset: boolean; changes: Change[]; cursor: string; more: boolean }

/** The workspace each caller reads (its session's). */
const home = new Map<Caller, string>()
const owners = (...list: Workspace[]) => list.forEach(w => home.set(w.owner, w.id))

async function poll(who: Caller, table: string, cursor?: string, ws = home.get(who) ?? a.id) {
  const query = new URLSearchParams({ workspace: ws, ...(cursor ? { cursor } : {}) })
  return request(who, 'GET', `/v1/poll/${table}?${query}`, undefined, { 'x-workspace-id': ws }) as Promise<{
    status: number
    body: Answer
  }>
}

/** Polls until a pass ends, as the browser does; returns every change and the last cursor. */
async function pollAll(who: Caller, table: string, cursor?: string) {
  const changes: Change[] = []
  let reset = false
  for (;;) {
    const { status, body } = await poll(who, table, cursor)
    expect(status).toBe(200)
    reset ||= body.reset
    changes.push(...body.changes)
    cursor = body.cursor
    if (!body.more) return { changes, cursor, reset }
  }
}

const ids = (changes: Change[]) => changes.flatMap(c => (c.row ? [c.row.id] : []))
const removed = (changes: Change[]) => changes.flatMap(c => (c.removed ? [c.removed] : []))

describe('the cursor', () => {
  test('READ_SYNC=poll turns it on; anything else is Electric', () => {
    expect(readSyncMode({ READ_SYNC: 'poll' })).toBe('poll')
    expect(readSyncMode({ READ_SYNC: ' POLL ' })).toBe('poll')
    expect(readSyncMode({})).toBe('electric')
    expect(readSyncMode({ READ_SYNC: 'electric' })).toBe('electric')
  })

  test('the safe point moves past a mark only once every transaction from before it has ended', () => {
    const marks = [
      { v: 10, at: 1000 },
      { v: 20, at: 2000 },
    ]
    expect(settleMarks(5, marks, 1500, 3000)).toEqual({ firm: 10, waiting: [{ v: 20, at: 2000 }] })
    expect(settleMarks(5, marks, null, 3000)).toEqual({ firm: 20, waiting: [] })
    expect(settleMarks(5, marks, 500, 3000)).toEqual({ firm: 5, waiting: marks })
    // A transaction open for too long is not waited for.
    expect(settleMarks(5, marks, 500, 2000 + SLOW_TX_MS + 1).firm).toBe(20)
  })

  test('a transaction held over many polls: the oldest mark stays and settles by SLOW_TX_MS, so the safe point moves', () => {
    const t0 = 1_000_000
    const longTx = t0 - 1000 // started before the first mark, never ends
    let firm = 0
    let marks: { v: number; at: number }[] = []
    let now = t0
    for (let poll = 0; poll < 30; poll++) {
      const settled = settleMarks(firm, marks, longTx, now)
      firm = settled.firm
      marks = keepMarks(settled.waiting, { v: 100 + poll, at: now })
      expect(marks.length).toBeLessThanOrEqual(MAX_MARKS)
      now += 3000
    }
    expect(firm).toBe(0) // the transaction still runs, nothing settled yet
    expect(marks[0]).toEqual({ v: 100, at: t0 }) // the oldest mark was kept
    now = t0 + SLOW_TX_MS + 1
    firm = settleMarks(firm, marks, longTx, now).firm
    expect(firm).toBeGreaterThanOrEqual(100)
  })

  test("when Postgres hides some sessions' transactions, a version settles after a fixed lag", () => {
    const marks = [{ v: 10, at: 1000 }]
    expect(settleMarks(0, marks, 'unknown', 1000 + FALLBACK_LAG_MS - 1).firm).toBe(0)
    expect(settleMarks(0, marks, 'unknown', 1000 + FALLBACK_LAG_MS + 1).firm).toBe(10)
  })

  test('the poll answers nothing exactly where shapeFilter lets nothing through', () => {
    for (const table of tableNames)
      for (const permissions of [['call:read'], ['call:read', 'settings:write']])
        expect(shapeShowsNothing(table, permissions)).toBe(shapeFilter(table, permissions).endsWith(' AND false'))
  })

  test('another scope, a cursor too old or anything malformed starts afresh', () => {
    const now = Date.now()
    const c = { k: 'key', f: 3, m: [{ v: 4, at: now }], t: now }
    expect(decodeCursor(encodeCursor(c), 'key', now)).toEqual({ ...c, p: undefined })
    expect(decodeCursor(encodeCursor(c), 'other', now)).toBeNull()
    expect(decodeCursor(encodeCursor({ ...c, t: now - 20 * 24 * 3600_000 }), 'key', now)).toBeNull()
    expect(decodeCursor(encodeCursor({ ...c, f: -1 }), 'key', now)).toBeNull()
    expect(decodeCursor('not a cursor', 'key', now)).toBeNull()
    expect(decodeCursor(undefined, 'key', now)).toBeNull()
  })
})

describe('GET /v1/poll/:table', () => {
  test.each(tableNames)("%s: the caller's workspace only", async table => {
    const { changes, reset } = await pollAll(b.owner, table)
    expect(reset).toBe(true)
    for (const c of changes) if (c.row) expect(c.row.workspace_id).toBe(b.id)
    const mine = await pollAll(a.owner, table)
    for (const c of mine.changes) if (c.row) expect(c.row.workspace_id).toBe(a.id)
  })

  test("a cursor made for another workspace is not used there (that one's table loads afresh)", async () => {
    const { cursor } = await pollAll(a.owner, 'calls')
    const { body } = await poll(b.owner, 'calls', cursor)
    expect(body.reset).toBe(true)
    expect(ids(body.changes)).not.toContain(a.call.id)
  })

  test('rows come as Electric delivers them: timestamps as Postgres prints them in UTC, int8 as numbers', async () => {
    const { changes } = await pollAll(a.owner, 'calls')
    const call = changes.find(c => c.row?.id === a.call.id)!.row!
    expect(call.started_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?\+00$/)
    expect(typeof call.version).toBe('number')
    expect(typeof call.unread).toBe('boolean')
  })

  test('changes, deletes and a call deleted in the inbox reach the next poll', async () => {
    const ws = await createWorkspace('Poll Changes')
    owners(ws)
    const first = await pollAll(ws.owner, 'calls')
    expect(ids(first.changes)).toContain(ws.call.id)
    await db.update(calls).set({ title: 'Changed' }).where(eq(calls.id, ws.call.id))
    const changed = await pollAll(ws.owner, 'calls', first.cursor)
    expect(changed.reset).toBe(false)
    expect(changed.changes.find(c => c.row?.id === ws.call.id)?.row?.title).toBe('Changed')

    await db.update(calls).set({ deleted_at: new Date().toISOString() }).where(eq(calls.id, ws.call.id))
    const gone = await pollAll(ws.owner, 'calls', changed.cursor)
    expect(removed(gone.changes)).toEqual([ws.call.id])

    const segment = `seg_${crypto.randomUUID()}`
    await db.insert(transcript_segments).values({
      id: segment,
      workspace_id: ws.id,
      call_id: ws.call.id,
      speaker: 'caller',
      text: 'Hi',
      at_ms: 0,
    } as never)
    const segs = await pollAll(ws.owner, 'transcript_segments')
    expect(ids(segs.changes)).toContain(segment)
    await db.delete(transcript_segments).where(eq(transcript_segments.id, segment))
    const deleted = await pollAll(ws.owner, 'transcript_segments', segs.cursor)
    expect(removed(deleted.changes)).toContain(segment)
  })

  test('a transaction that commits after a later one is not lost (the sequence gap)', async () => {
    const ws = await createWorkspace('Poll Gap')
    owners(ws)
    const start = await pollAll(ws.owner, 'call_events')
    const slow = await pool.connect()
    try {
      await slow.query('begin')
      // Takes its version now, commits last.
      await slow.query(
        `insert into call_events (id, workspace_id, call_id, kind) values ('ev_slow_${ws.id}', $1, $2, 'listened')`,
        [ws.id, ws.call.id],
      )
      await db
        .insert(call_events)
        .values({ id: `ev_fast_${ws.id}`, workspace_id: ws.id, call_id: ws.call.id, kind: 'listened' } as never)
      const before = await pollAll(ws.owner, 'call_events', start.cursor)
      expect(ids(before.changes)).toEqual([`ev_fast_${ws.id}`])
      await slow.query('commit')
      const after = await pollAll(ws.owner, 'call_events', before.cursor)
      expect(ids(after.changes)).toContain(`ev_slow_${ws.id}`)
    } finally {
      slow.release()
    }
  })

  test('large tables come in pages', async () => {
    const ws = await createWorkspace('Poll Pages')
    owners(ws)
    const rows = Array.from({ length: 1205 }, (_, i) => ({
      id: `seg_${ws.id}_${i}`,
      workspace_id: ws.id,
      call_id: ws.call.id,
      speaker: 'caller',
      text: `line ${i}`,
      at_ms: i,
    }))
    await db.insert(transcript_segments).values(rows as never)
    const first = await poll(ws.owner, 'transcript_segments')
    expect(first.body.more).toBe(true)
    expect(first.body.changes).toHaveLength(1000)
    const all = await pollAll(ws.owner, 'transcript_segments')
    expect(new Set(ids(all.changes)).size).toBe(1205)
  })

  test('webhook endpoints (their URLs can carry a token) reach owners and admins only', async () => {
    await db.insert(webhook_endpoints).values({
      id: `wh_${crypto.randomUUID()}`,
      workspace_id: a.id,
      url: 'https://hooks.example/secret-token',
      created_by: a.owner.userId,
    } as never)
    expect((await pollAll(memberOfA, 'webhook_endpoints')).changes).toEqual([])
    expect((await pollAll(a.owner, 'webhook_endpoints')).changes.length).toBeGreaterThan(0)
  })

  test('the same refusals as the shape proxy: another workspace, the agent, tables that are not synced', async () => {
    expect(await poll(a.owner, 'calls', undefined, b.id)).toMatchObject({
      status: 403,
      body: { code: 'workspace_access_lost' },
    })
    expect((await request(agent(a.id), 'GET', '/v1/poll/calls')).status).toBe(403)
    for (const table of ['commands', 'user', 'session', 'member', 'sync_deletes'])
      expect((await request(a.owner, 'GET', `/v1/poll/${table}`)).status).toBe(404)
  })
})

describe('the poll indexes', () => {
  test('built at start in poll mode; an invalid one left by a failed build is built again', async () => {
    const poolForPolls = pollDbPool()
    await ensurePollIndexes(poolForPolls, () => {})
    const valid = async (name: string) =>
      (
        await pool.query<{ valid: boolean }>(
          'select i.indisvalid as valid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = $1',
          [name],
        )
      ).rows[0]?.valid
    for (const table of tableNames) expect(await valid(pollIndexName(table))).toBe(true)
    // As a failed CREATE INDEX CONCURRENTLY leaves it.
    await pool.query(
      `update pg_index set indisvalid = false where indexrelid = '"${pollIndexName('calls')}"'::regclass`,
    )
    const lines: string[] = []
    expect(await ensurePollIndexes(poolForPolls, line => lines.push(line))).toBe(1)
    expect(lines[0]).toContain('invalid')
    expect(await valid(pollIndexName('calls'))).toBe(true)
  })
})
