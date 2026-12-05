import { describe, expect, test } from 'vitest'
import {
  coverageOptionOf,
  inboundMilliCentsPerMin,
  inboundSurchargeCents,
  inboundSurchargeMicrosPerMinute,
  numberMonthlyCents,
  surchargeMicrosOf,
} from './country-coverage.ts'

describe("a number type's prices (LIN-958)", () => {
  test("the country's own type, with or without naming it", () => {
    // Honduras: local numbers at $60 a month, 1¢ a minute inbound.
    expect(coverageOptionOf('HN')).toEqual({ monthlyCents: 6000, inboundMilliCentsPerMin: 1000 })
    expect(coverageOptionOf('hn', 'local')).toEqual({ monthlyCents: 6000, inboundMilliCentsPerMin: 1000 })
    expect(numberMonthlyCents('HN')).toBe(6000)
    expect(inboundSurchargeMicrosPerMinute('HN')).toBe(0)
  })

  test("another type of the country: its own prices from the row's others", () => {
    // Honduras toll-free: $25 a month, 50¢ a minute inbound, 49¢ of it above the 1¢ the plan covers.
    expect(coverageOptionOf('HN', 'toll_free')).toEqual({ monthlyCents: 2500, inboundMilliCentsPerMin: 50_000 })
    expect(numberMonthlyCents('HN', 'toll_free')).toBe(2500)
    expect(inboundMilliCentsPerMin('HN', 'toll_free')).toBe(50_000)
    expect(inboundSurchargeMicrosPerMinute('HN', 'toll_free')).toBe(490_000)
    expect(inboundSurchargeCents('HN', 'toll_free')).toBe(49)
  })

  test('a type the country does not sell, or a country without numbers: no prices', () => {
    expect(coverageOptionOf('HN', 'mobile')).toBeNull()
    expect(numberMonthlyCents('HN', 'mobile')).toBeNull()
    expect(inboundSurchargeMicrosPerMinute('HN', 'mobile')).toBe(0)
    expect(coverageOptionOf('DJ')).toBeNull()
    expect(coverageOptionOf('DJ', 'local')).toBeNull()
  })

  test('the surcharge of a stored inbound price: its share above 1¢, never below 0', () => {
    expect(surchargeMicrosOf(50_000)).toBe(490_000)
    expect(surchargeMicrosOf(1000)).toBe(0)
    expect(surchargeMicrosOf(320)).toBe(0)
    expect(surchargeMicrosOf(null)).toBe(0)
  })
})
