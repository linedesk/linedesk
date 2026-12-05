// Settings › Phone numbers › Add number, step 1: a new number for the assistant with its monthly price (the bill's
// extra-number price, or the carrier's list price without a bill), and the quiet link to a number already in the
// carrier account only where the server allows it (canAttach: instance admins, any carrier). Step 2's answers map to the number's mode.
import type { PhoneNumber } from '@linedesk/db/types'
import { BASE_BUY_OFFERS, type BuyOffer, coverageOf, setLiveCoverage } from '@linedesk/actions'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  numbers: [] as unknown[],
  place: { country: 'US', known: true, source: 'explicit' } as { country: string; known: boolean; source: string },
}))

vi.mock('../workspaceLocale.ts', () => ({ useWorkspaceCountry: () => state.place }))
vi.mock('../phoneCountry.ts', () => ({ useDefaultPhoneCountry: () => 'US' }))
vi.mock('./settings-api.ts', () => ({
  useWorkspaceSettings: () => ({ data: null }),
  useWriteAction: () => vi.fn(),
  readAction: vi.fn(),
}))
vi.mock('../store.tsx', () => ({
  useRows: () => state.numbers,
  useRun: () => vi.fn(),
  useAssistantName: () => 'Maya',
  useAssistants: () => [{ id: 'as_1', name: 'Maya', business_profile: { phone: '+15035550100' } }],
  useClaimedRejection: () => ({ rejection: null, clearRejection: () => {} }),
}))

const { ConnectNumber, answerForMode, modeForAnswer } = await import('./PhoneNumbers.tsx')
const { otherTypeOfRow, phoneOptionSetup } = await import('../onboarding/flow.ts')

/** A country's coverage row as the data has it (without what coverageOf adds). */
function dataRow(code: string) {
  const c = coverageOf(code)
  if (c.tier === 'foreign') throw new Error(`${code} sells numbers`)
  const { country: _c, excluded: _e, signup: _s, ownCarrierHint: _h, ...row } = c
  return row
}
/** The US, Canada and Puerto Rico with their local numbers only: the single-number view (their toll-free numbers,
 *  LIN-963, would make it the table of number types). */
const localOnly = () =>
  setLiveCoverage(Object.fromEntries(['US', 'CA', 'PR'].map(code => [code, { ...dataRow(code), others: undefined }])))

const boughtNumber = { id: 'pn_1', e164: '+15035550111', purchased: true, carrier_account: 'install' }

const render = ({
  includedNumberMaxCents = null,
  canAttach = true,
  provider = 'telnyx',
  buy = [...BASE_BUY_OFFERS],
}: {
  includedNumberMaxCents?: number | null
  canAttach?: boolean
  provider?: string
  buy?: BuyOffer[]
}) =>
  renderToStaticMarkup(
    <ConnectNumber
      status={{ provider, available: true, detail: null, canAttach, buy }}
      includedNumberMaxCents={includedNumberMaxCents}
      onDone={() => {}}
    />,
  )

const GERMANY: BuyOffer = { country: 'DE', numberType: 'local', areaCodes: ['6221'], ready: true }

describe('step 1: a new number', () => {
  beforeEach(() => {
    state.numbers = [boughtNumber]
    state.place = { country: 'US', known: true, source: 'explicit' }
    localOnly()
  })
  afterEach(() => setLiveCoverage(null))

  test('asks for a new number for the assistant, with the area code', () => {
    const html = render({})
    expect(html).toContain('Get a new number for Maya?')
    expect(html).toContain('id="st-pn-area"')
    expect(html).toContain('Get a number')
    // No cards to pick between first: forwarding is step 2.
    expect(html).not.toContain('Keep my number')
  })

  test("on a bill: a further number's carrier price (1:1), large, per month", () => {
    const html = render({ includedNumberMaxCents: 200 })
    // $1 at the carrier: a paid number costs at least $3 (NUMBER_MIN_CENTS).
    expect(html).toMatch(/class="pn-price-amount">\$3</)
    expect(html).toContain('a month')
    expect(html).toContain('Paid from your balance until you release the number.')
    expect(html).not.toContain('billed by Telnyx')
    // Puerto Rico's numbers cost $3 at the carrier: that is the price.
    state.place = { country: 'PR', known: true, source: 'explicit' }
    expect(render({ includedNumberMaxCents: 200 })).toMatch(/class="pn-price-amount">\$3</)
  })

  test('a business without local numbers: a US number to forward to, at its carrier price (LIN-938)', () => {
    state.place = { country: 'KR', known: true, source: 'explicit' }
    const html = render({ includedNumberMaxCents: 200 })
    expect(html).toContain('There are no local numbers for South Korea yet. Get a United States number')
    expect(html).toContain('id="st-pn-area"')
    expect(html).toMatch(/class="pn-price-amount">\$3</)
  })

  test('a country with several number types: the table with prices, where they cross, the local number picked (LIN-962, LIN-1020)', async () => {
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
            inboundMilliCentsPerMin: 50000,
            inStockAtRead: true,
          },
        ],
      },
    })
    try {
      state.place = { country: 'HN', known: true, source: 'explicit' }
      const html = render({ includedNumberMaxCents: 200 })
      expect(html).toContain('class="nc-table"')
      expect(html).toContain('$60')
      expect(html).toContain('$0.49')
      expect(html).not.toContain('¢')
      expect(html).toContain(
        'A toll-free number is cheaper up to 71 minutes of calls a month, a local number above that.',
      )
      // The Honduran local number is picked; the US number stays in the table (LIN-1020).
      expect(html).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*Local number(?:(?!<\/tr>)[\s\S])*Honduras/)
      expect(html).toContain('United States +1')
      // The table replaces the links to the request and the number abroad.
      expect(html).not.toContain('Get a local number from')
    } finally {
      setLiveCoverage(null)
    }
  })

  test('in the US: the toll-free number next to the local one, ready now; picked, it is bought with its type (LIN-963)', () => {
    setLiveCoverage(null)
    const html = render({ includedNumberMaxCents: 200 })
    expect(html).toContain('class="nc-table"')
    expect(html).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*Local number/)
    expect(html).toContain('Toll-free number')
    expect(html).toContain('id="st-pn-area"')
    // Where toll-free is the cheaper one it is picked: no area code to give.
    setLiveCoverage({ US: { ...dataRow('US'), inboundMilliCentsPerMin: 9000 } })
    const tollFree = render({ includedNumberMaxCents: 200 })
    expect(tollFree).toMatch(/class="nc-row on">(?:(?!<\/tr>)[\s\S])*Toll-free number/)
    expect(tollFree).not.toContain('id="st-pn-area"')
    // What Add number sends for such a row: phoneNumber.setup with the row's type, no area code.
    const offer = BASE_BUY_OFFERS.find(o => o.country === 'US')
    const row = { ready: 'now', foreign: false, numberType: 'toll_free' } as const
    expect(otherTypeOfRow(row, offer)).toBe('toll_free')
    expect(otherTypeOfRow({ ...row, numberType: 'local' }, offer)).toBeUndefined()
    expect(otherTypeOfRow({ ...row, ready: 'days' }, offer)).toBeUndefined()
    expect(otherTypeOfRow({ ...row, foreign: true }, offer)).toBeUndefined()
    expect(
      phoneOptionSetup(
        'forward',
        { number: '', areaCode: '503', confirmed: true, numberType: otherTypeOfRow(row, offer) },
        'forward_conditional',
      ),
    ).toEqual({ input: { numberType: 'toll_free', purchase: true, mode: 'forward_conditional' } })
  })

  test("on a bill, the workspace's first number is the included one", () => {
    state.numbers = []
    const html = render({ includedNumberMaxCents: 200 })
    expect(html).toContain('Your first number is included in your plan.')
    expect(html).not.toContain('pn-price-amount')
  })

  test('without a bill: the hint that the carrier bills the number', () => {
    const html = render({ includedNumberMaxCents: null })
    expect(html).toContain('About $1 a month plus call minutes, billed by Telnyx.')
    expect(html).not.toContain('pn-price-amount')
  })

  test('the link to a number already in the carrier account only where the server allows it (canAttach)', () => {
    expect(render({ canAttach: true })).toContain('Use a number you already have in Telnyx')
    expect(render({ canAttach: false })).not.toContain('Use a number you already have in Telnyx')
    expect(render({ canAttach: false, includedNumberMaxCents: 300 })).not.toContain('already have')
    // Any install carrier: the link names it, and is hidden the same way for whoever is not an instance admin.
    expect(render({ provider: 'twilio', canAttach: true })).toContain('Use a number you already have in Twilio')
    expect(render({ provider: 'twilio', canAttach: false })).not.toContain('already have')
  })
})

describe('a German workspace whose country is only hinted (LIN-645)', () => {
  beforeEach(() => {
    state.numbers = []
    state.place = { country: 'DE', known: false, source: 'sign_up_location' }
  })

  test('German numbers on: the 06221 offer, no US area codes', () => {
    const html = render({ buy: [...BASE_BUY_OFFERS, GERMANY] })
    expect(html).toContain('id="st-pn-area"')
    expect(html).toMatch(/value="06221 · Heidelberg"/)
    expect(html).not.toContain('Portland')
  })

  test('German numbers off, for a member who cannot attach: only the being-set-up note and Cancel', () => {
    const html = renderToStaticMarkup(
      <ConnectNumber
        status={{
          provider: 'telnyx',
          available: true,
          detail: null,
          canAttach: false,
          buy: [...BASE_BUY_OFFERS, { ...GERMANY, ready: false }],
        }}
        onDone={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(html).toContain('Numbers in your country are being set up. Continue for now and connect your number later.')
    expect(html).not.toContain('id="st-pn-area"')
    expect(html).not.toContain('Telnyx')
    expect(html).not.toContain('Connect number')
    expect(html).not.toMatch(/<button[^>]*disabled/)
    expect(html).toContain('Cancel')
  })

  test('the German offer missing (own carrier account): every buyable area code, as with nothing known', () => {
    const html = render({})
    expect(html).toContain('id="st-pn-area"')
    expect(html).toMatch(/value="503 · Portland, OR"/)
  })
})

describe("step 2: forward the current number here, saved as the number's mode", () => {
  test('forwarding takes the pick-up choice’s mode; no forwarding makes it a number of its own', () => {
    expect(modeForAnswer('forward', 'forward_conditional')).toBe('forward_conditional')
    expect(modeForAnswer('forward', 'forward_all')).toBe('forward_all')
    expect(modeForAnswer('none', 'forward_all')).toBe('new')
  })

  test('the answer shown follows the saved mode', () => {
    const modes: PhoneNumber['mode'][] = ['forward_conditional', 'forward_all', 'new', 'ported']
    expect(modes.map(answerForMode)).toEqual(['forward', 'forward', 'none', 'none'])
  })
})
