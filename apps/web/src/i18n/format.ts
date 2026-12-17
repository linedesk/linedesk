/**
 * Formatting outside components (models, labels built in plain functions): the active language's formatters. In a
 * component, `useFormat()` from @linedesk/i18n/react. Never a fixed 'en-US' (docs/translations.md, "Formatting").
 */
import { intlLocaleOf } from '@linedesk/i18n'
import { i18n } from './index.tsx'

/** Dates, numbers, currency, lists and durations in the active language. */
export const fmt = () => i18n().format

/** The locale Intl formats with right now ("en" for the pseudo-locale), for Intl objects the formatters lack. */
export const intlLocale = () => intlLocaleOf(i18n().locale)

let names: { locale: string; collator: Intl.Collator } | undefined

/**
 * Order for names and labels people read (members, workspaces, voices) in the active language: Spanish puts Ñ after
 * N, Swedish Å after Z. Not for ids, dates or times (ISO strings): those keep their plain localeCompare.
 */
export function compareNames(a: string, b: string): number {
  const locale = intlLocale()
  if (names?.locale !== locale) names = { locale, collator: new Intl.Collator(locale) }
  return names.collator.compare(a, b)
}
