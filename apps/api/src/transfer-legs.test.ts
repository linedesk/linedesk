// The seconds a warm transfer adds to a call (transfer-legs.ts): what the day's transfer minutes and the bill count.
import { describe, expect, test } from 'vitest'
import { closedLegSeconds, legOpen } from './transfer-legs.ts'

const DIALED = '2026-01-05T10:00:00.000Z'
/** `seconds` after the dial. */
const at = (seconds: number) => new Date(Date.parse(DIALED) + seconds * 1000).toISOString()

type Leg = Parameters<typeof closedLegSeconds>[0]
/** A call whose transfer rings since DIALED, with no earlier leg. */
const call = (over: Partial<Leg> = {}): Leg => ({
  transfer_result: 'dialing',
  transfer_at: DIALED,
  transfer_seconds: 0,
  ended_at: null,
  ...over,
})

describe('legOpen', () => {
  test.each(['dialing', 'connected'] as const)('a dialled leg that is %s is open', transfer_result => {
    expect(legOpen(call({ transfer_result }))).toBe(true)
  })

  test.each(['not_answered', 'declined', 'failed', null] as const)(
    'a leg with the result %s is not',
    transfer_result => {
      expect(legOpen(call({ transfer_result }))).toBe(false)
    },
  )

  test('a leg that was never dialled is not', () => {
    expect(legOpen(call({ transfer_at: null }))).toBe(false)
  })
})

describe('closedLegSeconds', () => {
  test('counts from the dial, on top of the earlier legs', () => {
    expect(closedLegSeconds(call(), at(30))).toBe(30)
    expect(closedLegSeconds(call({ transfer_result: 'connected', transfer_seconds: 45 }), at(30))).toBe(75)
  })

  test('counts a started second in full', () => {
    expect(closedLegSeconds(call(), at(30.001))).toBe(31)
    expect(closedLegSeconds(call(), at(30.999))).toBe(31)
  })

  test("stops at the call's end when that came first", () => {
    expect(closedLegSeconds(call({ ended_at: at(20) }), at(300))).toBe(20)
    expect(closedLegSeconds(call({ ended_at: at(300) }), at(20))).toBe(20)
  })

  test('a leg that is not open adds nothing', () => {
    expect(closedLegSeconds(call({ transfer_result: 'declined', transfer_seconds: 45 }), at(30))).toBe(45)
    expect(closedLegSeconds(call({ transfer_at: null, transfer_seconds: 45 }), at(30))).toBe(45)
  })

  test('an end before the dial never lowers the count', () => {
    expect(closedLegSeconds(call({ transfer_seconds: 45 }), at(-10))).toBe(45)
    expect(closedLegSeconds(call({ transfer_seconds: 45, ended_at: at(-10) }), at(30))).toBe(45)
  })
})
