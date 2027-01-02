// The number the owner calls back on. With caller ID it is the number the caller is calling from: the owner has it with
// the call, and the assistant only asks whether it is the best one to reach them; the phone step is only for another
// number the caller wants (on realtime calls it asked for a number although caller ID was known, and saved the one the
// caller made up, LIN-99; LIN-386). Without caller ID it counts once get_phone_number confirmed it.
import { isE164 } from '@linedesk/actions'
import { toE164 } from './collect/collectors.ts'

/** The caller's number from caller ID, or null: withheld, not a phone number ("anonymous"), or a test call from the web app. */
export const callerIdOf = (call: { contact?: { phone?: string | null } | null }): string | null => {
  const phone = call.contact?.phone
  return isE164(phone) ? phone : null
}

const DAY = '(?:0?[1-9]|[12]\\d|3[01])'
/** A date (2026-12-25, 25.12.2026, 25.12.26, 12/25/2026) that is not a piece of a longer number, or a clock time (10:30). */
const DATE_OR_TIME = new RegExp(
  `(?<!\\d[./-]?)(?:20\\d{2}-${DAY}-${DAY}|${DAY}(?<sep>[./-])${DAY}\\k<sep>20\\d{2}|${DAY}\\.${DAY}\\.\\d{2})(?![./-]?\\d)|(?<!\\d)\\d{1,2}:\\d{2}(?!\\d)`,
  'g',
)

/**
 * Every whole phone number in a text, as E.164, read as numbers are written in `country` (the workspace's). Short
 * numbers (a ZIP, a price) do not count, and dates and times are taken out first: "2026-12-25 10:30" has the digits of
 * a US number.
 */
export function phoneNumbersIn(text: string, country = 'US'): string[] {
  const found: string[] = []
  for (const [match] of text.replace(DATE_OR_TIME, ',').matchAll(/\+?\d[\d\s().-]{4,}\d/g)) {
    const parsed = toE164(match, country)
    if (parsed.ok && !found.includes(parsed.value)) found.push(parsed.value)
  }
  return found
}

/**
 * Whether the team has a number to call the caller back on: caller ID, a number the caller confirmed with
 * get_phone_number, or one in a message saved on the call. Without one the summary asks for no call back.
 */
export function hasCallbackNumber(
  callerId: string | null,
  { confirmed, saved, country = 'US' }: { confirmed: readonly string[]; saved: readonly string[]; country?: string },
): boolean {
  return !!callerId || confirmed.length > 0 || saved.some(text => phoneNumbersIn(text, country).length > 0)
}
