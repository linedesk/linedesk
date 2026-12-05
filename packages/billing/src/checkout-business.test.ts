import { describe, expect, test } from 'vitest'
import { checkoutBusinessName } from './stripe/index.ts'

describe('the business name from a Checkout customer', () => {
  test('the name on the card alone is a person, not the business', () => {
    expect(checkoutBusinessName({ name: 'Carlos Mejia', business_name: undefined, tax_ids: { data: [] } })).toBeNull()
    expect(checkoutBusinessName({ name: 'Carlos Mejia', business_name: undefined })).toBeNull()
  })

  test("Stripe's business name wins; with a tax ID the name is the business's", () => {
    expect(checkoutBusinessName({ name: 'Carlos Mejia', business_name: ' Fontanería Mejía S. de R.L. ' })).toBe(
      'Fontanería Mejía S. de R.L.',
    )
    expect(checkoutBusinessName({ name: 'Brightwater ApS', business_name: undefined, tax_ids: { data: [{}] } })).toBe(
      'Brightwater ApS',
    )
  })
})
