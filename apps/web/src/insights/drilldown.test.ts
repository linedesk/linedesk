import type { Booking, Call, TranscriptSegment } from '@linedesk/db/types'
import { describe, expect, test } from 'vitest'
import { insightFilter, insightHash, insightOutcome, matchingInsightCalls } from './drilldown.ts'
import { listHash, parseHash } from '../shell/useRoute.ts'
const base = {
  id: 'c',
  workspace_id: 'w',
  deleted_at: null,
  source: 'phone',
  direction: 'in',
  from_own_number: false,
  status: 'completed',
  outcome: 'message',
  transfer_result: null,
  started_at: '2026-03-29T00:00:00Z',
} as Call
const call = (over: Partial<Call>) => ({ ...base, ...over })
const filter = { metric: 'answered', from: '2026-03-29', to: '2026-03-29', zone: 'Europe/Berlin' } as const
const ids = (calls: Call[]) => matchingInsightCalls(calls, [], new Map(), filter).map(c => c.id)
describe('Insights drill-down', () => {
  test.each<Partial<Call>>([
    { deleted_at: '2026-03-29' },
    { source: 'test' },
    { source: 'sample' },
    { source: 'simulated' },
    { direction: 'out' },
    { from_own_number: true },
    { status: 'live' },
  ])('excludes %j', over => expect(insightOutcome(call(over), false, false)).toBeNull())
  test.each([
    ['hangup', false, false, 'missed'],
    ['hangup', true, false, 'other'],
    ['spam', true, true, 'spam'],
    ['booked', false, false, 'booked'],
    ['message', false, true, 'booked'],
    ['transferred', false, true, 'booked'],
    ['transferred', false, false, 'transferred'],
    ['callback', false, false, 'messages'],
    ['message', false, false, 'messages'],
    [null, false, false, 'other'],
  ] as const)('classifies %s with speech %s and booking %s', (outcome, spoke, booked, expected) =>
    expect(insightOutcome(call({ outcome }), spoke, booked)).toBe(expected),
  )
  test('connected transfer wins over message, booking wins over transfer', () => {
    const c = call({ transfer_result: 'connected' })
    expect(insightOutcome(c, false, false)).toBe('transferred')
    expect(insightOutcome(c, false, true)).toBe('booked')
  })
  test('booking and transcript evidence use individual IDs and cancelled bookings do not count', () => {
    const calls = [
      call({ id: 'a', outcome: 'hangup' }),
      call({ id: 'b', outcome: 'hangup' }),
      call({ id: 'c' }),
      call({ id: 'd' }),
    ]
    const bookings = [
      { workspace_id: 'w', call_id: 'c', status: 'cancelled' },
      { workspace_id: 'w', call_id: 'd', status: 'confirmed' },
    ] as Booking[]
    const segments = new Map<string, TranscriptSegment[]>([['a', [{ speaker: 'agent' } as TranscriptSegment]]])
    const match = (metric: 'missed' | 'other' | 'booked' | 'messages') =>
      matchingInsightCalls(calls, bookings, segments, { ...filter, metric }).map(c => c.id)
    expect(match('missed')).toEqual(['b'])
    expect(match('other')).toEqual(['a'])
    expect(match('booked')).toEqual(['d'])
    expect(match('messages')).toEqual(['c'])
  })
  test('spring DST date includes exactly 23 hours', () =>
    expect(
      ids(
        ['2026-03-28T22:59:59Z', '2026-03-28T23:00:00Z', '2026-03-29T21:59:59Z', '2026-03-29T22:00:00Z'].map(
          (started_at, i) => call({ started_at, id: String(i) }),
        ),
      ),
    ).toEqual(['1', '2']))
  test('autumn DST includes both repeated local hours and excludes next day', () => {
    const calls = ['2026-10-24T21:59:59Z', '2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z', '2026-10-25T23:00:00Z'].map(
      (started_at, i) => call({ started_at, id: String(i) }),
    )
    expect(
      matchingInsightCalls(calls, [], new Map(), { ...filter, from: '2026-10-25', to: '2026-10-25' }).map(c => c.id),
    ).toEqual(['1', '2'])
  })
  test('keeps done, reminded and repeated calls as separate records', () =>
    expect(
      ids([call({ id: 'a', inbox_state: 'done' }), call({ id: 'b', reminder_at: '2026-12-01' }), call({ id: 'c' })]),
    ).toEqual(['a', 'b', 'c']))
  test('round trips the filter and clears it on a normal inbox address', () => {
    const hash = insightHash(filter)
    const place = parseHash(hash)
    expect(place.insight).toEqual(filter)
    expect(listHash(place)).toBe(hash)
    expect(parseHash('#call/a', place).insight).toEqual(filter)
    expect(parseHash('#calls', place).insight).toBeUndefined()
  })
  test.each([
    'insight=nope&from=2026-03-29&to=2026-03-29&zone=UTC',
    'insight=missed&from=2026-02-30&to=2026-03-29&zone=UTC',
    'insight=missed&from=2026-03-30&to=2026-03-29&zone=UTC',
    'insight=missed&from=2026-03-29&to=2026-03-29&zone=Fake',
  ])('rejects invalid filter %s', q => expect(insightFilter(q)).toBeUndefined())
})
