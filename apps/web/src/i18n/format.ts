/**
 * Formatting outside components (models, labels built in plain functions): the active language's formatters. In a
 * component, `useFormat()` from @linedesk/i18n/react. Never a fixed 'en-US' (docs/translations.md, "Formatting").
 */
import { type ActiveLocale, intlLocaleOf } from '@linedesk/i18n'
import { i18n } from './index.tsx'

/** Dates, numbers, currency, lists and durations in the active language. */
export const fmt = () => i18n().format

/** The locale Intl formats with right now ("en" for the pseudo-locale), for Intl objects the formatters lack. */
export const intlLocale = () => intlLocaleOf(i18n().locale)

/**
 * Names and labels in a language's order: Spanish puts ñ after n, Swedish å after z. `localeCompare()` without a
 * locale sorts in the browser's language, not the one the person chose here (CLAUDE.md rule 10). Ids, dates and times
 * (ISO strings) compare the same in every language and keep plain `localeCompare()`.
 *
 * `locale` defaults to the active one. Pass `useLocale()` where a memoized list must sort again when the language
 * changes.
 */
export const compareNames = (a: string, b: string, locale: ActiveLocale = i18n().locale) =>
  a.localeCompare(b, intlLocaleOf(locale))
