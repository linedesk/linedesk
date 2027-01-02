// How the API's job runner (jobs.ts) wakes pg-boss workers: LISTEN/NOTIFY by default, polling when it can't.
// A worker holding a queue without notify polls every 2 s; across 51 queues and their concurrency that is ~32 SQL
// statements/s while idle. With notify, inserting a job sends NOTIFY and workers wake at once, polling every 30 s.
import type { PgBoss } from 'pg-boss'

type Env = Record<string, string | undefined>

/**
 * Whether workers use LISTEN/NOTIFY. Set JOBS_LISTEN_NOTIFY=false behind PgBouncer in transaction pooling mode: it
 * cannot hold the dedicated session-pinned connection pg-boss's listener needs, so workers keep polling.
 */
export const listensNotify = (env: Env) => env.JOBS_LISTEN_NOTIFY !== 'false'

/** The constructor option for a worker process (not a queue-only one: it runs no workers, so it needs no listener). */
export function queueNotifyOptions(env: Env, worksHere: boolean): { useListenNotify?: boolean } {
  return worksHere && listensNotify(env) ? { useListenNotify: true } : {}
}

type QueueNotifier = Pick<PgBoss, 'getQueues' | 'updateQueue'>

/**
 * Turns notify on for every queue. `createQueue` keeps an existing row's notify flag, so installs whose queues
 * already exist need `updateQueue`, too. Runs after every queue is created and before workers register.
 */
export async function enableQueueNotify(instance: QueueNotifier): Promise<void> {
  for (const queue of await instance.getQueues()) await instance.updateQueue(queue.name, { notify: true })
}
