// The carrier's (Telnyx's) country coverage, number requirements and list prices, made into the rows of
// packages/actions/src/country-coverage.ts. Used by the generator (apps/api/scripts/country-coverage-update.ts, which
// writes the static fallback file) and by the nightly refresh on the install (country-coverage-refresh.ts).
//
// Per country with numbers: every number type of COVERAGE_NUMBER_TYPES the coverage offers with voice. A type whose
// ordering requirements (the last requirement of the answer) have a step a business cannot do itself (Onfido, power of
// attorney, LOA, a service agreement, ...: `HARD`) is never sold. Of the others the cheapest wins (Janik, 2026-12-04):
// its monthly price plus COMPARE_MINUTES (country-coverage.ts) minutes coming in at the type's
// price a minute, so a $1 number at $1 a minute loses to a $12 one at a few cents. A type without a monthly or inbound
// price is not compared. A tie goes to the easier requirements: their score, the lowest first (+3 for a step the
// business does in the app: a letter of intent, a traffic forecast: `SOFT`; +30 for toll-free and +5 for shared cost;
// +0/1/10/20 for no requirements / anything from any country / something from inside the country / an address in the
// number's area; +1 per document to upload), then the order of COVERAGE_NUMBER_TYPES. The winner decides the tier: no
// requirements `instant`, else `documents`; only hard steps (or no voice type): `foreign`. The countries bought by area
// code (NUMBER_BUY_COUNTRIES: the US, Canada, Puerto Rico) always have local as their row's type (the area-code flow);
// their other types a business can order by itself are priced too and listed in `others` (LIN-963: one without
// requirements, `instant`, is bought at once there, without an area code). Every type that is not the row's own, priced,
// goes into `others`, cheapest first, `instant` or `documents` by its requirements. Stock does not decide
// anything: whether the carrier had numbers of the type in stock is kept as information (`inStockAtRead`), with the
// stock's price. Out of stock, the price is the carrier's monthly price of the type from its price list
// (pricing/cost_codes, the same list the carrier's portal shows under My Pricing); none there: null (then not sold).
// Germany is always `held` local (numbers in the operator's name, apps/api/src/number-buy.ts). The excluded countries
// and NO_NUMBER_COUNTRIES are `foreign` without asking the carrier.
//
// Per country with numbers also the carrier's price a minute of an inbound call to the type, from the same price list
// (the highest of its variants: from a landline, from a mobile, ...); none there: null.
//
// Requests go one at a time, about two a second; 429 and 5xx answers are tried again with backoff. Writes nothing when
// an answer still fails after that, or when the result shrinks much against the current file (a broken answer is far
// likelier than the carrier leaving a fifth of its countries). Writes nothing either when no country changed, so the
// file's date stays. Prints a short summary, and writes it to the file in $COUNTRY_COVERAGE_SUMMARY when set (the PR).
import {
  COMPARE_MINUTES,
  COVERAGE_COUNTRIES,
  COVERAGE_NUMBER_TYPES,
  COVERAGE_TIERS,
  type CountryCoverageRow,
  type CoverageOption,
  type CoverageNumberType,
  type CoverageTier,
  coverageOf,
  EXCLUDED_COUNTRIES,
  NUMBER_BUY_COUNTRIES,
} from '@linedesk/actions'
import { z } from 'zod'

const API = 'https://api.telnyx.com/v2'
/** Sign-up there is by invitation, and we sell no numbers there (VoIP rules), whatever the carrier has. */
const NO_NUMBER_COUNTRIES = ['CN', 'IN']
const HELD_COUNTRY = 'DE'
/** Germany's price when the carrier has none: the price of the 06221 numbers. */
const HELD_FALLBACK = { monthlyCents: 100, upfrontCents: 100 }
/** How much the result may shrink against the current file before the update refuses. */
const MAX_DROP = { withNumbers: 0.2, countries: 0.1 }
const REQUEST_GAP_MS = 500
const TRIES = 5

/** A requirement that asks for something from inside the country (an address, an ID, a registration there). */
const LOCAL =
  /Within the Country|\(National\)|Address \(National\)|^Local |\(Local\)|issued in country|issued by country|In-Country| — |Address in Germany|Spanish|Brazilian|Cartão|RUT|Belgian|Italian|Italy|Portuguese|French|Polish|South African|Kuwaiti|Japan Proof|Guatemala|India|Indonesian|Company PAN|GST|Dutch|Serbia|Hong Kong|Supplemental Address/i
/** A step a business cannot do in the app by itself (a video check, a signed form of the carrier, a lawyer's paper). */
const HARD =
  /Onfido|Power of Attorney|\bLOA\b|Service Agreement|Tripartite|Registration Form|Board Resolution|Memorandum|Holding ID|Outbound Script/
/** A step a business does in the app: a letter of intent it signs there, a traffic forecast it types. */
const SOFT = /Letter of Intent|Traffic Forecast/
const CLASS_SCORE = { none: 0, world: 1, local: 10, geo: 20 } as const
const TYPE_SCORE: Partial<Record<CoverageNumberType, number>> = { toll_free: 30, shared_cost: 5 }
/** The price list's groups of a minute of an inbound call, per type. */
const INBOUND_GROUP: Record<string, CoverageNumberType> = {
  'local-orig': 'local',
  'national-orig': 'national',
  'mobile-orig': 'mobile',
  'sharedcost-orig': 'shared_cost',
  'tf-orig': 'toll_free',
}
/** The price list's groups of a number's monthly price, per type. */
const MONTHLY_GROUP: Record<string, CoverageNumberType> = {
  'local-mrc': 'local',
  'national-mrc': 'national',
  'mobile-mrc': 'mobile',
  'sharedcost-mrc': 'shared_cost',
  'tf-mrc': 'toll_free',
}
/** US local numbers: one code without a country (inbound minute of a US number). */
const US_LOCAL_INBOUND = 'DID-RATE0-USAGE'

const typeInfo = z.object({ features: z.array(z.string()).optional() }).loose()
const coverageSchema = z.object({
  data: z.record(
    z.string(),
    z
      .object({
        code: z.string().regex(/^[A-Z]{2}$/),
        numbers: z.boolean(),
        phone_number_type: z.array(z.string()),
        local: typeInfo.optional(),
        national: typeInfo.optional(),
        mobile: typeInfo.optional(),
        shared_cost: typeInfo.optional(),
        toll_free: typeInfo.optional(),
      })
      .loose(),
  ),
})
const requirementTypeSchema = z.object({ name: z.string(), type: z.string() }).loose()
const requirementsSchema = z.object({
  data: z.array(z.object({ requirement_types: z.array(requirementTypeSchema) }).loose()),
})
const numbersSchema = z.object({
  data: z.array(
    z
      .object({
        cost_information: z
          .object({
            monthly_cost: z.union([z.string(), z.number()]),
            upfront_cost: z.union([z.string(), z.number()]).nullish(),
            currency: z.string(),
          })
          .loose()
          .nullish(),
      })
      .loose(),
  ),
})
const costCodesSchema = z.object({
  cost_codes: z.record(
    z.string(),
    z
      .object({
        amount: z.union([z.string(), z.number()]),
        currency: z.string(),
        meta_data: z.object({ group: z.string().optional(), country_iso: z.string().optional() }).loose(),
      })
      .loose(),
  ),
})

export type CarrierCountry = z.infer<typeof coverageSchema>['data'][string]
export type Stock = { monthly: string | number; upfront: string | number | null | undefined; currency: string } | null
/** GET of an API path (with its query), answered with the parsed JSON. */
export type Get = (path: string) => Promise<unknown>
/** A country's prices from the carrier's price list, per type: a month of a number (US cents) and a minute of an
 *  inbound call (thousandths of a US cent). A type the list has no price for is missing. */
export type CountryPricing = {
  monthlyCents: Partial<Record<CoverageNumberType, number>>
  inboundMilliCents: Partial<Record<CoverageNumberType, number>>
}
export type Pricing = (code: string) => CountryPricing

/** What a type's ordering requirements ask of a business, and its score (lower: easier). */
export type TypeRequirements = {
  type: CoverageNumberType
  /** none: no requirements; world: things from any country; local: something from inside it; geo: an address in the
   *  number's area. */
  kind: keyof typeof CLASS_SCORE
  requirements: number
  documents: number
  hard: boolean
  soft: boolean
  score: number
}

/** The carrier's price list (GET pricing/cost_codes?currency=USD) as prices per country and type. Variants of one price
 *  (an inbound minute from a landline, from a mobile, ...) count with the highest. */
export function pricingFromCostCodes(answer: unknown): Pricing {
  const byCountry = new Map<string, CountryPricing>()
  const of = (code: string) => {
    const known = byCountry.get(code)
    if (known) return known
    const p: CountryPricing = { monthlyCents: {}, inboundMilliCents: {} }
    byCountry.set(code, p)
    return p
  }
  const higher = (prices: Partial<Record<CoverageNumberType, number>>, type: CoverageNumberType, value: number) => {
    prices[type] = Math.max(prices[type] ?? 0, value)
  }
  for (const [name, entry] of Object.entries(costCodesSchema.parse(answer).cost_codes)) {
    const group = entry.meta_data.group ?? ''
    const country = name === US_LOCAL_INBOUND ? 'US' : entry.meta_data.country_iso
    if (!country || !/^[A-Z]{2}$/.test(country)) continue
    const inbound = name === US_LOCAL_INBOUND ? 'local' : INBOUND_GROUP[group]
    if (inbound) higher(of(country).inboundMilliCents, inbound, toMilliCents(entry.amount, entry.currency))
    const monthly = MONTHLY_GROUP[group]
    if (monthly) higher(of(country).monthlyCents, monthly, toUsCents(entry.amount, entry.currency))
  }
  return code => byCountry.get(code) ?? { monthlyCents: {}, inboundMilliCents: {} }
}

/** The inbound price a minute of a type, in thousandths of a US cent ($0.0032 → 320); null when the list has none. */
export const inboundMilliCents = (prices: CountryPricing, type: CoverageNumberType = 'local'): number | null =>
  prices.inboundMilliCents[type] ?? null

/** The monthly price of a type, in US cents; null when the list has none. */
export const listMonthlyCents = (prices: CountryPricing, type: CoverageNumberType): number | null =>
  prices.monthlyCents[type] ?? null

/** A carrier price a minute (dollars) in thousandths of a US cent, rounded. Another currency is an error. */
export function toMilliCents(amount: string | number, currency: string): number {
  if (currency.toUpperCase() !== 'USD') throw new Error(`price in ${currency}, not USD`)
  const milli = Number(amount) * 100_000
  if (!Number.isFinite(milli) || milli < 0) throw new Error(`not a price: ${amount}`)
  return Math.round(Number(milli.toFixed(6)))
}

/** A carrier price (dollars, as a string or number) in US cents, rounded. Another currency is an error. */
export function toUsCents(amount: string | number, currency: string): number {
  if (currency.toUpperCase() !== 'USD') throw new Error(`price in ${currency}, not USD`)
  const cents = Number(amount) * 100
  if (!Number.isFinite(cents) || cents < 0) throw new Error(`not a price: ${amount}`)
  return Math.round(Number(cents.toFixed(6)))
}

/** The number types of a country to ask for, in the order of COVERAGE_NUMBER_TYPES: offered with voice. */
export function voiceTypes(country: CarrierCountry): CoverageNumberType[] {
  if (!country.numbers) return []
  return COVERAGE_NUMBER_TYPES.filter(
    type => country.phone_number_type.includes(type) && (country[type]?.features ?? []).includes('voice'),
  )
}

/** What the ordering requirements of a type ask (the last requirement of the answer), with its score. */
export function requirementsOf(type: CoverageNumberType, answer: unknown): TypeRequirements {
  const names = requirementsSchema.parse(answer).data.at(-1)?.requirement_types ?? []
  const kind = !names.length
    ? 'none'
    : names.some(r => r.name.includes('Geographic'))
      ? 'geo'
      : names.some(r => LOCAL.test(r.name))
        ? 'local'
        : 'world'
  const hard = names.some(r => HARD.test(r.name))
  const soft = names.some(r => SOFT.test(r.name))
  const documents = names.filter(r => r.type === 'document' && !r.name.includes('Letter of Intent')).length
  const score = (hard ? 100 : 0) + (soft ? 3 : 0) + (TYPE_SCORE[type] ?? 0) + CLASS_SCORE[kind] + documents
  return { type, kind, requirements: names.length, documents, hard, soft, score }
}

/** The easiest type: the lowest score, a tie by the order of COVERAGE_NUMBER_TYPES. */
export function easiest(options: TypeRequirements[]): TypeRequirements | null {
  const order = (o: TypeRequirements) => COVERAGE_NUMBER_TYPES.indexOf(o.type)
  return [...options].sort((a, b) => a.score - b.score || order(a) - order(b))[0] ?? null
}

/** What a month with a type costs a business, in US cents: the number plus COMPARE_MINUTES minutes coming in. */
export const monthCostCents = (monthlyCents: number, inboundMilliCentsPerMin: number): number =>
  monthlyCents + (inboundMilliCentsPerMin * COMPARE_MINUTES) / 1000

export type PricedType = { type: TypeRequirements; monthlyCents: number; inboundMilliCents: number }

/** The cheapest type by monthCostCents; a tie by the easier requirements (easiest). */
export function cheapest(options: PricedType[]): PricedType | null {
  const cost = (o: PricedType) => monthCostCents(o.monthlyCents, o.inboundMilliCents)
  const order = (o: PricedType) => COVERAGE_NUMBER_TYPES.indexOf(o.type.type)
  return [...options].sort((a, b) => cost(a) - cost(b) || a.type.score - b.type.score || order(a) - order(b))[0] ?? null
}

/** The first number's prices of an available-numbers answer; null when none is in stock. */
export function stockOf(answer: unknown): Stock {
  const first = numbersSchema.parse(answer).data[0]
  if (!first) return null
  const cost = first.cost_information
  if (!cost) throw new Error('a number in stock without cost_information')
  return { monthly: cost.monthly_cost, upfront: cost.upfront_cost, currency: cost.currency }
}

/** The prices of a type: the stock's when in stock, else the list price (ordered at the monthly price). */
function pricesOf(stock: Stock, listCents: number | null) {
  if (!stock) return { monthlyCents: listCents, upfrontCents: listCents }
  return {
    monthlyCents: toUsCents(stock.monthly, stock.currency),
    upfrontCents: toUsCents(stock.upfront ?? stock.monthly, stock.currency),
  }
}

const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')

const filterOf = (code: string, type: CoverageNumberType) => ({
  'filter[country_code]': code,
  'filter[phone_number_type]': type,
})

/** Whether the carrier has numbers of the type in stock, with the first one's prices. An answer of 400/404/422 (a type
 *  the carrier lists but does not search): not in stock. */
async function stockFor(get: Get, code: string, type: CoverageNumberType): Promise<Stock> {
  const path = `available_phone_numbers?${query({ ...filterOf(code, type), 'filter[limit]': '1', 'filter[features][]': 'voice' })}`
  try {
    return stockOf(await get(path))
  } catch (error) {
    if (/HTTP (400|404|422)$/.test((error as Error).message)) return null
    throw error
  }
}

/** The row of one country: the cheapest voice type a business can order by itself, with its stock and prices. */
async function countryRow(get: Get, pricing: Pricing, country: CarrierCountry): Promise<CountryCoverageRow> {
  const code = country.code
  if (code in EXCLUDED_COUNTRIES || NO_NUMBER_COUNTRIES.includes(code)) return { tier: 'foreign' }
  const types = voiceTypes(country)
  if (code === HELD_COUNTRY) {
    const type = 'local'
    const stock = types.includes(type) ? await stockFor(get, code, type) : null
    const prices = pricing(code)
    const listed = pricesOf(stock, listMonthlyCents(prices, type))
    return {
      tier: 'held',
      numberType: type,
      monthlyCents: listed.monthlyCents ?? HELD_FALLBACK.monthlyCents,
      upfrontCents: listed.upfrontCents ?? HELD_FALLBACK.upfrontCents,
      requirements: 0,
      inStockAtRead: stock !== null,
      inboundMilliCentsPerMin: inboundMilliCents(prices, type),
    }
  }
  const options: TypeRequirements[] = []
  for (const type of types)
    options.push(
      requirementsOf(
        type,
        await get(`requirements?${query({ ...filterOf(code, type), 'filter[action]': 'ordering' })}`),
      ),
    )
  // The US, Canada and Puerto Rico buy by area code, which is always a local number (number-purchases.ts): local is
  // their row's type; their other types only go into `others` (LIN-963).
  const byAreaCode = (NUMBER_BUY_COUNTRIES as readonly string[]).includes(code)
  const sellable = options.filter(o => !o.hard)
  const candidates = byAreaCode ? sellable.filter(o => o.type === 'local') : sellable
  if (!candidates.length) return { tier: 'foreign' }
  const prices = pricing(code)
  const looked = new Map<CoverageNumberType, Stock>()
  const priced: PricedType[] = []
  for (const option of sellable) {
    const stock = await stockFor(get, code, option.type)
    looked.set(option.type, stock)
    const { monthlyCents } = pricesOf(stock, listMonthlyCents(prices, option.type))
    const inbound = inboundMilliCents(prices, option.type)
    if (monthlyCents !== null && inbound !== null)
      priced.push({ type: option, monthlyCents, inboundMilliCents: inbound })
  }
  // None with both prices: the easiest, without a price (not sold until the carrier publishes one).
  const best =
    cheapest(priced.filter(p => candidates.includes(p.type)))?.type ?? (easiest(candidates) as TypeRequirements)
  const stock = looked.get(best.type) ?? null
  const others = othersOf(priced, best, looked)
  return {
    tier: best.kind === 'none' ? 'instant' : 'documents',
    numberType: best.type,
    ...pricesOf(stock, listMonthlyCents(prices, best.type)),
    requirements: best.requirements,
    inStockAtRead: stock !== null,
    inboundMilliCentsPerMin: inboundMilliCents(prices, best.type),
    ...(others.length ? { others } : {}),
  }
}

/** The priced types other than the one picked, cheapest first: the phone step offers them too. */
function othersOf(
  priced: PricedType[],
  best: TypeRequirements,
  looked: Map<CoverageNumberType, Stock>,
): CoverageOption[] {
  const rest = priced.filter(p => p.type.type !== best.type)
  const sorted: PricedType[] = []
  while (rest.length) {
    const next = cheapest(rest)!
    sorted.push(next)
    rest.splice(rest.indexOf(next), 1)
  }
  return sorted.map(p => ({
    numberType: p.type.type,
    tier: p.type.kind === 'none' ? 'instant' : 'documents',
    monthlyCents: p.monthlyCents,
    inboundMilliCentsPerMin: p.inboundMilliCents,
    inStockAtRead: looked.get(p.type.type) != null,
  }))
}

/** Every country of the carrier's coverage with its row, by code. */
export async function buildCoverage(get: Get, pricing: Pricing): Promise<Record<string, CountryCoverageRow>> {
  const countries = Object.values(coverageSchema.parse(await get('country_coverage')).data)
  const rows: Record<string, CountryCoverageRow> = {}
  for (const country of countries) {
    try {
      rows[country.code] = await countryRow(get, pricing, country)
    } catch (error) {
      throw new Error(`${country.code}: ${(error as Error).message}`)
    }
  }
  return rows
}

function rowLine(code: string, row: CountryCoverageRow): string {
  if (row.tier === 'foreign') return `  ${code}: { tier: 'foreign' },`
  const { tier, numberType, monthlyCents, upfrontCents, requirements, inStockAtRead, inboundMilliCentsPerMin } = row
  const others = row.others?.length
    ? `, others: [${row.others.map(o => `{ numberType: '${o.numberType}', tier: '${o.tier}', monthlyCents: ${o.monthlyCents}, inboundMilliCentsPerMin: ${o.inboundMilliCentsPerMin}, inStockAtRead: ${o.inStockAtRead} }`).join(', ')}]`
    : ''
  return `  ${code}: { tier: '${tier}', numberType: '${numberType}', monthlyCents: ${monthlyCents}, upfrontCents: ${upfrontCents}, requirements: ${requirements}, inStockAtRead: ${inStockAtRead}, inboundMilliCentsPerMin: ${inboundMilliCentsPerMin}${others} },`
}

/** The text of country-coverage.data.ts: rows sorted by code, read on `readAt` (YYYY-MM-DD). */
export function renderDataFile(rows: Record<string, CountryCoverageRow>, readAt: string): string {
  const lines = Object.keys(rows)
    .sort()
    .map(code => rowLine(code, rows[code]!))
  // i18n-ignore: the header of a generated source file
  return `// Generated by apps/api/scripts/country-coverage-update.ts from the carrier's (Telnyx's) country coverage, number
// requirements and list prices. Do not edit by hand: change EXCLUDED_COUNTRIES / INVITE_COUNTRIES in
// country-coverage.ts, or run the script again. Read ${readAt}.
import type { CountryCoverageRow } from './country-coverage.ts'

export const COVERAGE_READ_AT = '${readAt}'

/** Per country (ISO 3166-1 alpha-2): what Linedesk Cloud can offer there, before the hand-kept lists apply. */
export const COVERAGE_DATA: Readonly<Record<string, CountryCoverageRow>> = {
${lines.join('\n')}
}
`
}

const withNumbers = (rows: Record<string, CountryCoverageRow>) =>
  Object.values(rows).filter(row => row.tier !== 'foreign').length

/** Why the new rows look broken against the old ones (they shrink too much), or null when they look fine. */
export function shrinkProblem(
  before: Record<string, CountryCoverageRow>,
  after: Record<string, CountryCoverageRow>,
): string | null {
  const [oldNumbers, newNumbers] = [withNumbers(before), withNumbers(after)]
  const [oldAll, newAll] = [Object.keys(before).length, Object.keys(after).length]
  if (newNumbers < oldNumbers * (1 - MAX_DROP.withNumbers))
    return `countries with numbers would drop from ${oldNumbers} to ${newNumbers} (more than ${MAX_DROP.withNumbers * 100} %)`
  if (newAll < oldAll * (1 - MAX_DROP.countries))
    return `countries would drop from ${oldAll} to ${newAll} (more than ${MAX_DROP.countries * 100} %)`
  return null
}

const inboundText = (milliCents: number | null) =>
  milliCents === null ? 'unknown' : `$${(milliCents / 100_000).toFixed(4)}/min`

const monthlyText = (cents: number | null) => (cents === null ? 'price unknown' : `$${(cents / 100).toFixed(2)}/mo`)

// i18n-ignore: the generator's summary for the operator's console and PR, not UI
const describeRow = (row: CountryCoverageRow | undefined) =>
  !row
    ? 'missing'
    : row.tier === 'foreign'
      ? 'foreign'
      : `${row.tier} ${row.numberType} ${monthlyText(row.monthlyCents)}, ${row.requirements} requirements, ${row.inStockAtRead ? 'in stock' : 'out of stock'}, inbound ${inboundText(row.inboundMilliCentsPerMin)}${row.others?.length ? `; also ${row.others.map(o => `${o.numberType} ${monthlyText(o.monthlyCents)} ${inboundText(o.inboundMilliCentsPerMin)}`).join(', ')}` : ''}`

/** One line per country whose row changed ("XX: before → after"), in code order. */
export function changes(before: Record<string, CountryCoverageRow>, after: Record<string, CountryCoverageRow>) {
  const line = (code: string, row: CountryCoverageRow | undefined) => (row ? rowLine(code, row) : '')
  const codes = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
  return codes
    .filter(code => line(code, before[code]) !== line(code, after[code]))
    .map(code => `${code}: ${describeRow(before[code])} → ${describeRow(after[code])}`)
}

/** The summary: countries per tier (with how many are out of stock or without a price), then the changed countries. */
export function summary(before: Record<string, CountryCoverageRow>, after: Record<string, CountryCoverageRow>) {
  const rows = Object.values(after)
  const count = (tier: CoverageTier) => rows.filter(row => row.tier === tier).length
  const sold = rows.filter(row => row.tier !== 'foreign')
  const outOfStock = sold.filter(row => !row.inStockAtRead).length
  const noPrice = sold.filter(row => row.monthlyCents === null).length
  const noInbound = sold.filter(row => row.inboundMilliCentsPerMin === null).length
  const changed = changes(before, after)
  return [
    `Countries: ${rows.length} (${COVERAGE_TIERS.map(tier => `${tier} ${count(tier)}`).join(', ')}).`,
    `With numbers: ${sold.length}; out of stock at read ${outOfStock}, no monthly price ${noPrice}, no inbound price ${noInbound}.`,
    changed.length ? `Changed (${changed.length}):` : 'No country changed.',
    ...changed.map(line => `- ${line}`),
  ].join('\n')
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Seconds of a Retry-After header (a number or an HTTP date) in ms, or null. */
function retryAfterMs(header: string | null): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const at = Date.parse(header)
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now())
}

/** One try of a GET: the JSON, or how long to wait before the next try (null: an answer not worth trying again). */
async function tryGet(
  fetchFn: typeof fetch,
  url: string,
  headers: Record<string, string>,
  backoffMs: number,
): Promise<{ json: unknown } | { retryInMs: number; error: string } | { error: string }> {
  let response: Response
  try {
    response = await fetchFn(url, {
      headers: { ...headers, accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    })
  } catch (error) {
    return { retryInMs: backoffMs, error: (error as Error).message }
  }
  if (response.ok) return { json: await response.json() }
  const error = `HTTP ${response.status}`
  if (response.status !== 429 && response.status < 500) return { error }
  return { retryInMs: retryAfterMs(response.headers.get('retry-after')) ?? backoffMs, error }
}

/** A GET of `url`: one request at a time, `gapMs` apart; 429, 5xx and network errors tried again. */
function pacedGet(fetchFn: typeof fetch, gapMs: number, headers: Record<string, string>) {
  let last = 0
  return async (url: string): Promise<unknown> => {
    for (let attempt = 1; ; attempt++) {
      await sleep(Math.max(0, last + gapMs - Date.now()))
      last = Date.now()
      const result = await tryGet(fetchFn, url, headers, gapMs * 2 ** attempt)
      if ('json' in result) return result.json
      if (!('retryInMs' in result) || attempt >= TRIES) throw new Error(`GET ${url}: ${result.error}`)
      await sleep(result.retryInMs)
    }
  }
}

/** A GET on the Telnyx API: one request at a time, `gapMs` apart; 429, 5xx and network errors tried again. */
export function telnyxGet(key: string, fetchFn: typeof fetch = fetch, gapMs = REQUEST_GAP_MS): Get {
  const get = pacedGet(fetchFn, gapMs, { authorization: `Bearer ${key}` })
  return path => get(`${API}/${path}`)
}

/** The rows the coverage module has now (live or the static file), without what the hand-kept lists add. */
export const currentRows = (): Record<string, CountryCoverageRow> =>
  Object.fromEntries(
    COVERAGE_COUNTRIES.map(code => {
      const {
        country: _country,
        excluded: _excluded,
        signup: _signup,
        ownCarrierHint: _hint,
        ...row
      } = coverageOf(code)
      return [code, row as CountryCoverageRow]
    }),
  )
