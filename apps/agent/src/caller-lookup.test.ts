import { expect, test, vi } from 'vitest'
import type { CallSession } from './call-session.ts'
import { lookUpCaller, within } from './caller-lookup.ts'

const call = { callId: 'call_1', workspaceId: 'ws_1', callToken: 't' } as unknown as CallSession

test('the caller details come back from the API; a failed request means none, and the call goes on', async () => {
  const run = vi.fn(async () => ({ data: { details: { name: 'Sam' } } }))
  expect(await lookUpCaller({ run } as never, call)).toEqual({ name: 'Sam' })
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ name: 'call.lookUpCaller' }), { callId: 'call_1' }, call)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await lookUpCaller({ run: async () => Promise.reject(new Error('timeout')) } as never, call)).toBeNull()
  expect(await lookUpCaller({ run: async () => ({ data: { details: null } }) } as never, call)).toBeNull()
})

test('the greeting waits for the details only so long, then goes on without them', async () => {
  vi.useFakeTimers()
  const never = new Promise<{ name: string } | null>(() => {})
  const waited = within(never, 1300, null)
  await vi.advanceTimersByTimeAsync(1300)
  expect(await waited).toBeNull()
  vi.useRealTimers()
  expect(await within(Promise.resolve({ name: 'Sam' }), 1300, null)).toEqual({ name: 'Sam' })
})
