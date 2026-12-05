// Who may sign up in which country (Server admin › Sign-up & access › Sign-up countries): every country Linedesk Cloud
// sells in (country-coverage.ts: all but EXCLUDED_COUNTRIES, global rollout 2026-12-04) has a sign-up mode, open to
// everyone, only invited email addresses, or off. By default a country is open, or only invited when it is on
// INVITE_COUNTRIES (coverageOf(c).signup); an admin's choice overrides that. An excluded country is always off and
// cannot be set. One invite list serves every country set to "only invited". Each change is audited.
import { z } from 'zod'
import type { CountryCoverageRow, CoverageTier } from './country-coverage.ts'
import { defineAction } from './define.ts'

/** How a country takes sign-ups: everyone, only the invited addresses, or nobody. */
export const SIGNUP_MODES = ['open', 'invited', 'off'] as const
export type SignupMode = (typeof SIGNUP_MODES)[number]

/** The most addresses the invite list holds (a list of businesses, not a mailing list). */
export const SIGNUP_ACCESS_INVITES_MAX = 500

/** An address as the invite list keeps it: trimmed, lower case. */
export const normalizeInviteEmail = (email: string) => email.trim().toLowerCase()

/** `data` of `signupAccess.get` and `.set`. */
export type SignupAccessData = {
  /**
   * The countries this install can serve, in code order, each with its sign-up mode, the mode it has by default, and
   * what a business there gets as its number (`tier`, and the carrier's monthly price in US cents where it has one).
   */
  countries: {
    country: string
    mode: SignupMode
    defaultMode: SignupMode
    tier: CoverageTier
    monthlyCents: number | null
  }[]
  /** The addresses that may sign up in a country set to "only invited", lower case, sorted. */
  invites: string[]
}

export const signupAccessGet = defineAction({
  name: 'signupAccess.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'The countries a business can sign up in on this server, each with its sign-up mode (open to everyone, only invited email addresses, or off), and the invited addresses.',
  input: z.object({}).strict(),
  permission: 'instance:admin',
  readOnly: true,
})

export const signupAccessSet = defineAction({
  name: 'signupAccess.set',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Set the sign-up mode of countries (`modes`, by country code: open, invited or off; others keep theirs), or the invited addresses (`invites`, replaces the list). Only countries the server can serve are taken; an excluded (sanctioned) country stays off.',
  input: z
    .object({
      modes: z.record(z.string().regex(/^[A-Z]{2}$/), z.enum(SIGNUP_MODES)).optional(),
      invites: z.array(z.string().trim().email().max(200)).max(SIGNUP_ACCESS_INVITES_MAX).optional(),
    })
    .strict(),
  permission: 'instance:admin',
})

/** One changed country of a proposal (country-coverage-refresh.ts): the row in use and the proposed one. */
export type CountryPriceChange = {
  country: string
  before: CountryCoverageRow | null
  after: CountryCoverageRow | null
}

/** The carrier price proposal waiting for an admin, or null; `includedMilliCents`: the inbound price the plan covers. */
export type CountryPricesData = {
  proposal: { readAt: string; changes: CountryPriceChange[] } | null
  inUseSince: string
  includedMilliCents: number
}

export const countryPricesGet = defineAction({
  name: 'countryPrices.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The carrier's countries and prices as last night's read found them, when they differ from the prices in use: every changed country with its row in use and the proposed row. Nothing changes for businesses until an admin approves.",
  input: z.object({}).strict(),
  permission: 'instance:admin',
  readOnly: true,
})

export const countryPricesDecide = defineAction({
  name: 'countryPrices.decide',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Approve (the proposed prices go into use for sign-up, numbers and billing) or discard (the prices in use stay; the same proposal is not made again) the carrier price proposal read at `readAt`. A newer proposal than the one named is refused.',
  input: z.object({ readAt: z.string().min(10).max(40), approve: z.boolean() }).strict(),
  permission: 'instance:admin',
})
