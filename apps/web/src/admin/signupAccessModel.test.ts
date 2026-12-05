import { expect, test } from 'vitest'
import { type SignupCountryRow, signupCountryRows } from './signupAccessModel.ts'

const row = (country: string, mode: SignupCountryRow['mode'], defaultMode: SignupCountryRow['defaultMode']) =>
  ({ country, mode, defaultMode, tier: 'foreign', monthlyCents: null }) satisfies SignupCountryRow
const NAMES: Record<string, string> = { DE: 'Germany', FR: 'France', TH: 'Thailand', NG: 'Nigeria', US: 'United States' }
const nameOf = (c: string) => NAMES[c] ?? c
const countries = [row('DE', 'open', 'open'), row('FR', 'off', 'open'), row('NG', 'invited', 'invited'), row('TH', 'open', 'open'), row('US', 'open', 'open')]

test('the changed countries first, then by name', () => {
  expect(signupCountryRows(countries, '', 'all', nameOf).map(c => c.country)).toEqual(['FR', 'DE', 'NG', 'TH', 'US'])
})

test('a filter keeps the changed ones or one mode', () => {
  expect(signupCountryRows(countries, '', 'changed', nameOf).map(c => c.country)).toEqual(['FR'])
  expect(signupCountryRows(countries, '', 'invited', nameOf).map(c => c.country)).toEqual(['NG'])
  expect(signupCountryRows(countries, '', 'off', nameOf).map(c => c.country)).toEqual(['FR'])
})

test('the search finds a name or the code', () => {
  expect(signupCountryRows(countries, 'thai', 'all', nameOf).map(c => c.country)).toEqual(['TH'])
  expect(signupCountryRows(countries, 'us', 'all', nameOf).map(c => c.country)).toEqual(['US'])
  expect(signupCountryRows(countries, 'zz', 'all', nameOf)).toEqual([])
})
