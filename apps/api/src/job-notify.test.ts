import { describe, expect, test, vi } from 'vitest'
import { enableQueueNotify, listensNotify, queueNotifyOptions } from './job-notify.ts'

describe('job notifications', () => {
  test('LISTEN/NOTIFY is on by default and can be turned off', () => {
    expect(listensNotify({})).toBe(true)
    expect(listensNotify({ JOBS_LISTEN_NOTIFY: 'false' })).toBe(false)
  })

  test('only worker processes open the listener', () => {
    expect(queueNotifyOptions({}, true)).toEqual({ useListenNotify: true })
    expect(queueNotifyOptions({}, false)).toEqual({})
    expect(queueNotifyOptions({ JOBS_LISTEN_NOTIFY: 'false' }, true)).toEqual({})
  })

  test('notify is turned on for every existing queue', async () => {
    const updateQueue = vi.fn(async () => {})
    const instance = {
      getQueues: vi.fn(async () => [{ name: 'call.notify' }, { name: 'webhook.deliver' }]),
      updateQueue,
    }
    await enableQueueNotify(instance as never)
    expect(updateQueue.mock.calls).toEqual([
      ['call.notify', { notify: true }],
      ['webhook.deliver', { notify: true }],
    ])
  })
})
