// Read sync without Electric (READ_SYNC=poll): GET /v1/poll/:table answers what changed in one table of the caller's
// workspace since the client's cursor, straight from Postgres. For installs on a managed Postgres without logical
// replication (Electric needs it). Same tables, same row filter (shapeFilter, as SQL) and the same row values as the
// Electric shape proxy.
//
// - Changes: every synced row has a `version` from one sequence (`row_version`), set on insert and bumped by trigger
//   on every update; a delete leaves a row in `sync_deletes` with a version from the same sequence (migration 0200).
//   A poll reads both above the cursor, in version order, at most PAGE_ROWS at a time (`more`: ask again at once).
// - The sequence gap: a transaction that took a lower version can commit after a higher one was read. So the cursor
//   only moves past a version once every transaction that was running when that version was taken has ended
//   (pg_stat_activity.xact_start). Until then each poll reads the rows above the safe point again (the client skips
//   the ones it has). A transaction running longer than SLOW_TX_MS is not waited for. When Postgres does not show
//   every session's transaction (track_activities off, a writer under another role without pg_read_all_stats), a
//   fixed lag (FALLBACK_LAG_MS) stands in.
// - A row that leaves the filter (a call deleted in the inbox, `deleted_at`) is sent as removed, as Electric does.
// - Deletes are kept SYNC_DELETES_KEEP_DAYS (jobs.ts prunes them); an older cursor, or one for another table,
//   workspace or filter, is not used: the table loads afresh (`reset`), and the client replaces its copy.
// - Its own few database connections (POLL_DB_CONNECTIONS), so open browsers never take the connections writes and
//   the voice agent need; a poll that waits too long for one is answered 503 and the browser tries again later.
// - The index each poll reads by, (workspace_id, version) on every synced table, is built at the API's start in poll
//   mode only (ensurePollIndexes), concurrently, not in a migration: a migration would lock the tables calls write.
import { createHash } from 'node:crypto'
import { createDb, pg, sync_deletes, syncedTables, type TableName, type Tx } from '@linedesk/db'
import { getTableName, lt } from 'drizzle-orm'
import { shapeFilter, shapeShowsNothing } from './records.ts'

export type ReadSyncMode = 'electric' | 'poll'
/** How this install syncs reads to the browser: Electric (the default) or polling Postgres (READ_SYNC=poll). */
export const readSyncMode = (env: { READ_SYNC?: string } = process.env): ReadSyncMode =>
  env.READ_SYNC?.trim().toLowerCase() === 'poll' ? 'poll' : 'electric'

export const PAGE_ROWS = 1000
/** A transaction open longer than this is not waited for (a stuck session must not stop every poll moving on). */
export const SLOW_TX_MS = 5 * 60_000
/** Without a full view of the running transactions: a version counts as final this long after it was read. */
export const FALLBACK_LAG_MS = 10_000
export const SYNC_DELETES_KEEP_DAYS = 14
/** A cursor this old may have missed deletes that were pruned since: load afresh. */
const CURSOR_MAX_AGE_MS = (SYNC_DELETES_KEEP_DAYS - 1) * 24 * 3600_000
export const MAX_MARKS = 8
/** How long one look at the running transactions and the sequence serves every poll (one query a second at most). */
const PROBE_TTL_MS = 1000

/** A sequence value read at `at` (ms): every version up to `v` is final once no transaction from before `at` runs. */
type Mark = { v: number; at: number }
type Cursor = {
  /** What the cursor was made for (table, workspace, filter): another one starts afresh. */
  k: string
  /** Every version up to this one is read and final. */
  f: number
  /** Within a pass of several pages: read up to here already. */
  p?: number
  m: Mark[]
  /** When the pass started (ms): a cursor older than the kept deletes starts afresh. */
  t: number
}

export type PollChange = { row: Record<string, unknown> } | { removed: string }
export type PollAnswer = { reset: boolean; changes: PollChange[]; cursor: string; more: boolean }

const scopeKey = (table: TableName, workspaceId: string, filter: string) =>
  createHash('sha256').update(`1|${table}|${workspaceId}|${filter}`).digest('base64url').slice(0, 16)

export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')

export function decodeCursor(raw: string | undefined, key: string, now: number): Cursor | null {
  if (!raw) return null
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString()) as Cursor
    const num = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
    if (c.k !== key || !num(c.f) || !num(c.t) || (c.p !== undefined && !num(c.p))) return null
    if (!Array.isArray(c.m) || c.m.length > MAX_MARKS || !c.m.every(m => num(m?.v) && num(m?.at))) return null
    if (now - c.t > CURSOR_MAX_AGE_MS || c.t > now + 60_000) return null
    return { k: c.k, f: c.f, p: c.p, m: c.m.map(m => ({ v: m.v, at: m.at })), t: c.t }
  } catch {
    return null
  }
}

/**
 * When the running transactions started: the oldest's start (ms), null when none runs, or 'unknown' when Postgres
 * hides some sessions' transactions from this role (then FALLBACK_LAG_MS decides).
 */
export type OldestTx = number | null | 'unknown'

/**
 * Where the safe point moves at the start of a pass: past every mark taken before the oldest transaction still
 * running began (or before SLOW_TX_MS ago). Returns the new safe point and the marks still waiting, oldest first.
 */
export function settleMarks(firm: number, marks: Mark[], oldest: OldestTx, now: number) {
  let f = firm
  const waiting: Mark[] = []
  for (const m of marks) {
    const settled =
      oldest === 'unknown' ? now - m.at > FALLBACK_LAG_MS : oldest === null || m.at < oldest || now - m.at > SLOW_TX_MS
    if (settled) f = Math.max(f, m.v)
    else waiting.push(m)
  }
  return { firm: f, waiting }
}

/**
 * The marks a cursor keeps: those still waiting plus the new one. When full, the oldest stay (they are the next to
 * settle, also by SLOW_TX_MS while a long transaction runs) and the newest slot takes the new mark.
 */
export const keepMarks = (waiting: Mark[], mark: Mark): Mark[] => [...waiting.slice(0, MAX_MARKS - 1), mark]

/** Values as Electric's client hands them to the store: timestamps as Postgres prints them (UTC), int8 as numbers. */
const RAW = (v: string) => v
const typeParser = (oid: number, format?: string) => {
  if (oid === 1184 || oid === 1114 || oid === 1082 || oid === 1083) return RAW // timestamptz, timestamp, date, time
  if (oid === 20) return Number // int8
  return pg.types.getTypeParser(oid, format as never)
}
const types = { getTypeParser: typeParser } as unknown as pg.CustomTypesConfig

/** The column a poll adds to each row: whether shapeFilter lets it through. Never sent on. */
const VISIBLE = '__linedesk_visible'

type Probe = { oldest: OldestTx; v: number; at: number }
type ProbeRow = { oldest: Date | null; hidden: string; v: string; at: Date }

/**
 * One look at the running transactions and the sequence, in one statement: the oldest running transaction's start,
 * whether some sessions' transactions are hidden from this role, and the sequence with the time just after it was
 * read (the outer select runs after its subquery: `at` is never before `v` was read).
 */
const PROBE_SQL = `
  select a.oldest, a.hidden, s.v, clock_timestamp() as at
  from (select last_value as v from row_version offset 0) s
  cross join lateral (
    select min(xact_start) filter (where xact_start is not null) as oldest,
      count(*) filter (where state is null or state = 'disabled') as hidden
    from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'
  ) a`

let warnedHidden = false
function toProbe(row: ProbeRow): Probe {
  const hidden = Number(row.hidden) > 0
  if (hidden && !warnedHidden) {
    warnedHidden = true
    console.warn(
      "read sync (poll): Postgres does not show every session's transaction to this role (track_activities off, or a writer under another role without pg_read_all_stats); a version counts as final 10 s after it was read instead",
    )
  }
  return {
    oldest: hidden ? 'unknown' : row.oldest ? row.oldest.getTime() : null,
    v: Number(row.v),
    at: row.at.getTime(),
  }
}

/** The probe of the last second, shared by every poll of this process. Each poll reads its rows after it was taken. */
let cachedProbe: { at: number; value: Promise<Probe> } | null = null
async function probe(client: pg.PoolClient, now = Date.now()): Promise<Probe> {
  if (cachedProbe && now - cachedProbe.at < PROBE_TTL_MS) return cachedProbe.value
  const value = client.query<ProbeRow>(PROBE_SQL).then(r => toProbe(r.rows[0]!))
  cachedProbe = { at: now, value }
  value.catch(() => {
    if (cachedProbe?.value === value) cachedProbe = null
  })
  return value
}
/** Forget the shared probe (tests). */
export const forgetProbe = () => {
  cachedProbe = null
}

/** Session settings for the reads, in the poll's one round trip that starts its transaction. */
const BEGIN = `begin; select set_config('timezone', 'UTC', true), set_config('datestyle', 'ISO, MDY', true),
  set_config('statement_timeout', '20s', true)`

/** Thrown when no poll connection is free in time: the browser tries again later (503). */
export class PollBusy extends Error {}

let pollPool: pg.Pool | null = null
/** The polls' own connections: POLL_DB_CONNECTIONS (default 3), waiting at most 3 s for one. */
export function pollDbPool(env: NodeJS.ProcessEnv = process.env): pg.Pool {
  if (pollPool) return pollPool
  const max = Math.max(1, Math.min(20, Number(env.POLL_DB_CONNECTIONS) || 3))
  pollPool = createDb(env.DATABASE_URL!, { max, connectionTimeoutMillis: 3000, idleTimeoutMillis: 30_000 }).pool
  return pollPool
}

/**
 * One poll of one table for the caller's workspace. The workspace filter is applied in SQL for both reads
 * (`workspace_id = $1`, the actor's workspace, never the client's); shapeFilter's own SQL decides per row whether
 * it is sent or sent as removed.
 */
export async function pollTable(
  pool: pg.Pool,
  table: TableName,
  workspaceId: string,
  permissions: readonly string[],
  rawCursor: string | undefined,
  now = Date.now(),
): Promise<PollAnswer> {
  const filter = shapeFilter(table, permissions)
  const key = scopeKey(table, workspaceId, filter)
  const given = decodeCursor(rawCursor, key, now)
  const reset = !given
  let cursor: Cursor = given ?? { k: key, f: 0, m: [], t: now }
  // Nothing of this table reaches this member (webhook URLs without settings:write): an empty answer, not even ids.
  if (shapeShowsNothing(table, permissions))
    return { reset, changes: [], cursor: encodeCursor({ ...cursor, p: undefined, t: now }), more: false }
  const client = await pool.connect().catch((e: unknown) => {
    throw new PollBusy(e instanceof Error ? e.message : String(e))
  })
  try {
    // This pass reads above where the last one left it final; the safe point found now holds for the next pass.
    const from = cursor.p ?? cursor.f
    if (cursor.p === undefined) {
      // A new pass: move the safe point past what has settled, and note where the sequence is now. The probe comes
      // before the reads below, so they see every transaction it found ended.
      const p = await probe(client, now)
      const { firm, waiting } = settleMarks(cursor.f, cursor.m, p.oldest, p.at)
      cursor = { k: key, f: firm, m: keepMarks(waiting, { v: p.v, at: p.at }), t: now }
    }
    await client.query(BEGIN)
    const rows = await client.query<Record<string, unknown>>({
      text: `select *, (${filter}) as ${VISIBLE} from "${table}" where workspace_id = $1 and version > $2
             order by version limit $3`,
      values: [workspaceId, from, PAGE_ROWS + 1],
      types,
    })
    const deletes = await client.query<{ row_id: string; version: string }>(
      `select row_id, version from sync_deletes where workspace_id = $1 and table_name = $2 and version > $3
       order by version limit $4`,
      [workspaceId, table, from, PAGE_ROWS + 1],
    )
    await client.query('commit')
    const merged = [
      ...rows.rows.map(({ [VISIBLE]: visible, ...row }) => ({
        v: Number(row.version),
        change: (visible ? { row } : { removed: String(row.id) }) as PollChange,
      })),
      ...deletes.rows.map(d => ({ v: Number(d.version), change: { removed: d.row_id } as PollChange })),
    ].sort((a, b) => a.v - b.v)
    const more = merged.length > PAGE_ROWS
    const page = merged.slice(0, PAGE_ROWS)
    const next: Cursor = more ? { ...cursor, p: page.at(-1)!.v } : { ...cursor, p: undefined }
    return { reset, changes: page.map(c => c.change), cursor: encodeCursor(next), more }
  } catch (e) {
    await client.query('rollback').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Drops kept deletes older than SYNC_DELETES_KEEP_DAYS (a cursor that old loads afresh). Returns how many. */
export async function pruneSyncDeletes(tx: Tx, now = Date.now()): Promise<number> {
  const before = new Date(now - SYNC_DELETES_KEEP_DAYS * 24 * 3600_000).toISOString()
  const gone = await tx.delete(sync_deletes).where(lt(sync_deletes.deleted_at, before))
  return gone.rowCount ?? 0
}

/** The index a poll reads each synced table by. Not in the schema: see ensurePollIndexes. */
export const pollIndexName = (table: string) => `${table}_ws_version`

/**
 * Builds the (workspace_id, version) index on every synced table, concurrently (writes go on), once per install:
 * at the API's start in poll mode (Electric installs do not pay for them). An index a failed concurrent build left
 * invalid is dropped and built again. One API process does it at a time (advisory lock); others skip.
 *
 * These indexes are deliberately not in the Drizzle schema or a migration (a migration runs in one transaction and
 * would lock the tables calls write; CONCURRENTLY cannot run in one). The project applies its schema only through
 * migrations (`pnpm db:migrate`), never `drizzle-kit push`, which would drop them (and the triggers it does not know).
 */
export async function ensurePollIndexes(pool: pg.Pool, log: (line: string) => void = console.log): Promise<number> {
  const client = await pool.connect()
  let built = 0
  try {
    const { rows } = await client.query<{ ok: boolean }>(
      `select pg_try_advisory_lock(hashtext('linedesk.pollIndexes')) as ok`,
    )
    if (!rows[0]?.ok) return 0
    try {
      for (const t of Object.values(syncedTables)) {
        const table = getTableName(t)
        const name = pollIndexName(table)
        const { rows: found } = await client.query<{ valid: boolean }>(
          `select i.indisvalid as valid from pg_index i join pg_class c on c.oid = i.indexrelid
           where c.relname = $1 and c.relnamespace = 'public'::regnamespace`,
          [name],
        )
        if (found[0]?.valid) continue
        if (found[0]) {
          log(`read sync (poll): index ${name} is invalid (an earlier build failed); building it again`)
          await client.query(`drop index concurrently if exists "${name}"`)
        }
        await client.query(`create index concurrently if not exists "${name}" on "${table}" (workspace_id, version)`)
        built++
      }
    } finally {
      await client.query(`select pg_advisory_unlock(hashtext('linedesk.pollIndexes'))`).catch(() => {})
    }
    if (built) log(`read sync (poll): built ${built} index(es) on (workspace_id, version)`)
    return built
  } finally {
    client.release()
  }
}
