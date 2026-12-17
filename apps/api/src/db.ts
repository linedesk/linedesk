import { createDb } from '@linedesk/db'

/**
 * Waits at most DATABASE_CONNECT_TIMEOUT_MS (default 10 s) for a main pool connection, then throws so app.onError
 * logs it; pg's default 0 waits forever. Bounds getting a connection, not how long a query runs.
 */
export function mainPoolOptions(env: NodeJS.ProcessEnv = process.env) {
  const ms = Number(env.DATABASE_CONNECT_TIMEOUT_MS)
  return { connectionTimeoutMillis: Number.isInteger(ms) && ms > 0 ? ms : 10_000 }
}

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')
export const { db, pool } = createDb(url, mainPoolOptions())
/**
 * Writes that must commit on their own while the action's transaction still holds its connection (the number
 * purchase log). Its own two connections, so they never wait for the main pool, which a burst of requests can
 * fill with transactions that are waiting for exactly this write: that would hang the whole API.
 */
export const { db: ownCommitDb } = createDb(url, { max: 2, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 1_000, allowExitOnIdle: true })
