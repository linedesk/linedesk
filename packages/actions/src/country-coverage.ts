// Where Linedesk Cloud sells, and what a business there gets as its phone number (global rollout, 2026-12-04).
// One list for sign-up, the Business step, the phone setup, billing, the setup agent and the website's /countries page.
//
// Four kinds of country (`tier`):
// - `instant`: the carrier sells numbers there without documents (the US, Canada, Puerto Rico, ...): bought at once.
// - `documents`: the carrier activates a number only after it checked the business (a requirement group with the
//   business's details and documents, made per workspace, country and number type; numberRequest.*). Onboarding
//   finishes without it; the number follows after the carrier's review, and an approved group buys more numbers
//   without a new review.
// - `held`: numbers held in the install's own name with one requirement group of the operator (Germany: 06221,
//   apps/api/src/number-buy.ts). The business hands in nothing.
// - `foreign`: the carrier has no number there (or none in stock): the business takes a number of another country
//   (by default a US one) and forwards its line to it.
// On top, two hand-kept lists: EXCLUDED_COUNTRIES (never sold: sanctions, no businesses) and INVITE_COUNTRIES (sold,
// but sign-up only for invited addresses until an admin opens the country: targeted sanctions, FATF grey list, high
// fraud risk, phone rules). Every other country is open to everyone by default; an admin can still set any country to
// invited or off (signup-access.ts).
//
// Prices: numbers are passed on at the carrier's list price, 1:1 (Janik, 2026-12-04): `monthlyCents` a month. The
// plan includes the first number of a workspace when it costs at most the billing rule `includedNumberMaxCents`; a
// dearer one is paid in full, and a business can always pick a cheaper number of another country instead.
import { BILLING_DEFAULTS } from '@linedesk/db/types'
import { COVERAGE_DATA, COVERAGE_READ_AT } from './country-coverage.data.ts'

export { COVERAGE_READ_AT }

/** The inbound minutes a month that decide which number type of a country is cheaper (Janik, 2026-12-04: more than
 *  the plan's 50, not very many): a type cheap a month but dear a minute loses to one that is cheaper in use. */
export const COMPARE_MINUTES = 200

export const COVERAGE_TIERS = ['instant', 'documents', 'held', 'foreign'] as const
export type CoverageTier = (typeof COVERAGE_TIERS)[number]
/** The carrier's number types a country's row may name, in the order the update prefers them on a tie. */
export const COVERAGE_NUMBER_TYPES = ['local', 'national', 'mobile', 'shared_cost', 'toll_free'] as const
export type CoverageNumberType = (typeof COVERAGE_NUMBER_TYPES)[number]

/** Another number type of a country that a business can order by itself, with its prices (CountryCoverageRow.others). */
export type CoverageOption = {
  numberType: CoverageNumberType
  /** `instant`: bought at once; `documents`: after the carrier checked the business. */
  tier: 'instant' | 'documents'
  monthlyCents: number
  inboundMilliCentsPerMin: number
  inStockAtRead: boolean
}

/** A country as the carrier data has it. */
export type CountryCoverageRow =
  | { tier: 'foreign' }
  | {
      tier: 'instant' | 'documents' | 'held'
      /** The number type sold there: the cheapest one a business can order by itself (apps/api/src/country-coverage-build.ts). */
      numberType: CoverageNumberType
      /** The carrier's list price a month, in US cents; null where the carrier publishes none (then not sold). */
      monthlyCents: number | null
      /** The carrier's price when the number is ordered (usually the first month), in US cents; null: unknown. */
      upfrontCents: number | null
      /** How many requirements the carrier lists for an order (0: none). */
      requirements: number
      /** Whether the carrier had numbers of the type in stock when the data was read. Only information: the phone
       *  step asks for stock live (numberStock.get), never this. */
      inStockAtRead: boolean
      /** The carrier's list price a minute of an inbound call to the type (toll-free: its toll-free price), in
       *  thousandths of a US cent ($0.0032 = 320); null where the carrier publishes none (then not sold). */
      inboundMilliCentsPerMin: number | null
      /** The country's other types a business can order by itself, cheapest first (COMPARE_MINUTES): the phone step
       *  lists them next to the row's own type, with where one becomes cheaper than another. */
      others?: CoverageOption[]
    }

/** Never sold, whatever an admin sets: the reason is for operators and the website (English, not shown in the app). */
// i18n-ignore: reasons for operators and the code's readers, never shown in the app
export const EXCLUDED_COUNTRIES: Readonly<Record<string, string>> = {
  AF: 'UN sanctions on the Taliban; no working banking',
  BY: 'EU sanctions (Regulation 765/2006)',
  CF: 'UN and EU sanctions',
  CU: 'US embargo (our carrier and payment provider are US companies)',
  HT: 'UN sanctions',
  IR: 'EU, US and UN sanctions',
  KP: 'EU, US and UN sanctions',
  LY: 'UN and EU sanctions',
  ML: 'EU sanctions',
  MM: 'EU and US sanctions; FATF black list',
  RU: 'EU sanctions (Regulation 833/2014)',
  SD: 'UN and EU sanctions',
  SO: 'UN and EU sanctions',
  SS: 'UN and EU sanctions',
  SY: 'sanctions; banks and carriers still refuse',
  VE: 'US and EU sanctions on the state; payments unreliable',
  YE: 'UN and EU sanctions',
  AQ: 'no businesses',
  BV: 'no businesses',
  GS: 'no businesses',
  HM: 'no businesses',
  IO: 'no businesses',
  TF: 'no businesses',
  UM: 'no businesses',
}

/** Sold, but sign-up only by invitation until an admin opens the country (Server admin › Sign-up countries). */
// i18n-ignore: reasons for operators and the code's readers, never shown in the app
export const INVITE_COUNTRIES: Readonly<Record<string, string>> = {
  BF: 'armed conflict',
  BI: 'EU targeted sanctions',
  CD: 'UN arms embargo; FATF grey list',
  CN: 'numbers need a Chinese licence; data export rules',
  ER: 'high risk',
  GN: 'EU targeted sanctions',
  GW: 'UN targeted sanctions',
  IN: 'VoIP rules and data localisation',
  IQ: 'targeted sanctions',
  LB: 'targeted sanctions; FATF grey list',
  NE: 'EU sanctions framework',
  NG: 'high fraud risk',
  NI: 'targeted US and EU sanctions',
  PK: 'high fraud risk',
  ZW: 'EU arms embargo; targeted sanctions',
}

/** A country's coverage on Linedesk Cloud. `signup`: who may sign up there by default. `ownCarrierHint`: how loudly
 *  the app points to connecting the business's own carrier account (Twilio or Telnyx, apps/api/src/workspace-carrier.ts),
 *  which may have numbers there that we don't offer: `suggest` (a second option next to the number from another
 *  country) where we sell no number of the country, else `offer` (a quiet note). From the data alone; with the
 *  install's buy offers and live stock: ownCarrierHint in number-buy.ts. */
export type CountryCoverage = CountryCoverageRow & {
  country: string
  excluded: boolean
  signup: 'open' | 'invited' | 'off'
  ownCarrierHint: 'offer' | 'suggest'
}

/** Every country in the data, in code order. */
export const COVERAGE_COUNTRIES: readonly string[] = Object.keys(COVERAGE_DATA).sort()

/**
 * The carrier data as the install read it last (the nightly refresh, apps/api/src/country-coverage-refresh.ts), or
 * null: then the file generated into the code (COVERAGE_DATA) counts. The API sets it from its database, the web app
 * from GET /v1/countries, so prices and number types follow the carrier without a release.
 */
let live: { rows: Readonly<Record<string, CountryCoverageRow>>; readAt: string } | null = null

/** Use these rows instead of the generated file (null: back to the file). A country the rows lack keeps the file's row. */
export function setLiveCoverage(rows: Readonly<Record<string, CountryCoverageRow>> | null, readAt?: string) {
  live = rows ? { rows, readAt: readAt ?? COVERAGE_READ_AT } : null
}

/** When the carrier data in use was read (YYYY-MM-DD or an ISO time). */
export const coverageReadAt = (): string => live?.readAt ?? COVERAGE_READ_AT

/** The coverage of `country` (any case). A code the data lacks is `foreign`, open. */
export function coverageOf(country: string): CountryCoverage {
  const code = country.trim().toUpperCase()
  const row = live?.rows[code] ?? COVERAGE_DATA[code] ?? { tier: 'foreign' as const }
  const excluded = code in EXCLUDED_COUNTRIES
  return {
    ...row,
    country: code,
    excluded,
    signup: excluded ? 'off' : code in INVITE_COUNTRIES ? 'invited' : 'open',
    ownCarrierHint:
      row.tier === 'foreign' || row.monthlyCents === null || row.inboundMilliCentsPerMin === null ? 'suggest' : 'offer',
  }
}

/** Whether Linedesk Cloud sells in `country` at all (not on the excluded list). */
export const isSellableCountry = (country: string) => !(country.trim().toUpperCase() in EXCLUDED_COUNTRIES)

/** Every country Linedesk Cloud can sell in (not excluded), in code order. */
export const SELLABLE_COUNTRIES: readonly string[] = COVERAGE_COUNTRIES.filter(isSellableCountry)

/** The countries with numbers of a tier, sellable only. */
export const countriesOfTier = (tier: CoverageTier): string[] =>
  SELLABLE_COUNTRIES.filter(c => coverageOf(c).tier === tier)

/** The country whose number a `foreign` business takes by default: numbers at once, without documents. */
export const FOREIGN_NUMBER_DEFAULT_COUNTRY = 'US'

/** The default of the billing rule `includedNumberMaxCents`: the first number is included up to this price a month. */
export const INCLUDED_NUMBER_MAX_CENTS_DEFAULT = BILLING_DEFAULTS.includedNumberMaxCents

/**
 * The least a number a business pays for costs a month, in cents (Janik, 2026-12-04): a number not included in the
 * plan costs its carrier price, but at least this, so the prices read alike and keep a small margin; above it the
 * carrier price is passed on 1:1.
 */
export const NUMBER_MIN_CENTS = 300

/** What a business pays a month for a number whose carrier price is `carrierCents`: at least NUMBER_MIN_CENTS. */
export const billedNumberCents = (carrierCents: number): number => Math.max(NUMBER_MIN_CENTS, carrierCents)

/** A number type's prices in a country (coverageOptionOf): a month in US cents, a minute inbound in thousandths of a cent. */
export type CoveragePrices = { monthlyCents: number | null; inboundMilliCentsPerMin: number | null }

/**
 * The prices of the number type `numberType` in `country`: the row's own type (default: the country's, also when no
 * type is given), else one of its `others`. Null where the country sells no number, or not of that type.
 */
export function coverageOptionOf(country: string, numberType?: CoverageNumberType | null): CoveragePrices | null {
  const c = coverageOf(country)
  if (c.tier === 'foreign') return null
  if (!numberType || numberType === c.numberType)
    return { monthlyCents: c.monthlyCents, inboundMilliCentsPerMin: c.inboundMilliCentsPerMin }
  const other = c.others?.find(o => o.numberType === numberType)
  return other ? { monthlyCents: other.monthlyCents, inboundMilliCentsPerMin: other.inboundMilliCentsPerMin } : null
}

/** The carrier's monthly price of a number in `country` (of `numberType`, default the country's), in cents; null where none can be bought. */
export const numberMonthlyCents = (country: string, numberType?: CoverageNumberType | null): number | null =>
  coverageOptionOf(country, numberType)?.monthlyCents ?? null

/**
 * The carrier's price a minute of an inbound call to a number in `country` (of `numberType`, default the country's),
 * in thousandths of a cent; null where unknown.
 */
export const inboundMilliCentsPerMin = (country: string, numberType?: CoverageNumberType | null): number | null =>
  coverageOptionOf(country, numberType)?.inboundMilliCentsPerMin ?? null

/** The carrier's inbound price a minute that the plan's minute price covers, in thousandths of a cent (1¢). */
export const INBOUND_INCLUDED_MILLICENTS_PER_MIN = 1000

/** What a business pays for one number type of a country: the monthly price and the inbound surcharge a minute. */
export type CoverageCharge = { monthlyCents: number; surchargeMilliCents: number }

/**
 * What a business pays in a country, per number type it can order (the row's own type and its `others`); empty when
 * no number is sold there. Only this counts as a price change of the carrier data: stock, requirements and the
 * carrier's upfront price are information and never wait for an admin's approval.
 */
export function coverageCharges(
  row: CountryCoverageRow | null | undefined,
  includedMilliCents = INBOUND_INCLUDED_MILLICENTS_PER_MIN,
): Partial<Record<CoverageNumberType, CoverageCharge>> {
  if (!row || row.tier === 'foreign' || row.monthlyCents === null || row.inboundMilliCentsPerMin === null) return {}
  const charge = (monthlyCents: number, inbound: number) => ({
    monthlyCents,
    surchargeMilliCents: Math.max(0, inbound - includedMilliCents),
  })
  const charges: Partial<Record<CoverageNumberType, CoverageCharge>> = {}
  for (const other of row.others ?? [])
    charges[other.numberType] = charge(other.monthlyCents, other.inboundMilliCentsPerMin)
  charges[row.numberType] = charge(row.monthlyCents, row.inboundMilliCentsPerMin)
  return charges
}

/** The number types whose charge differs between two rows of a country, in COVERAGE_NUMBER_TYPES order. */
export const changedChargeTypes = (
  before: CountryCoverageRow | null | undefined,
  after: CountryCoverageRow | null | undefined,
  includedMilliCents = INBOUND_INCLUDED_MILLICENTS_PER_MIN,
): CoverageNumberType[] => {
  const a = coverageCharges(before, includedMilliCents)
  const b = coverageCharges(after, includedMilliCents)
  return COVERAGE_NUMBER_TYPES.filter(type => JSON.stringify(a[type] ?? null) !== JSON.stringify(b[type] ?? null))
}

/** The surcharge a minute, in micro-dollars, of a carrier inbound price of `milliCents` a minute: its share above 1¢. */
export const surchargeMicrosOf = (milliCents: number | null | undefined): number =>
  Math.max(0, (milliCents ?? 0) - INBOUND_INCLUDED_MILLICENTS_PER_MIN) * 10

/**
 * The carrier surcharge a minute of an inbound call to a number of `country`, in micro-dollars: the share of the
 * carrier's inbound price above 1¢ a minute, passed on 1:1 for every minute, included minutes too (Janik, 2026-12-04;
 * said openly where the number is picked and on the bill). 0 where the price is at most 1¢, unknown, or no number
 * is sold. A number of another country pays its own country's surcharge, not the business's. `numberType`: the
 * number's own type (LIN-958: a toll-free number pays the toll-free price), default the country's.
 */
export const inboundSurchargeMicrosPerMinute = (country: string, numberType?: CoverageNumberType | null): number =>
  surchargeMicrosOf(inboundMilliCentsPerMin(country, numberType))

/** The same surcharge in cents a minute, exactly (fractions of a cent: an inbound price of 1.5¢ → 0.5). */
export const inboundSurchargeCents = (country: string, numberType?: CoverageNumberType | null): number =>
  inboundSurchargeMicrosPerMinute(country, numberType) / 10_000
