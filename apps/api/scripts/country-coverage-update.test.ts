import { describe, expect, it } from 'vitest'
import {
  buildCoverage,
  changes,
  easiest,
  inboundMilliCents,
  listMonthlyCents,
  renderDataFile,
  requirementsOf,
  shrinkProblem,
  summary,
  pricingFromCostCodes,
  telnyxGet,
  toMilliCents,
  toUsCents,
  voiceTypes,
} from './country-coverage-update.ts'

const voice = { features: ['voice'] }
const coverage = {
  data: {
    Germany: { code: 'DE', numbers: true, phone_number_type: ['local', 'mobile'], local: voice, mobile: voice },
    'United States': {
      code: 'US',
      numbers: true,
      phone_number_type: ['local', 'mobile', 'toll_free'],
      local: voice,
      mobile: voice,
      toll_free: voice,
    },
    Austria: { code: 'AT', numbers: true, phone_number_type: ['national', 'local'], local: voice, national: voice },
    Anguilla: { code: 'AI', numbers: true, phone_number_type: ['local', 'toll_free'], local: voice, toll_free: voice },
    Greece: { code: 'GR', numbers: true, phone_number_type: ['local'], local: voice },
    Mexico: { code: 'MX', numbers: true, phone_number_type: ['local', 'national'], local: voice, national: voice },
    Albania: { code: 'AL', numbers: true, phone_number_type: ['local'], local: { features: ['fax'] } },
    Russia: { code: 'RU', numbers: true, phone_number_type: ['mobile'], mobile: voice },
    India: { code: 'IN', numbers: true, phone_number_type: ['local'], local: voice },
    Aruba: { code: 'AW', numbers: false, phone_number_type: [] },
  },
}
const price = (monthly: string) => ({
  data: [{ cost_information: { monthly_cost: monthly, upfront_cost: monthly, currency: 'USD' } }],
})
const none = { data: [] }
const req = (name: string, type = 'document') => ({ name, type })
/** An answer of the requirements endpoint: the script reads only its last requirement. */
const reqs = (...types: { name: string; type: string }[]) => ({
  data: [{ requirement_types: [req('an older version')] }, { requirement_types: types }],
})
const address = req('Worldwide Physical Address', 'address')
/** The carrier's answers by path ("XX:type" stock, "XX:type:req" requirements); a path not listed is an error (the
 *  script must not ask it). */
const answers: Record<string, unknown> = {
  country_coverage: coverage,
  'DE:local': none,
  'US:local': price('1.00000'),
  'US:local:req': none,
  'US:toll_free:req': none,
  'US:mobile:req': reqs(address, req('Onfido Identity Verification')),
  // The US buys by area code: local is its row's type, though toll-free is priced too and listed in `others` (instant:
  // no requirements; LIN-963); mobile needs a video check, so it is neither.
  'US:toll_free': price('2.00'),
  // Austria: local needs an address in the number's area, national only things from anywhere, but local is cheaper
  // for a month ($2 + 50 minutes at $0.006 against $10 + 50 at $0.0045): local, out of stock and still sold, at the
  // list price.
  'AT:local:req': reqs(req('Address Matching the DID Area Code (Geographic Match)', 'address')),
  'AT:national:req': reqs(address, req('Proof of Address (Recent Bill or Invoice)')),
  'AT:local': none,
  'AT:national': none,
  // Mexico: local costs $1 a month but $1 a minute coming in, national $5 at $0.01: national.
  'MX:local:req': reqs(address),
  'MX:national:req': reqs(address),
  'MX:local': price('1.00'),
  'MX:national': price('5.00'),
  // Anguilla: local needs a power of attorney (not self-service), toll-free a letter of intent signed in the app.
  'AI:local:req': reqs(address, req('Power of Attorney ')),
  'AI:toll_free:req': reqs(address, req('Recently Signed Letter of Intent (LOI) Within 1 Month')),
  'AI:toll_free': price('3.5'),
  // Greece: its only type needs a carrier's service agreement form: foreign.
  'GR:local:req': reqs(address, req('Service Agreement Form (Service Acceptance Doc, Provided by NumberOps)')),
}
const fakeGet = (asked: string[]) => async (path: string) => {
  asked.push(path)
  if (path === 'country_coverage') return answers[path]
  const q = new URLSearchParams(path.split('?')[1])
  const key = `${q.get('filter[country_code]')}:${q.get('filter[phone_number_type]')}${path.startsWith('requirements') ? ':req' : ''}`
  if (!(key in answers)) throw new Error(`unexpected ${path}`)
  return answers[key]
}

/** One price of the carrier's price list (pricing/cost_codes). */
const cost = (country: string | undefined, group: string, amount: string) => ({
  amount,
  currency: 'USD',
  meta_data: { group, ...(country ? { country_iso: country } : {}) },
})
const costCodes = {
  cost_codes: {
    'DID-RATE0-USAGE': cost(undefined, 'did-usage', '0.0032'),
    'US-TF-RATE0-USAGE': cost('US', 'tf-orig', '0.015'),
    'DE-LOCAL-MRC': cost('DE', 'local-mrc', '1.00'),
    'DE-LOCAL-RATE0-USAGE-FROM-LANDLINE': cost('DE', 'local-orig', '0.006'),
    'DE-TF-RATE0-USAGE': cost('DE', 'tf-orig', '0.02'),
    'AT-NATIONAL-MRC': cost('AT', 'national-mrc', '10.00'),
    'AT-LOCAL-MRC': cost('AT', 'local-mrc', '2.00'),
    'AT-LOCAL-RATE0-USAGE': cost('AT', 'local-orig', '0.006'),
    'MX-LOCAL-RATE0-USAGE': cost('MX', 'local-orig', '1.00'),
    'MX-NATIONAL-RATE0-USAGE': cost('MX', 'national-orig', '0.01'),
    'AT-NATIONAL-RATE0-USAGE-FROM-LANDLINE': cost('AT', 'national-orig', '0.0030'),
    'AT-NATIONAL-RATE0-USAGE-FROM-MOBILE': cost('AT', 'national-orig', '0.0045'),
    'AT-TF-RATE0-USAGE': cost('AT', 'tf-orig', '0.1'),
    'AI-LOCAL-RATE0-USAGE': cost('AI', 'local-orig', '0.01'),
    'AI-TF-RATE0-USAGE': cost('AI', 'tf-orig', '0.12'),
    'AI-SMS-TERM': cost('AI', 'sms-term', '0.5'),
  },
}
const pricing = (asked: string[]) => {
  const list = pricingFromCostCodes(costCodes)
  return (code: string) => {
    asked.push(code)
    return list(code)
  }
}

describe('country coverage update', () => {
  it('picks the cheapest voice type a business can order by itself, stock only as information', async () => {
    const asked: string[] = []
    const pricingAsked: string[] = []
    const rows = await buildCoverage(fakeGet(asked), pricing(pricingAsked))
    expect(rows).toEqual({
      DE: {
        tier: 'held',
        numberType: 'local',
        monthlyCents: 100,
        upfrontCents: 100,
        requirements: 0,
        inStockAtRead: false,
        inboundMilliCentsPerMin: 600,
      },
      US: {
        tier: 'instant',
        numberType: 'local',
        monthlyCents: 100,
        upfrontCents: 100,
        requirements: 0,
        inStockAtRead: true,
        inboundMilliCentsPerMin: 320,
        others: [
          {
            numberType: 'toll_free',
            tier: 'instant',
            monthlyCents: 200,
            inboundMilliCentsPerMin: 1500,
            inStockAtRead: true,
          },
        ],
      },
      AT: {
        tier: 'documents',
        numberType: 'local',
        monthlyCents: 200,
        upfrontCents: 200,
        requirements: 1,
        inStockAtRead: false,
        inboundMilliCentsPerMin: 600,
        others: [
          {
            numberType: 'national',
            tier: 'documents',
            monthlyCents: 1000,
            inboundMilliCentsPerMin: 450,
            inStockAtRead: false,
          },
        ],
      },
      MX: {
        tier: 'documents',
        numberType: 'national',
        monthlyCents: 500,
        upfrontCents: 500,
        requirements: 1,
        inStockAtRead: true,
        inboundMilliCentsPerMin: 1000,
        others: [
          {
            numberType: 'local',
            tier: 'documents',
            monthlyCents: 100,
            inboundMilliCentsPerMin: 100_000,
            inStockAtRead: true,
          },
        ],
      },
      AI: {
        tier: 'documents',
        numberType: 'toll_free',
        monthlyCents: 350,
        upfrontCents: 350,
        requirements: 2,
        inStockAtRead: true,
        inboundMilliCentsPerMin: 12_000,
      },
      GR: { tier: 'foreign' },
      AL: { tier: 'foreign' },
      RU: { tier: 'foreign' },
      IN: { tier: 'foreign' },
      AW: { tier: 'foreign' },
    })
    expect(asked.some(path => /RU|IN|AL|AW/.test(path.replace('country_coverage', '')))).toBe(false)
    // Stock of every type a business can order (for its price); nothing but requirements where no type is sold.
    expect(asked.filter(path => path.startsWith('available_phone_numbers')).length).toBe(8)
    expect(asked.filter(path => path.includes('=GR')).every(path => path.startsWith('requirements'))).toBe(true)
    expect(asked.find(path => path.includes('=US') && path.startsWith('available'))).toContain('filter%5Blimit%5D=1')
    // The pricing pages only for countries with a number sold.
    expect(pricingAsked.sort()).toEqual(['AI', 'AT', 'DE', 'MX', 'US'])
  })

  it('scores the requirements of a type', () => {
    const geo = requirementsOf('local', reqs(req('Address Matching the DID Area Code (Geographic Match)', 'address')))
    expect(geo).toMatchObject({ kind: 'geo', documents: 0, hard: false, score: 20, requirements: 1 })
    const local = requirementsOf(
      'national',
      reqs(req('Physical Address Within the Country of the Phone Number (National)', 'address'), req('Proof')),
    )
    expect(local).toMatchObject({ kind: 'local', documents: 1, score: 11 })
    const loi = requirementsOf('toll_free', reqs(address, req('Recently Signed Letter of Intent (LOI) Within 1 Month')))
    expect(loi).toMatchObject({ kind: 'world', documents: 0, soft: true, hard: false, score: 30 + 3 + 1 })
    expect(requirementsOf('shared_cost', none)).toMatchObject({ kind: 'none', requirements: 0, score: 5 })
    for (const name of [
      'Onfido Verification Link - Authorised Signatory',
      'Letter of Authorization (LOA) or Power of Attorney (POA), Provided by Telnyx',
      'Hong Kong Tripartite Agreement',
      'Photo of Authorized Representative Holding ID Card',
      'Outbound Script',
    ])
      expect(requirementsOf('local', reqs(req(name))).hard).toBe(true)
    expect(requirementsOf('local', reqs(req('Proof of Download Rights'))).hard).toBe(false)
    // A tie goes to the earlier type of COVERAGE_NUMBER_TYPES, whatever order the carrier lists them in.
    const same = reqs(address)
    expect(easiest([requirementsOf('mobile', same), requirementsOf('local', same)])?.type).toBe('local')
    expect(easiest([])).toBeNull()
  })
  it('reads inbound and monthly prices per type from the price list, the highest variant', () => {
    const list = pricingFromCostCodes(costCodes)
    expect(inboundMilliCents(list('US'), 'local')).toBe(320)
    expect(inboundMilliCents(list('US'), 'toll_free')).toBe(1500)
    expect(inboundMilliCents(list('AT'), 'national')).toBe(450)
    expect(inboundMilliCents(list('GR'), 'local')).toBeNull()
    expect(listMonthlyCents(list('AT'), 'national')).toBe(1000)
    expect(listMonthlyCents(list('AI'), 'local')).toBeNull()
    expect(inboundMilliCents(list('ZZ'))).toBeNull()
    expect(() => pricingFromCostCodes({ nothing: true })).toThrow()
    expect(() =>
      pricingFromCostCodes({ cost_codes: { X: { ...cost('GB', 'local-orig', '1'), currency: 'EUR' } } }),
    ).toThrow()
    expect(toMilliCents('0.0032', 'USD')).toBe(320)
    expect(() => toMilliCents('1', 'EUR')).toThrow()
  })

  it('converts prices to cents and refuses other currencies', () => {
    expect(toUsCents('6.7500000', 'USD')).toBe(675)
    expect(toUsCents(1.005, 'usd')).toBe(101)
    expect(() => toUsCents('1', 'EUR')).toThrow('EUR')
  })

  it('asks only for types with voice, in the order of COVERAGE_NUMBER_TYPES', () => {
    expect(voiceTypes(coverage.data.Albania)).toEqual([])
    expect(voiceTypes(coverage.data.Austria)).toEqual(['local', 'national'])
    expect(voiceTypes(coverage.data['United States'])).toEqual(['local', 'mobile', 'toll_free'])
  })

  const sold = {
    tier: 'instant',
    numberType: 'local',
    monthlyCents: 100,
    upfrontCents: 100,
    requirements: 0,
    inStockAtRead: true,
    inboundMilliCentsPerMin: 320,
  } as const

  it('renders the data file sorted by code, with every field', () => {
    const text = renderDataFile(
      {
        US: sold,
        AD: { tier: 'foreign' },
        BB: {
          ...sold,
          tier: 'documents',
          numberType: 'toll_free',
          monthlyCents: null,
          upfrontCents: null,
          requirements: 2,
          inStockAtRead: false,
          inboundMilliCentsPerMin: null,
        },
      },
      '2026-12-04',
    )
    expect(text).toContain("export const COVERAGE_READ_AT = '2026-12-04'")
    expect(text).toContain("import type { CountryCoverageRow } from './country-coverage.ts'")
    expect(text).toContain(
      "  AD: { tier: 'foreign' },\n" +
        "  BB: { tier: 'documents', numberType: 'toll_free', monthlyCents: null, upfrontCents: null, requirements: 2, inStockAtRead: false, inboundMilliCentsPerMin: null },\n" +
        "  US: { tier: 'instant', numberType: 'local', monthlyCents: 100, upfrontCents: 100, requirements: 0, inStockAtRead: true, inboundMilliCentsPerMin: 320 },\n}\n",
    )
  })

  it('refuses a result that shrinks too much, and lists the changes', () => {
    const before = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`A${i}`, sold]))
    const fewer = {
      ...before,
      A0: { tier: 'foreign' as const },
      A1: { tier: 'foreign' as const },
      A2: { tier: 'foreign' as const },
    }
    expect(shrinkProblem(before, fewer)).toContain('from 10 to 7')
    expect(shrinkProblem(before, { ...before, A0: { tier: 'foreign' } })).toBeNull()
    const lost = Object.fromEntries(Object.entries(before).slice(2))
    expect(shrinkProblem(before, lost)).toContain('countries would drop from 10 to 8')
    const after = {
      ...before,
      A0: { ...sold, monthlyCents: 200 },
      A1: { ...sold, monthlyCents: null, inStockAtRead: false },
    }
    expect(changes(before, after)).toEqual([
      'A0: instant local $1.00/mo, 0 requirements, in stock, inbound $0.0032/min → instant local $2.00/mo, 0 requirements, in stock, inbound $0.0032/min',
      'A1: instant local $1.00/mo, 0 requirements, in stock, inbound $0.0032/min → instant local price unknown, 0 requirements, out of stock, inbound $0.0032/min',
    ])
    expect(summary(before, after)).toContain(
      'With numbers: 10; out of stock at read 1, no monthly price 1, no inbound price 0.',
    )
  })
})

describe('telnyxGet', () => {
  const reply = (status: number, headers: Record<string, string> = {}) =>
    new Response(status === 200 ? '{"data":[]}' : 'no', { status, headers })

  it('tries 429 and 5xx again, honours Retry-After, and sends the key', async () => {
    const seen: string[] = []
    const replies = [reply(429, { 'retry-after': '0' }), reply(503), reply(200)]
    const fetchFn = (async (_url: string, init: RequestInit) => {
      seen.push(new Headers(init.headers).get('authorization')!)
      return replies.shift()!
    }) as typeof fetch
    expect(await telnyxGet('k', fetchFn, 1)('country_coverage')).toEqual({ data: [] })
    expect(seen).toEqual(['Bearer k', 'Bearer k', 'Bearer k'])
  })

  it('fails at once on a 401 and after the last try on 500s', async () => {
    await expect(telnyxGet('k', (async () => reply(401)) as typeof fetch, 1)('x')).rejects.toThrow('HTTP 401')
    let calls = 0
    const always500 = (async () => {
      calls++
      return reply(500)
    }) as typeof fetch
    await expect(telnyxGet('k', always500, 1)('x')).rejects.toThrow('HTTP 500')
    expect(calls).toBe(5)
  })
})

describe('telnyxGet retries', () => {
  it('tries a 429 again', async () => {
    const replies = [new Response('slow', { status: 429, headers: { 'retry-after': '0' } }), Response.json({ ok: 1 })]
    const retried = telnyxGet('k', (async () => replies.shift() ?? Response.json({ ok: 2 })) as typeof fetch, 1)
    expect(await retried('x')).toEqual({ ok: 1 })
  })
})
