// The number choice in words (LIN-958): the table's cells, the break-even sentence and the notes under it. Prices in
// US dollars only, never in cents (Janik, 2026-12-04): a minute price is rounded up to whole cents ($0.37).

import {
  breakEven,
  callingCodeOf,
  nameInSentence,
  type NumberChoice,
  phoneCountryName,
  surchargeShownCents,
} from '@linedesk/actions'
import { i18n } from '../i18n/index.tsx'

/** Cents as US dollars, with cents only when there are any ("$1", "$4.50", "$0.37"). */
export const dollars = (cents: number): string =>
  i18n().format.currency(cents / 100, 'USD', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })

/** The row's name: its type ("Toll-free number"); the country is the line under it (choiceWhere). */
export const choiceName = (c: NumberChoice): string => i18n().t('onboarding.flow.choice.type', { type: c.numberType })

/** Which country's number the row is, under its name: "Honduras +504" (Janik: "Local number" alone says too little). */
export function choiceWhere(c: NumberChoice): string {
  const words = i18n()
  return words.t('onboarding.flow.choice.where', {
    country: phoneCountryName(c.country, words),
    code: callingCodeOf(c.country),
  })
}

/** "Included", or what it costs a month. */
export const choiceMonth = (c: NumberChoice): string =>
  c.included ? i18n().t('onboarding.flow.choice.included') : dollars(c.monthlyCents)

/** What a minute costs on top, or a dash for nothing. */
export const choiceMinute = (c: NumberChoice): string => {
  const cents = surchargeShownCents(c)
  return cents > 0 ? dollars(cents) : i18n().t('onboarding.flow.choice.none')
}

/** "Now", or after the business check ("1–3 days"). */
export const choiceReady = (c: NumberChoice): string => i18n().t('onboarding.flow.choice.ready', { ready: c.ready })

/** Where two types of the country cross: "A toll-free number is cheaper up to 71 minutes a month, a local number above that." */
export function breakEvenText(rows: readonly NumberChoice[]): string | null {
  const b = breakEven(rows)
  if (!b) return null
  return i18n().t('onboarding.flow.choice.breakEven', {
    below: b.cheaperBelow.numberType,
    above: b.cheaperAbove.numberType,
    minutes: b.minutes,
  })
}

/**
 * The one line under the table (P1, LIN-958): for a number picked that comes after the business check, that the
 * assistant can be tried in the browser meanwhile; where the table has the number of another country, that calls
 * forwarded to it are international calls on the business's phone bill. Null when neither applies.
 */
export function choiceNote(
  rows: readonly NumberChoice[],
  picked: NumberChoice | undefined,
  name: string,
): string | null {
  const words = i18n()
  const abroad = rows.find(r => r.foreign)
  const parts = [
    picked?.ready === 'days' ? words.t('onboarding.flow.choice.daysNote', { type: picked.numberType, name }) : null,
    abroad ? words.t('onboarding.flow.choice.foreignNote', { country: nameInSentence(abroad.country, words) }) : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' ') : null
}
