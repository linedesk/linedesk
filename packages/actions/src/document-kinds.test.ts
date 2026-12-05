import { describe, expect, test } from 'vitest'
import { documentPurpose, documentRule } from './document-kinds.ts'

describe('document kinds for a carrier requirement (LIN-1017)', () => {
  // The carrier's requirement names → what the document is for.
  test.each([
    ['Proof of Address (Recent Bill or Invoice)', 'address'],
    ['Proof of Address (National), Recent Utility Bill or Invoice', 'address'],
    ['Proof of Address (Local), with Local Activity Evidence', 'address'],
    ['Recent Proof of Address (Worldwide), Within 3 Months', 'address'],
    ['Japan Proof of Address', 'address'],
    ['South African Passport or ID Copy', 'identity'],
    ['Company Registration Certificate (Business Use Only)', 'registration'],
    ['Certificate of Contractor or Certificate of Person in Charge', 'registration'],
    ['Passport/ID Copy OR Business Registration Certificate (Depending on Use Case)', 'identity_or_registration'],
    ['Local Government-Issued ID/Passport Copy or Local Company Registration Certificate', 'identity_or_registration'],
    ['Signed Port Authorization Form', null],
  ])('%s → %s', (name, purpose) => {
    expect(documentPurpose(name)).toBe(purpose)
  })

  test('a proof of address in Honduras: bills, bank statement, lease or tax bill, last 3 months, business name and address', () => {
    expect(documentRule('Proof of Address (National), Recent Utility Bill or Invoice', 'HN')).toEqual({
      purpose: 'address',
      kinds: ['utility_bill', 'bank_statement', 'lease_or_tax_bill'],
      months: 3,
      shows: 'business_address',
    })
  })

  test('"Within 1 Month" in the name wins over the default', () => {
    expect(documentRule('Recent Proof of Address (Worldwide), Within 1 Month', 'GB')?.months).toBe(1)
  })

  test('the register document by its name in the country, else the generic kinds', () => {
    expect(documentRule('Company Registration Certificate', 'DE')?.kinds).toEqual(['de_handelsregister', 'de_gewerbe'])
    expect(documentRule('Company Registration Certificate', 'gb')?.kinds).toEqual(['gb_companies_house'])
    expect(documentRule('Company Registration Certificate', 'HN')?.kinds).toEqual([
      'business_registration',
      'business_license',
    ])
    expect(documentRule('Passport/ID Copy OR Business Registration Certificate', 'FR')).toMatchObject({
      kinds: ['fr_kbis', 'passport', 'id_card'],
      shows: 'person_or_business',
    })
  })
})
