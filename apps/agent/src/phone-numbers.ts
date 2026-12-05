// Phone numbers as callers say them, turned into E.164 in the workspace's country (the numbers a call's messages and
// details hold). Moved from the collection steps (LIN-964 removed them); the spoken digits are spoken-digits.ts.
import { callingCodeOf, isPhoneCountry, phoneCountryName, phoneFromDigits } from '@linedesk/actions'
import { spokenDigits } from './spoken-digits.ts'

/** Not ok: `problem` says what is wrong. */
export type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string }

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value })
const problem = (text: string): Parsed<never> => ({ ok: false, problem: text })

/** Countries of the North American plan (+1: the US, Canada, …): their numbers are read as before, 10 digits. */
const isNorthAmerican = (country: string) => isPhoneCountry(country) && callingCodeOf(country) === '1'

/** A US number in E.164 from what was said: 10 digits, 11 with a leading 1, or + and a country code. */
function northAmericanE164(digits: string): Parsed<string> {
  const plain = digits.replace('+', '')
  if (digits.startsWith('+') && !plain.startsWith('1')) {
    return plain.length >= 8 && plain.length <= 15
      ? ok(`+${plain}`)
      : problem('That number is too short or too long. Ask again, area code first.')
  }
  const national = plain.length === 11 && plain.startsWith('1') ? plain.slice(1) : plain
  if (national.length < 10)
    return problem(`Only ${national.length} digits heard. Ask for the full number with the area code.`)
  if (national.length > 10) return problem('Too many digits heard. Ask for the number again, area code first.')
  if (!/^[2-9]\d{2}[2-9]/.test(national))
    return problem('That is not a valid US number (area code or exchange). Ask again.')
  return ok(`+1${national}`)
}

/**
 * A phone number in E.164 from what was said, read as numbers are written in `country` (the workspace's): in the US
 * (and the rest of +1) 10 digits, 11 with a leading 1; elsewhere a national number with its leading 0 ("0151 2345
 * 6789" in Germany, "010-1234-5678" in Korea), checked with libphonenumber. A number with + and a country code is
 * taken from any country.
 */
export function toE164(said: string, country = 'US'): Parsed<string> {
  const digits = spokenDigits(said)
  if (isNorthAmerican(country) || !isPhoneCountry(country)) return northAmericanE164(digits)
  if (!digits.replace('+', '')) return problem('No digits heard. Ask for the number again.')
  const found = phoneFromDigits(digits, country)
  if (found.ok) return ok(found.e164)
  if (found.problem === 'too_short')
    return problem(`Only ${found.digits} digits heard. Ask for the full number with the area code.`)
  if (found.problem === 'too_long') return problem('Too many digits heard. Ask for the number again, area code first.')
  return problem(
    `That is not a valid number in ${phoneCountryName(country)}. Ask again; a number from another country needs its country code.`,
  )
}

/** Whether what was said or typed is a whole phone number (see toE164). */
export const isWholePhoneNumber = (said: string, country = 'US') => toE164(said, country).ok
