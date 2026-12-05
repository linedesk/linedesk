// The number choice of the phone step (Get a new number, LIN-958): every number type of the business's country a
// business can order itself, plus a number of FOREIGN_NUMBER_DEFAULT_COUNTRY to forward to, each with what the business
// pays a month and on top a minute. One table, so the owner sees which number is cheaper below or above how many
// minutes a month (Janik, 2026-12-04).

import {
  billedNumberCents,
  COMPARE_MINUTES,
  type CoverageNumberType,
  coverageOf,
  FOREIGN_NUMBER_DEFAULT_COUNTRY,
  INBOUND_INCLUDED_MILLICENTS_PER_MIN,
} from './country-coverage.ts'

/** A row of the number choice. */
export type NumberChoice = {
  country: string
  numberType: CoverageNumberType
  /** `now`: bought at once; `days`: after the carrier checked the business (a number request), usually 1 to 3 business days. */
  ready: 'now' | 'days'
  /** The row is the number of another country to forward the business's line to (not the business's own country). */
  foreign: boolean
  /** What the business pays a month, in cents: 0 where the plan includes it (`included`). */
  monthlyCents: number
  included: boolean
  /** The carrier surcharge a minute on top of the plan's minute price, in thousandths of a cent (inbound above 1¢). */
  surchargeMilliCentsPerMin: number
}

/** Above this, at COMPARE_MINUTES a month, the local number counts as dear: the foreign one is offered next to it. */
export const LOCAL_TOO_DEAR_CENTS = 3000

/** How a workspace pays for the number about to be bought (numberPrice in the web app). */
export type ChoicePricing = {
  /** The billing rule includedNumberMaxCents; null off billing (the carrier's price shows, nothing is included). */
  includedMaxCents: number | null
  /** The workspace has no number bought through Linedesk yet: the first can be included. */
  firstNumber: boolean
}

const surchargeOf = (inboundMilliCents: number) => Math.max(0, inboundMilliCents - INBOUND_INCLUDED_MILLICENTS_PER_MIN)

function priced(carrierCents: number, pricing: ChoicePricing): { monthlyCents: number; included: boolean } {
  if (pricing.includedMaxCents === null) return { monthlyCents: carrierCents, included: false }
  if (pricing.firstNumber && carrierCents <= pricing.includedMaxCents) return { monthlyCents: 0, included: true }
  return { monthlyCents: billedNumberCents(carrierCents), included: false }
}

/**
 * The rows for a business in `country`: its own number types first (the coverage row's type, then its other types
 * that need a business check or, where the country is bought at once here, need none; cheapest first), then the foreign number unless the own one is ready now at a fair price. Empty where nothing can be bought for the country (then the caller shows the foreign flow as before).
 */
export function numberChoices(
  country: string | null,
  pricing: ChoicePricing,
  /** Whether a number of the country's own type is bought at once here (localNumberHow `buy` or `held`); else it is
   *  ordered with a request. Default: the coverage tier says so. */
  buyNow: (country: string) => boolean = c => ['instant', 'held'].includes(coverageOf(c).tier),
): NumberChoice[] {
  const rows: NumberChoice[] = []
  const home = country ? coverageOf(country) : null
  if (home && home.tier !== 'foreign' && home.monthlyCents !== null && home.inboundMilliCentsPerMin !== null) {
    rows.push({
      country: home.country,
      numberType: home.numberType,
      ready: buyNow(home.country) ? 'now' : 'days',
      foreign: false,
      ...priced(home.monthlyCents, pricing),
      surchargeMilliCentsPerMin: surchargeOf(home.inboundMilliCentsPerMin),
    })
    // Another type without requirements is bought at once where the country is (LIN-963: US toll-free, by the
    // country's buy offer, without an area code); one that needs a business check is ordered with a request. An
    // instant type of a country not bought at once here is left out (it would need a buy offer of its own).
    const homeNow = buyNow(home.country)
    for (const o of home.others ?? []) {
      const now = o.tier === 'instant' && homeNow
      if (o.tier !== 'documents' && !now) continue
      rows.push({
        country: home.country,
        numberType: o.numberType,
        ready: now ? 'now' : 'days',
        foreign: false,
        ...priced(o.monthlyCents, pricing),
        surchargeMilliCentsPerMin: surchargeOf(o.inboundMilliCentsPerMin),
      })
    }
  }
  // The foreign number only where the country's own can't be bought at once or is unreasonably dear: next to a local
  // number ready now at a fair price it is noise.
  const ownNow = rows.find(r => r.ready === 'now' && choiceCostCents(r, COMPARE_MINUTES) <= LOCAL_TOO_DEAR_CENTS)
  if (home?.country !== FOREIGN_NUMBER_DEFAULT_COUNTRY && !ownNow && buyNow(FOREIGN_NUMBER_DEFAULT_COUNTRY)) {
    const us = coverageOf(FOREIGN_NUMBER_DEFAULT_COUNTRY)
    if (us.tier !== 'foreign' && us.monthlyCents !== null)
      rows.push({
        country: us.country,
        numberType: us.numberType,
        ready: 'now',
        foreign: true,
        ...priced(us.monthlyCents, pricing),
        surchargeMilliCentsPerMin: surchargeOf(us.inboundMilliCentsPerMin ?? 0),
      })
  }
  return rows
}

/** What a row costs the business at `minutes` minutes of calls a month, in cents (the plan's minutes left out: alike for all). */
export const choiceCostCents = (c: NumberChoice, minutes: number): number =>
  c.monthlyCents + (c.surchargeMilliCentsPerMin * minutes) / 1000

/**
 * The row preselected: the cheapest of the business's own country at COMPARE_MINUTES, also where it needs a business
 * check or is dear (Janik, 2026-12-05: a Honduran business is shown its Honduran number first; the number abroad
 * stays one click away). The foreign one only where nothing of the business's own country is sold. -1 for no rows.
 */
export function preselectedChoice(rows: readonly NumberChoice[]): number {
  const own = rows.map((r, i) => [r, i] as const).filter(([r]) => !r.foreign)
  if (!own.length) return rows.findIndex(r => r.foreign)
  const cheaper = (a: (typeof own)[number], b: (typeof own)[number]) =>
    choiceCostCents(b[0], COMPARE_MINUTES) < choiceCostCents(a[0], COMPARE_MINUTES) ? b : a
  return own.reduce(cheaper)[1]
}

/**
 * Where two rows of the business's own country cross: the one with the lower monthly price is cheaper up to `minutes`
 * a month, the other above that. The first such pair, or null where none crosses between 1 and 10,000 minutes.
 */
export function breakEven(
  rows: readonly NumberChoice[],
): { cheaperBelow: NumberChoice; cheaperAbove: NumberChoice; minutes: number } | null {
  const own = rows.filter(r => !r.foreign)
  for (const a of own)
    for (const b of own) {
      if (a.monthlyCents >= b.monthlyCents || a.surchargeMilliCentsPerMin <= b.surchargeMilliCentsPerMin) continue
      const minutes = Math.round(
        ((b.monthlyCents - a.monthlyCents) * 1000) / (a.surchargeMilliCentsPerMin - b.surchargeMilliCentsPerMin),
      )
      if (minutes >= 1 && minutes <= 10_000) return { cheaperBelow: a, cheaperAbove: b, minutes }
    }
  return null
}

/** The surcharge a minute to show, in whole cents rounded up (0.37¢ shows as 1¢); 0 for none. */
export const surchargeShownCents = (c: NumberChoice): number => Math.ceil(c.surchargeMilliCentsPerMin / 1000)
