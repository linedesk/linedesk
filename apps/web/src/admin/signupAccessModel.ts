// The list of Server admin › Sign-up & access › Sign-up countries (SignupAccess.tsx): every country the install can
// serve (nearly all, global rollout 2026-12-04), so it is searched and filtered. The countries an admin changed come
// first, then the rest by name.
import type { SignupAccessData } from '@linedesk/actions'

export type SignupCountryRow = SignupAccessData['countries'][number]

/** Which countries the list shows: all, the changed ones (mode not the default), or one mode. */
export const SIGNUP_COUNTRY_FILTERS = ['all', 'changed', 'open', 'invited', 'off'] as const
export type SignupCountryFilter = (typeof SIGNUP_COUNTRY_FILTERS)[number]

/** Whether an admin set this country's mode to something other than its default. */
export const isChanged = (c: SignupCountryRow) => c.mode !== c.defaultMode

const keeps = (c: SignupCountryRow, filter: SignupCountryFilter) =>
  filter === 'all' ? true : filter === 'changed' ? isChanged(c) : c.mode === filter

/**
 * The rows shown: those the filter keeps whose name (in the reader's language, `nameOf`) or code matches `query`,
 * the changed ones first, then by name.
 */
export function signupCountryRows(
  countries: readonly SignupCountryRow[],
  query: string,
  filter: SignupCountryFilter,
  nameOf: (country: string) => string,
  locale?: string,
): SignupCountryRow[] {
  const q = query.trim().toLocaleLowerCase(locale)
  const matches = (c: SignupCountryRow) =>
    !q || c.country.toLowerCase() === q || nameOf(c.country).toLocaleLowerCase(locale).includes(q)
  return countries
    .filter(c => keeps(c, filter) && matches(c))
    .sort(
      (a, b) =>
        Number(isChanged(b)) - Number(isChanged(a)) || nameOf(a.country).localeCompare(nameOf(b.country), locale),
    )
}
