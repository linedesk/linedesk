// The price on the phone step's card "Give out a new number": the cheapest a month, with its price a minute where it
// has one (Honduras: toll-free $25 a month plus $0.49 a minute, the local number $60).
import type { NumberChoice } from '@linedesk/actions'
import { describe, expect, test } from 'vitest'
import { newFrom } from './PhoneStep.tsx'

const row = (numberType: NumberChoice['numberType'], monthlyCents: number, surcharge = 0): NumberChoice =>
  ({ numberType, monthlyCents, surchargeMilliCentsPerMin: surcharge, country: 'HN' }) as NumberChoice

describe('newFrom', () => {
  test('the cheapest number has a price a minute: said with it', () => {
    expect(newFrom([row('local', 6000), row('toll_free', 2500, 48_100)])).toBe('From $25 a month plus $0.49 a minute.')
  })
  test('no price a minute: the month alone', () => {
    expect(newFrom([row('local', 100), row('toll_free', 100, 2_000)])).toBe('From $1 a month.')
  })
  test('no rows: nothing', () => {
    expect(newFrom([])).toBeNull()
  })
})
