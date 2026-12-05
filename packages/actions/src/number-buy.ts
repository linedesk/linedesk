// The countries a number can be bought in, and which kind of number. One list for the API,
// the app, MCP and the agent's texts: the US, Canada and Puerto Rico (local numbers by area code) always; Germany once
// an instance admin turned it on (Server admin › Features › German numbers) with the carrier's approved requirement
// group: a number held in the install's own name (Linedesk Cloud: Heidelberg 06221), so the business hands in no
// documents. The API answers an install's list with `numberBuyOffers` (apps/api/src/number-buy.ts); the app reads it
// from the phone setup status (`buy`).
import { z } from 'zod'
import { type AreaCode, areaCodesIn, NUMBER_BUY_COUNTRIES } from './area-codes.ts'
import { coverageOf, FOREIGN_NUMBER_DEFAULT_COUNTRY, numberMonthlyCents } from './country-coverage.ts'
import { defineAction } from './define.ts'
import { countryNamed, type WorkspaceCountrySource } from './workspace-locale.ts'

/** The kind of number bought: local (by area code) or national (Germany 032, no area code). */
export const BUY_NUMBER_TYPES = ['local', 'national'] as const
export type BuyNumberType = (typeof BUY_NUMBER_TYPES)[number]

/**
 * A country a number can be bought in. `areaCodes`: the area codes offered, without the trunk 0 (Germany: `6221`);
 * absent for the US, Canada and Puerto Rico, whose list is AREA_CODES; empty for a national number (no area code).
 * `ready`: the install can buy there now; false while an admin turned the country on but its carrier setup (the
 * requirement group) is missing: the app then says calmly that numbers there are being set up, and the API refuses
 * with an ALERT for the operator.
 */
export type BuyOffer = { country: string; numberType: BuyNumberType; areaCodes?: string[]; ready: boolean }

/** The offers every install has: local numbers by area code in NUMBER_BUY_COUNTRIES. */
export const BASE_BUY_OFFERS: readonly BuyOffer[] = NUMBER_BUY_COUNTRIES.map(country => ({
  country,
  numberType: 'local',
  ready: true,
}))

/** The German area codes offered while an admin set none: Heidelberg, where Linedesk has its seat. */
export const DEFAULT_DE_AREA_CODES: readonly string[] = ['6221']

/** The offer of `country` (ISO 3166-1 alpha-2, any case) in `offers`, or undefined: no number can be bought there. */
export const buyOfferIn = (offers: readonly BuyOffer[], country: string | null | undefined): BuyOffer | undefined => {
  const code = country?.trim().toUpperCase()
  return code ? offers.find(o => o.country === code) : undefined
}

/**
 * The country a number is bought in, the same rule in the phone step, Settings › Phone numbers › Add number, the
 * server (purchaseCountry) and the setup agent (LIN-645): the country the owner was shown, as the Business step shows
 * it. A country something of the business names (set, a number, the business phone, holidays: countryNamed) always;
 * a country only worked out (the hint from where the workspace was made) when it has a buy offer, so a German
 * business left on its hint buys in Germany (or reads that numbers there are being set up), never a US number that
 * would then make it a US workspace. Null when nothing is known (the US fallback) or the hinted country has no offer:
 * every buyable area code is offered and the one picked names the country (LIN-300). `place`: the workspace's country
 * and where it came from (workspaceCountryOf); null while it loads.
 */
export function buyingCountryOf(
  place: { country: string; source: WorkspaceCountrySource } | null | undefined,
  offers: readonly BuyOffer[],
): string | null {
  if (!place) return null
  if (countryNamed(place.source)) return place.country
  if (place.source === 'default') return null
  return buyOfferIn(offers, place.country) ? place.country.toUpperCase() : null
}

/**
 * How a business in `country` gets a local number on this install (global rollout, 2026-12-04; country-coverage.ts):
 * - `buy`: bought at once (a ready buy offer: the US, Canada, Puerto Rico by area code);
 * - `held`: a number held in the install's name (Germany; ready once Server admin set it up, numbersBeingSetUp);
 * - `documents`: the carrier activates one only after a short business check (numberRequest.*, its own flow; a
 *   country without requirements goes the same way, the check is then empty); until a business has that, it can
 *   take a number of another country instead (foreignNumberOffered);
 * - `no_stock`: sold there, but the carrier has none in stock right now (`inStock`, read live by the caller): as
 *   `foreign` until it has again;
 * - `foreign`: no local numbers here (none at the carrier, requirements a business cannot hand in online, or a price
 *   the carrier does not publish: the monthly or the inbound one): the business takes a number of
 *   FOREIGN_NUMBER_DEFAULT_COUNTRY and forwards its line to it, or connects its own carrier account.
 * One rule for the phone step, Settings › Phone numbers and the setup agent; the business-check flow plugs in at
 * `documents`.
 */
export type LocalNumberHow = 'buy' | 'held' | 'documents' | 'no_stock' | 'foreign'
export function localNumberHow(
  country: string,
  offers: readonly BuyOffer[] = BASE_BUY_OFFERS,
  /** Whether the carrier has numbers of the country in stock now; null: not asked (stock is never assumed gone). */
  inStock: boolean | null = null,
): LocalNumberHow {
  const c = coverageOf(country)
  if (c.tier === 'held') return 'held'
  if (buyOfferIn(offers, country)) return 'buy'
  if (c.tier === 'foreign' || c.monthlyCents === null || c.inboundMilliCentsPerMin === null) return 'foreign'
  return inStock === false ? 'no_stock' : 'documents'
}

/** The ways a business takes a number of another country (or its own carrier account): no local one to buy now. */
export const noLocalNumber = (how: LocalNumberHow) => how === 'foreign' || how === 'documents' || how === 'no_stock'

/**
 * How loudly the app points to connecting the business's own carrier account (CountryCoverage.ownCarrierHint):
 * `suggest` (a second option next to the number of another country) where no local number can be bought now, else
 * `offer` (a quiet note).
 */
export const ownCarrierHint = (
  country: string,
  offers: readonly BuyOffer[] = BASE_BUY_OFFERS,
  inStock: boolean | null = null,
): 'offer' | 'suggest' => (noLocalNumber(localNumberHow(country, offers, inStock)) ? 'suggest' : 'offer')

/**
 * Whether the phone step and Add number offer "Get a number of FOREIGN_NUMBER_DEFAULT_COUNTRY and forward your line to
 * it" to a business in `country`: where no local number can be bought at once (noLocalNumber), and where the
 * local number costs more a month than the plan includes (`includedMaxCents`, the billing rule
 * includedNumberMaxCents; null: no bill, nothing included). Never in that country itself, and only when the install
 * can buy there.
 */
export function foreignNumberOffered(
  country: string | null | undefined,
  offers: readonly BuyOffer[] = BASE_BUY_OFFERS,
  includedMaxCents: number | null = null,
  inStock: boolean | null = null,
): boolean {
  if (!country) return false
  const code = country.toUpperCase()
  if (code === FOREIGN_NUMBER_DEFAULT_COUNTRY || buyOfferIn(offers, FOREIGN_NUMBER_DEFAULT_COUNTRY)?.ready !== true)
    return false
  if (noLocalNumber(localNumberHow(code, offers, inStock))) return true
  const price = numberMonthlyCents(code)
  return includedMaxCents !== null && price !== null && price > includedMaxCents
}

/**
 * The carriers' list prices for a local number a month, in US cents, by country. Telnyx's from the country coverage
 * data (country-coverage.data.ts, read from its API: the same 1:1 price a bill charges); Twilio's from its pricing
 * pages (15 Nov 2026). Null: the carrier's own price, unnamed. Where no bill pays for the number (off billing, a
 * comped bill, the workspace's own carrier account), the app and the setup agent name this price.
 */
export function carrierListPriceCents(provider: string | null | undefined, country: string): number | null {
  if (provider === 'telnyx') return numberMonthlyCents(country)
  if (provider === 'twilio') return TWILIO_LIST_PRICES_CENTS[country.toUpperCase()] ?? null
  return null
}
const TWILIO_LIST_PRICES_CENTS: Readonly<Record<string, number>> = { US: 115, CA: 115, PR: 325 }

/** The carriers whose list prices are known, by name. */
// i18n-ignore: brand names, the same in every language
export const CARRIER_LABELS: Readonly<Record<string, string>> = { telnyx: 'Telnyx', twilio: 'Twilio' }

/** The names of the German area codes an install offers by default (others show as the code alone). */
// i18n-ignore: a place name, the same in every language
const DE_AREA_NAMES: Readonly<Record<string, string>> = { '6221': 'Heidelberg' }

/** The area codes the buyer picks from for an offer: the listed ones, else the country's (AREA_CODES). */
export const offerAreaCodes = (offer: BuyOffer | undefined): readonly AreaCode[] => {
  if (!offer) return []
  if (!offer.areaCodes) return areaCodesIn(offer.country)
  return offer.areaCodes.map(code => ({ code, city: DE_AREA_NAMES[code] ?? '', state: '', country: offer.country }))
}

/** An area code as people dial it: with the trunk 0 in Germany (06221), as it is in North America (503). */
export const areaCodeShown = (code: string, country: string | null | undefined): string =>
  country?.toUpperCase() === 'DE' && code ? `0${code}` : code

/** Whether the buyer picks an area code for the offer: local numbers; a national one has none. */
export const offerHasAreaCode = (offer: BuyOffer | undefined): boolean => !offer || offer.numberType === 'local'

/**
 * The German numbers held in the install's name before the admin is warned: an access holds at most 10 single
 * numbers, more may need a BNetzA certificate (Vfg. 25/2006, Anlage 1). A warning only, never a block.
 */
export const HELD_NUMBERS_ALERT_AT = 8

/** `data` of germanNumbers.get and germanNumbers.set (Server admin › Features › German numbers). */
export type GermanNumbersData = {
  /** German workspaces on the install's carrier account buy a number held in the install's name. */
  on: boolean
  numberType: BuyNumberType
  /**
   * The area codes offered for a local number (without the trunk 0): the one of the requirement group's address
   * (`areaCodeCity` says where), else `savedAreaCodes`.
   */
  areaCodes: string[]
  /** The town of the group's address the offered area code was found for; null: `savedAreaCodes` are offered. */
  areaCodeCity: string | null
  /** The area codes typed in Server admin, offered only while none was found for the group's address (default 6221). */
  savedAreaCodes: string[]
  /** The carrier's requirement group the numbers are ordered with (Telnyx); empty: not set up yet. */
  requirementGroupId: string
  /** The German numbers set up on the install's carrier account now, and the count that warns the admin. */
  numbers: number
  alertAt: number
}

/**
 * The requirement group's state at the carrier, for Server admin › Features › German numbers. `none`: no group set;
 * `no_carrier`: the server has no carrier that orders with requirement groups; `not_found`: the carrier has no such
 * group; `unreachable`: the carrier did not answer; `mismatch`: the group is not for local German numbers to order
 * (see `mismatch`); else the carrier's status. Never blocks buying: a group in review still orders.
 */
export const GERMAN_GROUP_STATES = [
  'none',
  'no_carrier',
  'not_found',
  'unreachable',
  'mismatch',
  'approved',
  'in_review',
  'unapproved',
  'declined',
  'expired',
] as const
export type GermanGroupState = (typeof GERMAN_GROUP_STATES)[number]

/** `data` of germanNumbers.group. */
export type GermanGroupData = {
  id: string
  state: GermanGroupState
  /** What the group is for at the carrier, when it is not what German numbers need (DE, the number type, ordering). */
  mismatch: { country: string; numberType: string; action: string } | null
  /** The group's address (the seat the numbers are held at); null when the carrier has none for it. */
  address: { street: string; postalCode: string; city: string } | null
  /** The group's page in the carrier's portal; null without a carrier that has one. */
  portalUrl: string | null
  /** The area code found for the address's town (without the trunk 0); null: none found, the saved ones are offered. */
  areaCode: string | null
  /** When the carrier was asked (ISO). */
  checkedAt: string
}

export const germanNumbersGet = defineAction({
  name: 'germanNumbers.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Whether German workspaces on this install's carrier account can buy a number held in the install's name, which kind (local in the listed area codes, or national 032), the carrier's requirement group it is ordered with, and how many are set up.",
  input: z.object({}).strict(),
  permission: 'instance:admin',
  readOnly: true,
})

export const germanNumbersGroup = defineAction({
  name: 'germanNumbers.group',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The state of the carrier's requirement group German numbers are ordered with (approved, in review, declined, not found, …), its address and the area code of the address's town, which German numbers are then offered in. Read from the carrier at most every 5 minutes; refresh: true reads it now. Only reads at the carrier.",
  input: z.object({ refresh: z.boolean().optional() }).strict(),
  permission: 'instance:admin',
  readOnly: true,
})

export const germanNumbersSet = defineAction({
  name: 'germanNumbers.set',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Turn German numbers held in the install's name on or off, pick the kind (local or national 032) and the area codes of a local one, and set the carrier's requirement group they are ordered with (the install's own, approved by the carrier). The area code is the one of the group's address; areaCodes are offered only while none is found for it. Numbers already set up are kept.",
  input: z
    .object({
      on: z.boolean().optional(),
      numberType: z.enum(BUY_NUMBER_TYPES).optional(),
      areaCodes: z
        .array(z.string().regex(/^[1-9]\d{1,4}$/, 'a German area code without the leading 0, such as 6221'))
        .min(1)
        .max(20)
        .optional(),
      requirementGroupId: z
        .string()
        .trim()
        .max(100)
        .regex(/^[A-Za-z0-9_-]*$/, 'a requirement group id: letters, digits, - and _')
        .optional(),
    })
    .strict(),
  permission: 'instance:admin',
})
