import { once } from 'node:events'
import { type AddressInfo, createServer, type Socket } from 'node:net'
import { createDb } from '@linedesk/db'
import { expect, test, vi } from 'vitest'

// db.ts needs a DATABASE_URL to load; these tests never query through it (a pool connects only on its first query).
process.env.DATABASE_URL ||= 'postgres://unused@127.0.0.1:1/unused'
const { mainPoolOptions, pool: mainPool } = await import('./db.ts')

test('an idle connection that drops is logged, not a crash of the whole process', async () => {
  const { pool } = createDb('postgres://nobody@127.0.0.1:1/none')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  // What pg emits when an idle client's connection ends: with no listener, emit() itself would throw.
  expect(() => pool.emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow()
  expect(log).toHaveBeenCalledWith(expect.stringContaining('Connection terminated unexpectedly'))
  log.mockRestore()
  await pool.end()
})

test('the main pool waits at most 10 s for a connection, or DATABASE_CONNECT_TIMEOUT_MS', () => {
  expect(mainPool.options.connectionTimeoutMillis).toBe(mainPoolOptions().connectionTimeoutMillis)
  expect(mainPoolOptions({}).connectionTimeoutMillis).toBe(10_000)
  expect(mainPoolOptions({ DATABASE_CONNECT_TIMEOUT_MS: '2500' }).connectionTimeoutMillis).toBe(2500)
  for (const value of ['', '0', '-1', '1.5', 'soon'])
    expect(mainPoolOptions({ DATABASE_CONNECT_TIMEOUT_MS: value }).connectionTimeoutMillis).toBe(10_000)
})

/** A Postgres that accepts every client and never answers a query. */
async function postgresThatNeverAnswers() {
  const sockets = new Set<Socket>()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.once('data', () => {
      // AuthenticationOk, then ReadyForQuery (idle)
      const ok = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0])
      const ready = Buffer.from([0x5a, 0, 0, 0, 5, 0x49])
      socket.write(Buffer.concat([ok, ready]))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    url: `postgres://nobody@127.0.0.1:${port}/none`,
    close() {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}

test('a full pool rejects a query after the connect timeout instead of waiting forever', async () => {
  const postgres = await postgresThatNeverAnswers()
  const { pool } = createDb(postgres.url, { ...mainPoolOptions({ DATABASE_CONNECT_TIMEOUT_MS: '200' }), max: 1 })
  const long = pool.query('select pg_sleep(3600)')
  long.catch(() => {})
  await vi.waitUntil(() => pool.totalCount === 1 && pool.idleCount === 0)
  const started = Date.now()
  await expect(pool.query('select 1')).rejects.toThrow('timeout exceeded when trying to connect')
  const waited = Date.now() - started
  expect(waited).toBeGreaterThanOrEqual(150)
  expect(waited).toBeLessThan(2_000)
  postgres.close()
  await expect(long).rejects.toThrow()
  await pool.end()
})
