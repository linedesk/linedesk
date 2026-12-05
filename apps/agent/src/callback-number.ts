// The number the owner calls back on. With caller ID it is the number the caller is calling from: the owner has it with
// the call. Without caller ID it counts once a message saved on the call holds one.
import { isE164 } from '@linedesk/actions'
import { toE164 } from './phone-numbers.ts'

/** The caller's number from caller ID, or null: withheld, not a phone number ("anonymous"), or a test call from the web app. */
export const callerIdOf = (call: { contact?: { phone?: string | null } | null }): string | null => {
  const phone = call.contact?.phone
  return isE164(phone) ? phone : null
}

/**
 * Every whole phone number in a text, as E.164, read as numbers are written in `country` (the workspace's). Short
 * numbers (a ZIP, a time, a price) do not count.
 */
export function phoneNumbersIn(text: string, country = 'US'): string[] {
  const found: string[] = []
  for (const [match] of text.matchAll(/\+?\d[\d\s().-]{4,}\d/g)) {
    const parsed = toE164(match, country)
    if (parsed.ok && !found.includes(parsed.value)) found.push(parsed.value)
  }
  return found
}

/**
 * Whether the team has a number to call the caller back on: caller ID, or one in a message saved on the call. Without
 * one the summary asks for no call back.
 */
export function hasCallbackNumber(
  callerId: string | null,
  { saved, country = 'US' }: { saved: readonly string[]; country?: string },
): boolean {
  return !!callerId || saved.some(text => phoneNumbersIn(text, country).length > 0)
}
