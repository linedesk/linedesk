// Who may sign up in which country (packages/actions/src/signup-access.ts). The countries an
// install can serve: every country Linedesk Cloud sells in (SELLABLE_COUNTRIES, country-coverage.ts: all but the
// excluded ones), open by default, only invited addresses by default where INVITE_COUNTRIES lists it. Whether numbers
// can be bought there does not change who may sign up: a country without numbers gets a number of another country
// (number-buy.ts). Each has a mode, open / only invited / off, set by a server admin (Server admin › Sign-up & access);
// the stored modes are overrides of the defaults. One invite list serves every country set to "only invited". Both
// are instance settings. The mode gates new choices of a country (sign-up, the Business step, Workspace settings,
// Checkout; served-countries.ts).
import {
  type CountryPricesData,
  coverageOf,
  coverageReadAt,
  INBOUND_INCLUDED_MILLICENTS_PER_MIN,
  normalizeInviteEmail,
  SELLABLE_COUNTRIES,
  SIGNUP_MODES,
  type SignupAccessData,
  type SignupMode,
} from '@linedesk/actions'
import { instance_settings, type Tx } from '@linedesk/db'
import { inArray } from 'drizzle-orm'
import { decideProposal, pendingProposal } from './country-coverage-refresh.ts'
import { type Handler, Reject } from './handler-context.ts'

const MODES_KEY = 'signup_access.modes'
const INVITES_KEY = 'signup_access.invites'

type Reader = Pick<Tx, 'select'>

type Servable = Omit<SignupAccessData['countries'][number], 'mode'>

/**
 * The countries this install can serve, in code order, with the mode each has while no admin set one and what a
 * business there gets as its number (the carrier data in use now: it changes with the nightly refresh). Excluded
 * countries are not in it: always off, never settable.
 */
export const servableCountries = (): Servable[] => SELLABLE_COUNTRIES.map(country => {
  const c = coverageOf(country)
  return {
    country,
    defaultMode: c.signup,
    tier: c.tier,
    monthlyCents: c.tier === 'foreign' ? null : c.monthlyCents,
  }
})
const SERVABLE = new Set(SELLABLE_COUNTRIES)

async function settings(tx: Reader): Promise<{ modes: Record<string, SignupMode>; invites: string[] }> {
  const rows = await tx
    .select({ key: instance_settings.key, value: instance_settings.value })
    .from(instance_settings)
    .where(inArray(instance_settings.key, [MODES_KEY, INVITES_KEY]))
  const value = (key: string) => rows.find(r => r.key === key)?.value
  return { modes: parseModes(value(MODES_KEY)), invites: parseInvites(value(INVITES_KEY)) }
}

/** The stored modes (a JSON object of country → mode); anything else reads as none set. */
function parseModes(raw: string | undefined): Record<string, SignupMode> {
  const stored = parseJson(raw)
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored).filter((e): e is [string, SignupMode] =>
      (SIGNUP_MODES as readonly unknown[]).includes(e[1]),
    ),
  )
}

/** The stored list (a JSON array of addresses); anything else reads as empty. */
function parseInvites(raw: string | undefined): string[] {
  const list = parseJson(raw)
  return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string') : []
}

function parseJson(raw: string | undefined): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

async function data(tx: Reader): Promise<SignupAccessData> {
  const { modes, invites } = await settings(tx)
  return {
    countries: servableCountries().map(c => ({ ...c, mode: modes[c.country] ?? c.defaultMode })),
    invites,
  }
}

/**
 * The countries a sign-up with this address may pick, in order: the ones open to everyone, and the ones for invited
 * addresses when it is on the list. `email` null (nobody known, the public sign-up page): only the open ones.
 */
export async function accessCountriesFor(tx: Reader, email: string | null): Promise<string[]> {
  const { countries, invites } = await data(tx)
  const invited = !!email && invites.includes(normalizeInviteEmail(email))
  return countries.filter(c => c.mode === 'open' || (c.mode === 'invited' && invited)).map(c => c.country)
}

async function store(tx: Tx, key: string, value: string, actorId: string, now: string) {
  await tx
    .insert(instance_settings)
    .values({ key, value, updated_at: now, updated_by: actorId })
    .onConflictDoUpdate({ target: instance_settings.key, set: { value, updated_at: now, updated_by: actorId } })
}

export const signupAccessHandlers: Record<string, Handler> = {
  'signupAccess.get': async ({ tx }) => ({ rows: {}, data: await data(tx) }),

  /** Server admin › Billing › Sign-up: a country's sign-up mode, or who is invited. Audited (audit.ts). */
  'signupAccess.set': async ({ tx, actor, now }, input: { modes?: Record<string, SignupMode>; invites?: string[] }) => {
    if (input.modes !== undefined) {
      const { modes } = await settings(tx)
      for (const [country, mode] of Object.entries(input.modes)) if (SERVABLE.has(country)) modes[country] = mode
      await store(tx, MODES_KEY, JSON.stringify(modes), actor.actorId, now)
    }
    if (input.invites !== undefined) {
      const invites = [...new Set(input.invites.map(normalizeInviteEmail))].sort()
      await store(tx, INVITES_KEY, JSON.stringify(invites), actor.actorId, now)
    }
    return { rows: {}, data: await data(tx) }
  },

  /** Server admin › Sign-up & access › Countries: the carrier price proposal of the nightly read, if any. */
  'countryPrices.get': async ({ tx }) => ({ rows: {}, data: await countryPricesData(tx) }),

  /** Approve or discard that proposal (country-coverage-refresh.ts decideProposal). Audited (audit.ts). */
  'countryPrices.decide': async ({ tx, actor }, input: { readAt: string; approve: boolean }) => {
    if (!(await decideProposal(tx, input.readAt, input.approve, actor.actorId ?? 'admin')))
      throw Reject.t('server.api.countryPrices.outdated')
    return { rows: {}, data: await countryPricesData(tx) }
  },
}

async function countryPricesData(tx: Tx): Promise<CountryPricesData> {
  const pending = await pendingProposal(tx)
  return {
    proposal: pending && { readAt: pending.readAt, changes: pending.changes },
    inUseSince: coverageReadAt(),
    includedMilliCents: INBOUND_INCLUDED_MILLICENTS_PER_MIN,
  }
}
