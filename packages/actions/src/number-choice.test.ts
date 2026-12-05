import { afterEach, describe, expect, it } from 'vitest'
import { type CountryCoverageRow, setLiveCoverage } from './country-coverage.ts'
import { breakEven, choiceCostCents, numberChoices, preselectedChoice, surchargeShownCents } from './number-choice.ts'

const row = (r: Partial<Extract<CountryCoverageRow, { numberType: string }>>): CountryCoverageRow => ({
  tier: 'documents',
  numberType: 'local',
  monthlyCents: 100,
  upfrontCents: 100,
  requirements: 3,
  inStockAtRead: true,
  inboundMilliCentsPerMin: 500,
  ...r,
})
const billed = { includedMaxCents: 200, firstNumber: true }

afterEach(() => setLiveCoverage(null))

describe('numberChoices', () => {
  it('lists the country types, then the US number, with what the business pays', () => {
    setLiveCoverage({
      HN: row({
        monthlyCents: 6000,
        inboundMilliCentsPerMin: 1000,
        others: [
          {
            numberType: 'toll_free',
            tier: 'documents',
            monthlyCents: 2500,
            inboundMilliCentsPerMin: 50_000,
            inStockAtRead: false,
          },
          {
            numberType: 'mobile',
            tier: 'instant',
            monthlyCents: 100,
            inboundMilliCentsPerMin: 100,
            inStockAtRead: true,
          },
        ],
      }),
      US: row({ tier: 'instant', monthlyCents: 100, inboundMilliCentsPerMin: 850 }),
    })
    const rows = numberChoices('HN', billed)
    expect(
      rows.map(r => [r.country, r.numberType, r.ready, r.monthlyCents, r.included, r.surchargeMilliCentsPerMin]),
    ).toEqual([
      ['HN', 'local', 'days', 6000, false, 0],
      ['HN', 'toll_free', 'days', 2500, false, 49_000],
      ['US', 'local', 'now', 0, true, 0],
    ])
    // The Honduran local number (cheaper at 200 minutes than toll-free) is preselected, though it needs a business
    // check and costs $60 (LIN-1020); the US number stays in the table.
    expect(preselectedChoice(rows)).toBe(0)
    expect(rows[2]).toMatchObject({ country: 'US', foreign: true })
    expect(breakEven(rows)).toMatchObject({
      cheaperBelow: { numberType: 'toll_free' },
      cheaperAbove: { numberType: 'local' },
      minutes: 71,
    })
    expect(surchargeShownCents(rows[1]!)).toBe(49)
  })

  it('preselects a cheap local number, included in the plan, and bills extra ones at least the minimum', () => {
    setLiveCoverage({ GB: row({}), US: row({ tier: 'instant', inboundMilliCentsPerMin: 850 }) })
    const rows = numberChoices('GB', billed)
    expect(preselectedChoice(rows)).toBe(0)
    expect(rows[0]).toMatchObject({ monthlyCents: 0, included: true })
    expect(numberChoices('GB', { includedMaxCents: 200, firstNumber: false })[0]!.monthlyCents).toBe(300)
    expect(numberChoices('GB', { includedMaxCents: null, firstNumber: true })[0]!.monthlyCents).toBe(100)
    expect(breakEven(rows)).toBeNull()
  })

  it('has no US row next to a fair number ready now, and only the US row where nothing local is sold', () => {
    setLiveCoverage({ US: row({ tier: 'instant' }), CA: row({ tier: 'instant' }), AQ: { tier: 'foreign' } })
    expect(numberChoices('US', billed).map(r => r.country)).toEqual(['US'])
    expect(numberChoices('CA', billed).map(r => r.country)).toEqual(['CA'])
    expect(numberChoices('AQ', billed).map(r => [r.country, r.foreign])).toEqual([['US', true]])
    expect(preselectedChoice(numberChoices('AQ', billed))).toBe(0)
  })

  it('preselects the cheapest own type, also a dear one, and the US one only where nothing local is sold', () => {
    const mobile = {
      numberType: 'mobile',
      tier: 'documents',
      monthlyCents: 4000,
      inboundMilliCentsPerMin: 1000,
      inStockAtRead: true,
    } as const
    setLiveCoverage({
      XK: row({ numberType: 'national', monthlyCents: 5000, inboundMilliCentsPerMin: 3000, others: [mobile] }),
      US: row({ tier: 'instant', inboundMilliCentsPerMin: 850 }),
      AQ: { tier: 'foreign' },
    })
    const rows = numberChoices('XK', billed)
    expect(rows.map(r => [r.country, r.numberType])).toEqual([
      ['XK', 'national'],
      ['XK', 'mobile'],
      ['US', 'local'],
    ])
    expect(preselectedChoice(rows)).toBe(1)
    expect(preselectedChoice(numberChoices('AQ', billed))).toBe(0)
    expect(preselectedChoice([])).toBe(-1)
  })

  it('lists a type without requirements as ready now where the country is bought at once (LIN-963)', () => {
    const tollFree = {
      numberType: 'toll_free',
      tier: 'instant',
      monthlyCents: 100,
      inboundMilliCentsPerMin: 2100,
      inStockAtRead: true,
    } as const
    setLiveCoverage({ US: row({ tier: 'instant', inboundMilliCentsPerMin: 320, others: [tollFree] }) })
    expect(numberChoices('US', billed).map(r => [r.numberType, r.ready, r.surchargeMilliCentsPerMin])).toEqual([
      ['local', 'now', 0],
      ['toll_free', 'now', 1100],
    ])
    // Not bought at once here (no buy offer): the instant type is left out, as it has no request flow.
    expect(numberChoices('US', billed, () => false).map(r => r.numberType)).toEqual(['local'])
  })

  it('costs a row by month plus surcharge', () => {
    setLiveCoverage({ HN: row({ monthlyCents: 2500, inboundMilliCentsPerMin: 50_000 }) })
    expect(choiceCostCents(numberChoices('HN', { includedMaxCents: null, firstNumber: true })[0]!, 100)).toBe(
      2500 + 4900,
    )
  })
})
