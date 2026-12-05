// The onboarding phone step by the workspace's country (LIN-300): in a country of the server's buy offers (the US,
// Canada and Puerto Rico; Germany once German numbers are on, LIN-619) it offers a new number with that country's area
// codes and the carrier's price there; elsewhere only a number the business has.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const place = vi.hoisted(() => ({
  country: 'US' as string | null,
  /** Where the workspace's country came from: `explicit` (set), a hint (`sign_up_location`), or `default` (the US). */
  source: 'explicit' as string,
  businessPhone: undefined as string | undefined,
}))

vi.mock('../workspaceLocale.ts', () => ({
  useWorkspaceCountry: () =>
    place.country
      ? {
          country: place.country,
          known: !['default', 'sign_up_location', 'time_zone', 'browser_language'].includes(place.source),
          source: place.source,
        }
      : null,
}))
vi.mock('../phoneCountry.ts', () => ({ useDefaultPhoneCountry: () => place.country ?? 'US' }))
vi.mock('../settings/settings-api.ts', () => ({
  useWorkspaceSettings: () => ({ data: null }),
  useWriteAction: () => vi.fn(),
  readAction: vi.fn(),
}))
vi.mock('../store.tsx', () => ({
  useRows: () => [],
  useRun: () => vi.fn(),
  useAssistantName: () => 'Maya',
  useAssistant: () => ({ business_profile: { phone: place.businessPhone }, transfers: [] }),
}))

const { PhoneStep } = await import('./PhoneStep.tsx')
const { phoneSetupErrorText } = await import('./flow.ts')

const { BASE_BUY_OFFERS, coverageOf, setLiveCoverage } = await import('@linedesk/actions')
/** The US, Canada and Puerto Rico with their local numbers only: the single-number view and its price line (their
 *  toll-free numbers, LIN-963, would make it the table of number types). */
function localOnly() {
  const rows = Object.fromEntries(
    ['US', 'CA', 'PR'].map(code => {
      const { country: _c, excluded: _e, signup: _s, ownCarrierHint: _h, ...row } = coverageOf(code)
      return [code, { ...row, others: undefined }]
    }),
  )
  setLiveCoverage(rows as Parameters<typeof setLiveCoverage>[0])
}
type Offer = (typeof BASE_BUY_OFFERS)[number]
const GERMANY: Offer = { country: 'DE', numberType: 'local', areaCodes: ['6221'], ready: true }
const offers = vi.hoisted(() => ({ extra: [] as unknown[] }))

const render = (
  setupError: string | null = null,
  bill: { includedNumberMaxCents?: number | null; partnerManaged?: boolean } = {},
  canAttach = true,
) =>
  renderToStaticMarkup(
    <PhoneStep
      status={{
        provider: 'telnyx',
        available: true,
        detail: null,
        canAttach,
        buy: [...BASE_BUY_OFFERS, ...(offers.extra as Offer[])],
      }}
      oldForwarding={null}
      setupError={setupError}
      clearError={() => {}}
      admin={false}
      {...bill}
      onBack={() => {}}
      onNext={() => {}}
    />,
  )
/** The value of the area code field, as the closed field shows it. */
const areaField = (html: string) =>
  html
    .match(/id="ob-area"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*id="ob-area"/)
    ?.slice(1)
    .find(Boolean) ?? ''

describe('the phone step by country', () => {
  beforeEach(() => {
    place.country = 'US'
    place.source = 'explicit'
    place.businessPhone = undefined
    offers.extra = []
    localOnly()
  })
  afterEach(() => setLiveCoverage(null))

  test('in Canada: a new number with a Canadian area code from the business phone, at the Canadian price', () => {
    place.country = 'CA'
    place.businessPhone = '+14165550100'
    const html = render()
    expect(html).toContain('id="ob-area"')
    expect(areaField(html)).toBe('416 · Toronto, ON')
    expect(html).toContain('About $1 a month plus call minutes, billed by Telnyx.')
    expect(html).not.toContain('Buying numbers is available')
  })

  test('in Puerto Rico: its own codes and price', () => {
    place.country = 'PR'
    place.businessPhone = '+17875550100'
    const html = render()
    expect(areaField(html)).toBe('787 · San Juan, PR')
    expect(html).toContain('About $3 a month plus call minutes, billed by Telnyx.')
  })

  test('a business phone of another country prefills nothing: a US code is not offered in Canada', () => {
    place.country = 'CA'
    place.businessPhone = '+15035550100'
    const html = render()
    expect(html).toContain('id="ob-area"')
    expect(areaField(html)).toBe('')
  })

  test('no country set yet (the US by default): a Puerto Rico business finds its own code, at its price', () => {
    place.source = 'default'
    place.businessPhone = '+17875550100'
    const html = render()
    expect(areaField(html)).toBe('787 · San Juan, PR')
    expect(html).toContain('About $3 a month plus call minutes, billed by Telnyx.')
  })

  test('no free number in 416: the message offers one click to search the nearby area codes (LIN-313)', () => {
    place.country = 'CA'
    place.businessPhone = '+14165550100'
    const html = render(phoneSetupErrorText('no number available in area code 416'))
    expect(html).toContain('No number is free in that area code right now. Try a nearby one.')
    expect(html).toContain('Search nearby area codes')
    expect(html).toContain('Looks for a free number in 437, 647, 942, 289, 365, 742, 905, and 226. Buys nothing.')
    // Any other refusal: the message alone.
    expect(render(phoneSetupErrorText('telnyx: POST /number_orders: Authentication failed (HTTP 401)'))).not.toContain(
      'Search nearby area codes',
    )
  })

  test('outside the buying countries: a US number to forward the business line to, with US area codes (LIN-938)', () => {
    place.country = 'KR'
    const html = render()
    expect(html).toContain(
      'There are no local numbers for South Korea yet. Get a United States number and forward your business line to it.',
    )
    expect(html).toContain('an international call on your phone carrier&#x27;s bill')
    expect(html).toContain('id="ob-area"')
    // Only the forwarding card: a number abroad is never one to give out.
    expect(html).toContain('Keep your number')
    expect(html).not.toContain('Get a new number')
    expect(html).toContain('About $1 a month plus call minutes, billed by Telnyx.')
    // A country whose numbers need the carrier's business check: every type of it next to the US number, in a table
    // with what each costs and when it is ready (LIN-958).
    place.country = 'AT'
    const austria = render()
    expect(austria).toContain('class="nc-table"')
    expect(austria).toContain('United States +1')
    expect(austria).toContain('1–3 days')
  })

  test('Germany only hinted (the sign-up location, left as shown): the German offer, never US area codes (LIN-645)', () => {
    place.country = 'DE'
    place.source = 'sign_up_location'
    offers.extra = [GERMANY]
    const html = render()
    expect(html).toContain('id="ob-area"')
    expect(areaField(html)).toBe('06221 · Heidelberg')
    expect(html).not.toContain('Portland')
    expect(html).not.toContain('503')
  })

  test('Germany only hinted while German numbers are off: the being-set-up note, no US area codes (LIN-645)', () => {
    place.country = 'DE'
    place.source = 'time_zone'
    offers.extra = [{ ...GERMANY, ready: false }]
    const html = render()
    expect(html).not.toContain('id="ob-area"')
    expect(html).toContain('Numbers in your country are being set up. Continue for now and connect your number later.')
  })

  test('a hint of a country without local numbers: a US number abroad; nothing known: every buyable area code', () => {
    place.country = 'FR'
    place.source = 'sign_up_location'
    place.businessPhone = '+17875550100'
    // A Puerto Rico code is not a US one: dropped.
    expect(areaField(render())).toBe('')
    expect(render()).toContain('class="nc-table"')
    place.country = 'US'
    place.source = 'default'
    expect(areaField(render())).toBe('787 · San Juan, PR')
  })

  test('nothing this member can connect (canAttach false): only the note and Connect later, no carrier, no dead button', () => {
    place.country = 'DE'
    place.source = 'sign_up_location'
    offers.extra = [{ ...GERMANY, ready: false }]
    const html = render(null, {}, false)
    expect(html).toContain('Numbers in your country are being set up. Continue for now and connect your number later.')
    expect(html).not.toContain('Telnyx')
    expect(html).not.toContain('Use a number you have')
    expect(html).not.toContain('Connect number')
    expect(html).not.toMatch(/<button[^>]*disabled/)
    expect(html).toContain('Connect later')
    // Outside the buying countries a US number is still offered: no link to numbers in the carrier account.
    place.country = 'KR'
    place.source = 'explicit'
    const elsewhere = render(null, {}, false)
    expect(elsewhere).toContain('Get a United States number')
    expect(elsewhere).not.toContain('Use a number you already have')
    expect(elsewhere).not.toMatch(/<button[^>]*disabled/)
  })

  test('a country with dear numbers: every type with its price, where they cross, the US number picked (LIN-958)', async () => {
    const { setLiveCoverage } = await import('@linedesk/actions')
    setLiveCoverage({
      HN: {
        tier: 'documents',
        numberType: 'local',
        monthlyCents: 6000,
        upfrontCents: 2500,
        requirements: 4,
        inStockAtRead: true,
        inboundMilliCentsPerMin: 1000,
        others: [
          {
            numberType: 'toll_free',
            tier: 'documents',
            monthlyCents: 2500,
            inboundMilliCentsPerMin: 50_000,
            inStockAtRead: false,
          },
        ],
      },
    })
    try {
      place.country = 'HN'
      const html = render(null, { includedNumberMaxCents: 200 })
      expect(html).toContain('$60')
      expect(html).toContain('$0.49')
      expect(html).not.toContain('¢')
      expect(html).toContain(
        'A toll-free number is cheaper up to 71 minutes of calls a month, a local number above that.',
      )
      // $60 a month is unreasonably dear: the US number (included in the plan) is the one picked.
      expect(html).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*United States \+1/)
      expect(html).toContain('Included')
      expect(html).toContain(
        'Calls forwarded to the number in the United States are international calls on your phone bill.',
      )
      expect(html).not.toContain('so the number in the United States is selected')
      // The US number is bought by area code: its field shows, else Continue asks for a code there is no field for.
      expect(html).toContain('id="ob-area"')
    } finally {
      setLiveCoverage(null)
    }
  })

  test('in the US: the toll-free number next to the local one, bought at once; picked, it takes no area code (LIN-963)', () => {
    setLiveCoverage(null)
    // The data's US row: local by area code, toll-free at once. The local number is cheaper at 200 minutes: picked,
    // with its area code.
    const html = render(null, { includedNumberMaxCents: 200 })
    expect(html).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*Local number/)
    expect(html).toContain('Toll-free number')
    expect(html).toContain('id="ob-area"')
    expect(html).not.toContain('1–3 days')
    // Where toll-free is the cheaper one, it is picked: no area code to give.
    const us = coverageOf('US')
    if (us.tier === 'foreign') throw new Error('the US sells numbers')
    const { country: _c, excluded: _e, signup: _s, ownCarrierHint: _h, ...row } = us
    setLiveCoverage({ US: { ...row, inboundMilliCentsPerMin: 9000 } })
    const tollFree = render(null, { includedNumberMaxCents: 200 })
    expect(tollFree).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*Toll-free number/)
    expect(tollFree).not.toContain('id="ob-area"')
  })

  test('Germany with German numbers on: buys like the US, in the offered area code 06221, no documents', () => {
    place.country = 'DE'
    offers.extra = [GERMANY]
    const html = render()
    expect(html).toContain('id="ob-area"')
    expect(html).toContain('About $1 a month plus call minutes, billed by Telnyx.')
    expect(html).not.toContain('Buying numbers is available')
    expect(html).not.toMatch(/document|Handelsregister|register/i)
  })

  test('Germany while German numbers are off or not set up yet: the calm being-set-up line, no buying', () => {
    place.country = 'DE'
    offers.extra = [{ ...GERMANY, ready: false }]
    const html = render()
    expect(html).not.toContain('id="ob-area"')
    expect(html).toContain('Numbers in your country are being set up. Continue for now and connect your number later.')
    expect(html).not.toContain('Buying numbers is available')
  })

  test('the being-set-up refusal of the API is said calmly too', () => {
    expect(phoneSetupErrorText('Numbers in this country are being set up on this server')).toBe(
      'Numbers in your country are being set up. Continue for now and connect your number later.',
    )
  })
})

describe('the price line on a bill', () => {
  beforeEach(() => {
    place.country = 'US'
    place.businessPhone = undefined
    offers.extra = []
    localOnly()
  })
  afterEach(() => setLiveCoverage(null))

  test('on a bill: the first number is in the plan, not the carrier price', () => {
    const html = render(null, { includedNumberMaxCents: 200 })
    expect(html).toContain('Your first number is included in your plan.')
    expect(html).not.toContain('billed by Telnyx')
  })

  test('off billing: the carrier price as before', () => {
    expect(render(null, { includedNumberMaxCents: null })).toContain('billed by Telnyx')
  })

  test('a white-label client sees no price', () => {
    const html = render(null, { includedNumberMaxCents: 200, partnerManaged: true })
    expect(html).not.toContain('Your first number is included')
    expect(html).not.toContain('billed by Telnyx')
  })
})
