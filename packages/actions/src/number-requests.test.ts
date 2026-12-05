import { describe, expect, test } from 'vitest'
import { coverageOf } from './country-coverage.ts'
import {
  addressFromLine,
  completeProfile,
  mergeDraft,
  missingRequirements,
  numberInCountry,
  type RequirementField,
  requirementLabel,
  requirementSource,
  withoutBrackets,
} from './number-requests.ts'

const field = (id: string, name: string, type: string): RequirementField => ({
  id,
  name,
  type: type as RequirementField['type'],
  acceptance: {},
  source: requirementSource({ name, type }),
})

describe('requirementSource', () => {
  test.each([
    ['Contact Information (Name, Business Name, Phone Number)', 'textual', { contact: 'info' }],
    ['Contact Email Address of End Client', 'textual', { contact: 'email' }],
    ['Company Website URL (Business Use Only)', 'textual', { profile: 'website' }],
    ['Service Usage Description', 'textual', { profile: 'use_case' }],
    ['VAT Number', 'textual', { profile: 'tax_id' }],
    ['Company Name (Full Legal Name)', 'textual', { profile: 'legal_name' }],
    ['End User Date of Birth (ISO 8601 Format)', 'textual', { text: true }],
    ['Worldwide Physical Address', 'address', { address: 'any' }],
    ['Physical Address Within the Country of the Phone Number (National)', 'address', { address: 'national' }],
    ['Address Matching the DID Area Code (Geographic Match)', 'address', { address: 'area' }],
    ['Proof of Address (Recent Bill or Invoice)', 'document', { document: true }],
    ['Recently Signed Letter of Intent (LOI) Within 1 Month', 'document', { loi: true }],
    ['Traffic Forecast (Minutes per Month)', 'textual', { forecast: true }],
    ['Australian Mobile ID Verification (Onfido Process)', 'action', { unsupported: true }],
    ['Power of Attorney', 'document', { unsupported: true }],
    ['Service Agreement Form (Service Provider)', 'document', { unsupported: true }],
    ['Letter of Authorization (LOA) from Telnyx template', 'document', { unsupported: true }],
    ['Board Resolution', 'document', { unsupported: true }],
  ])('%s', (name, type, source) => {
    expect(requirementSource({ name, type })).toEqual(source)
  })
})

describe('missingRequirements and drafts', () => {
  const fields = [
    field('c', 'Contact Information (Name, Business Name, Phone Number)', 'textual'),
    field('u', 'Service Usage Description', 'textual'),
    field('a', 'Worldwide Physical Address', 'address'),
    field('d', 'Proof of Address', 'document'),
    field('l', 'Recently Signed Letter of Intent (LOI) Within 1 Month', 'document'),
    field('f', 'Traffic Forecast (Minutes per Month)', 'textual'),
  ]

  test('everything but the letter and the forecast is missing without a profile', () => {
    expect(missingRequirements(fields, null, [])).toEqual(['c', 'u', 'a', 'd'])
  })

  test('the saved profile wins over the suggestion, part by part', () => {
    const draft = mergeDraft(
      {
        legal_name: 'Brightwater ApS',
        use_case: 'Calls',
        address: { street: 'Vesterbrogade 1', city: 'København', postal_code: '1620', country: 'DK' },
        contact: { first_name: 'Mike', last_name: 'Brennan', email: 'mike@brightwater.test' },
      },
      { legal_name: 'Brightwater Plumbing ApS', contact: { phone: '+4512345678' } } as never,
    )
    expect(draft).toMatchObject({
      legal_name: 'Brightwater Plumbing ApS',
      contact: { first_name: 'Mike', phone: '+4512345678' },
      address: { city: 'København' },
    })
    expect(missingRequirements(fields, draft, [{ requirementId: 'd' }])).toEqual([])
    expect(completeProfile(draft)).toMatchObject({ legal_name: 'Brightwater Plumbing ApS', values: {} })
    expect(completeProfile({ legal_name: 'x' })).toBeNull()
  })
})

test('numberInCountry checks the calling code', () => {
  expect(numberInCountry('+442079460001', 'GB')).toBe(true)
  expect(numberInCountry('+442079460001', 'PK')).toBe(false)
  expect(numberInCountry('+442079460001', 'XX')).toBe(false)
})

// Which number type a country gets is the coverage builder's choice (apps/api/src/country-coverage-build.ts).
test('countries with documents name the number type to request', () => {
  expect(coverageOf('FR')).toMatchObject({ tier: 'documents' })
  expect((coverageOf('FR') as { numberType?: string }).numberType).toBeTruthy()
  expect(coverageOf('GB')).toMatchObject({ tier: 'documents', numberType: 'local' })
  // Only with requirements the business can't hand in itself: foreign.
  expect(coverageOf('GR').tier).toBe('foreign')
  expect(coverageOf('DE').tier).toBe('held')
})

describe('addressFromLine', () => {
  test('street and city; a postal code before the city or with a state code after it', () => {
    expect(addressFromLine('Colonia Palmira, Tegucigalpa')).toEqual({ street: 'Colonia Palmira', city: 'Tegucigalpa' })
    expect(addressFromLine('1200 SE Division St, Portland, OR 97202')).toEqual({
      street: '1200 SE Division St',
      city: 'Portland',
      postal_code: '97202',
      region: 'OR',
    })
    expect(addressFromLine('Hauptstraße 1, 69115 Heidelberg, Germany')).toEqual({
      street: 'Hauptstraße 1',
      city: 'Heidelberg',
      postal_code: '69115',
    })
  })
  test('one part is the street only; nothing for an empty line', () => {
    expect(addressFromLine('Colonia Palmira')).toEqual({ street: 'Colonia Palmira' })
    expect(addressFromLine('  ')).toEqual({})
    expect(addressFromLine(undefined)).toEqual({})
  })
})

describe('withoutBrackets', () => {
  test('drops each bracketed part and the spaces before it; an unclosed bracket stays', () => {
    expect(withoutBrackets('Proof of Address (National)')).toBe('Proof of Address')
    expect(withoutBrackets('A (b) c (d (e) f)')).toBe('A c f)')
    expect(withoutBrackets('A (b')).toBe('A (b')
  })

  test('a long name full of brackets or spaces is read quickly', () => {
    const started = Date.now()
    withoutBrackets('('.repeat(50_000))
    withoutBrackets(`${' '.repeat(50_000)}x`)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('requirementLabel', () => {
  test("the carrier's name as a short label in sentence case, the rest as a hint", () => {
    expect(requirementLabel('Proof of Address (National), Recent Utility Bill or Invoice')).toEqual({
      label: 'Proof of address',
      hint: 'Recent utility bill or invoice',
    })
    expect(requirementLabel('Company Website URL')).toEqual({ label: 'Company website URL', hint: null })
    expect(requirementLabel('ID Verification')).toEqual({ label: 'ID verification', hint: null })
    expect(requirementLabel('LOA')).toEqual({ label: 'LOA', hint: null })
  })

  test('names and unknown words keep their case', () => {
    expect(requirementLabel('Proof of Address in Honduras')).toEqual({ label: 'Proof of address in Honduras', hint: null })
    expect(requirementLabel('Spanish NIF or CIF')).toEqual({ label: 'Spanish NIF or CIF', hint: null })
  })
})
