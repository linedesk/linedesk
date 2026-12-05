import type { TableName } from '@linedesk/db/types'
import type { ReadSyncAdapter, RefreshOptions, TableSink } from './adapter.ts'
import { restartDelayMs, withWorkspace } from './electric.ts'
import { inOrder, type RowChange } from './ordered.ts'
import { refusalOf, workspaceStateOf } from './refusal.ts'

type Row = { id: string; version: number }
/** What GET /v1/poll/:table answers (apps/api/src/poll-sync.ts). */
type PollChange = { row: Row } | { removed: string }
type PollAnswer = { reset: boolean; changes: PollChange[]; cursor: string; more: boolean }
/** Saved through the sink; another adapter's cursor (Electric's) is not this shape, so the table loads afresh. */
type Cursor = { poll: string }

type Options = {
  /** Replaced in tests. */
  fetch?: typeof fetch
  /** How long to wait before trying again after a failed read; replaced in tests. */
  delayMs?: (attempt: number) => number
  /** Tables read every `liveMs` (what changes while calls come in); the others every `pollMs`. Default: all live. */
  liveTables?: readonly TableName[]
  liveMs?: number
  pollMs?: number
  /** The workspace this tab reads and the account the page was opened for (see electricAdapter). */
  workspaceId?: string
  account?: string
}

const asCursor = (c: unknown): string | undefined =>
  c && typeof c === 'object' && typeof (c as Cursor).poll === 'string' ? (c as Cursor).poll : undefined

/** Thrown for an answer that is neither data nor a refusal: retried later. */
class ReadFailed extends Error {}

/**
 * Read sync without Electric (the server runs READ_SYNC=poll): asks the API what changed in a table since its cursor,
 * every few seconds for the live tables and every minute for the rest, and at once on `refresh()` (after a write,
 * on focus). A cursor the server does not take (too old, another workspace) makes it load the table afresh, which
 * replaces the local copy once complete. Failed reads are tried again with growing pauses.
 */
export const pollAdapter = (
  api: string,
  {
    fetch: fetchFn = (...a) => fetch(...a),
    delayMs = restartDelayMs,
    liveTables,
    liveMs = 3000,
    pollMs = 60_000,
    workspaceId,
    account,
  }: Options = {},
): ReadSyncAdapter => {
  /** Read a table now, by table; resolves once a read that started after the call is complete. */
  const pokes = new Map<TableName, (fresh: boolean) => Promise<void>>()
  return {
    name: 'poll',
    // Every table, live ones too: a poll every few seconds is still too late for a result the user waits for.
    refresh: async (tables, { fresh = false }: RefreshOptions = {}) => {
      await Promise.all([...pokes].filter(([t]) => !tables || tables.includes(t)).map(([, poke]) => poke(fresh)))
    },
    start(table, sink) {
      const every = !liveTables || liveTables.includes(table) ? liveMs : pollMs
      let stopped = false
      let reading = false
      /** Asked for a read while one ran: that one may have started before the change, so read once more. */
      let again = false
      let freshNext = false
      let waiting: (() => void)[] = []
      /** Who waits for the read running now. */
      let serving: (() => void)[] = []
      let attempt = 0
      let timer: ReturnType<typeof setTimeout> | undefined
      let abort: AbortController | null = null
      /** The version of each row last handed to the sink: the server sends recent rows again until they settle. */
      const delivered = new Map<string, number>()

      async function readPage(cursor: string | undefined, signal: AbortSignal): Promise<PollAnswer> {
        const params = new URLSearchParams()
        if (workspaceId) params.set('workspace', workspaceId)
        if (cursor) params.set('cursor', cursor)
        const query = params.size ? `?${params}` : ''
        let res: Response
        try {
          res = await fetchFn(`${api}/v1/poll/${table}${query}`, {
            credentials: 'include',
            priority: 'low',
            headers: withWorkspace(undefined, { workspaceId, account }),
            signal,
          } as RequestInit)
        } catch (e) {
          if (!signal.aborted) sink.reachable?.(false)
          throw e
        }
        if (stopped) throw new ReadFailed('stopped')
        sink.reachable?.(res.status < 500)
        const state = workspaceStateOf(res.headers)
        if (state) sink.workspaceState(state)
        const body = (await res.json().catch(() => null)) as unknown
        if (res.ok && body && typeof body === 'object' && Array.isArray((body as PollAnswer).changes))
          return body as PollAnswer
        const refusal = refusalOf(res.status, body)
        if (refusal) {
          stopped = true
          sink.refuse(refusal)
        }
        throw new ReadFailed(`poll ${table}: ${res.status}`)
      }

      /** One read: every page up to date. `fresh`: from the start, replacing the local copy. */
      async function read(fresh: boolean, signal: AbortSignal) {
        let cursor = fresh ? undefined : asCursor(await sink.loadCursor())
        let replacing = !cursor
        let buffer = new Map<string, Row>()
        for (;;) {
          const answer = await readPage(cursor, signal)
          if (signal.aborted || stopped) return
          // The server starts the table afresh (also again, after a first page): only what comes from here counts.
          if (answer.reset) {
            replacing = true
            buffer = new Map()
          }
          if (replacing) {
            for (const c of answer.changes) {
              if ('row' in c) buffer.set(c.row.id, c.row)
              else buffer.delete(c.removed)
            }
          } else {
            const changes: RowChange<Row>[] = []
            for (const c of answer.changes) {
              if ('removed' in c) {
                delivered.delete(c.removed)
                changes.push({ op: 'remove', id: c.removed })
              } else if (delivered.get(c.row.id) !== c.row.version) {
                delivered.set(c.row.id, c.row.version)
                changes.push({ op: 'upsert', row: c.row })
              }
            }
            for (const run of inOrder(changes)) {
              if (run.op === 'upsert') sink.upsert(run.rows as never)
              else sink.remove(run.ids)
            }
          }
          cursor = answer.cursor
          // A table loading afresh keeps its old cursor until it is complete: a reload in between starts afresh again.
          if (!answer.more) {
            if (replacing) {
              delivered.clear()
              for (const row of buffer.values()) delivered.set(row.id, row.version)
              sink.replaceAll([...buffer.values()] as never)
            }
            sink.saveCursor({ poll: cursor } satisfies Cursor)
            return
          }
          if (!replacing) sink.saveCursor({ poll: cursor } satisfies Cursor)
        }
      }

      async function run() {
        if (stopped) return
        clearTimeout(timer)
        reading = true
        again = false
        const fresh = freshNext
        freshNext = false
        const mine = waiting
        serving = mine
        waiting = []
        const controller = new AbortController()
        abort = controller
        let ok = true
        try {
          await read(fresh, controller.signal)
          attempt = 0
        } catch {
          ok = false
        }
        reading = false
        if (stopped || controller.signal.aborted) return
        if (!ok) {
          if (fresh) freshNext = true
          waiting = [...mine.splice(0), ...waiting] // the next read answers them
          timer = setTimeout(() => void run(), delayMs(attempt++))
          return
        }
        for (const done of mine.splice(0)) done()
        if (again || freshNext) return void run()
        if (delivered.size > 20_000) delivered.clear() // only a guard against re-sending rows; never needed for correctness
        timer = setTimeout(() => void run(), every)
      }

      function poke(fresh: boolean): Promise<void> {
        if (stopped) return Promise.resolve()
        const done = new Promise<void>(resolve => waiting.push(resolve))
        if (fresh) freshNext = true
        if (reading) again = true
        else void run()
        return done
      }

      pokes.set(table, poke)
      void run()
      return () => {
        stopped = true
        clearTimeout(timer)
        abort?.abort()
        if (pokes.get(table) === poke) pokes.delete(table)
        for (const done of [...serving.splice(0), ...waiting.splice(0)]) done() // nobody waits for a table that stopped
      }
    },
  }
}
