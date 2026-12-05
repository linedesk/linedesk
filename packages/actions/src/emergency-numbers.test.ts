import { describe, expect, test } from 'vitest'
import { emergencyNumbersOf } from './emergency-numbers.ts'

const one = (n: string) => ({ police: n, ambulance: n, fire: n })

describe('the emergency numbers of a country', () => {
  test('911 in North America, 112 in the EU, 999 in the UK, 000 in Australia', () => {
    expect(['US', 'CA', 'MX', 'PR', 'FR', 'DE', 'IE', 'CH', 'GB', 'AU', 'NZ'].map(emergencyNumbersOf)).toEqual(
      ['911', '911', '911', '911', '112', '112', '112', '112', '999', '000', '111'].map(one),
    )
  })

  test('countries where the onboarding said "the local emergency number" (staging run 2026-12-05)', () => {
    expect(emergencyNumbersOf('HN')).toEqual(one('911'))
    expect(emergencyNumbersOf('AE')).toEqual({ police: '999', ambulance: '998', fire: '997' })
    expect(emergencyNumbersOf('BR')).toEqual({ police: '190', ambulance: '192', fire: '193' })
    expect(emergencyNumbersOf('JP')).toEqual({ police: '110', ambulance: '119', fire: '119' })
    expect(emergencyNumbersOf('ae')).toEqual(emergencyNumbersOf('AE'))
  })

  test('unknown where the numbers are not clear, and without a country', () => {
    expect(emergencyNumbersOf('TM')).toBeNull()
    expect(emergencyNumbersOf('NA')).toBeNull()
    expect(emergencyNumbersOf(null)).toBeNull()
    expect(emergencyNumbersOf('')).toBeNull()
  })

  test('every number is only digits, 2 to 5 of them', () => {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
      for (const d of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        const n = emergencyNumbersOf(c + d)
        if (n) for (const v of Object.values(n)) expect(v, c + d).toMatch(/^\d{2,5}$/)
      }
  })
})
