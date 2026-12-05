// The workspace's country and language on a call: phone numbers read as written there, the greeting and summary in
// its language, and a US workspace exactly as before.
import type { Assistant } from '@linedesk/db/types'
import { languageLine } from '@linedesk/actions'
import { describe, expect, test } from 'vitest'
import { withWorkspaceLanguage } from './call-session.ts'
import { phoneNumbersIn } from './callback-number.ts'
import { isWholePhoneNumber, toE164 } from './phone-numbers.ts'
import { spokenDigits } from './spoken-digits.ts'
import { summarySystem } from './summary.ts'

const ok = (value: string) => ({ ok: true, value })

describe('phone numbers in the workspace country', () => {
  test('US: unchanged, 10 digits', () => {
    expect(toE164('five oh three five five five oh one four two', 'US')).toEqual(ok('+15035550142'))
    expect(toE164('(503) 555-0142', 'US')).toEqual(ok('+15035550142'))
    expect(toE164('1 503 555 0142', 'US')).toEqual(ok('+15035550142'))
    expect(toE164('+44 20 7946 0958', 'US')).toEqual(ok('+442079460958'))
    expect(toE164('103 555 0142', 'US')).toEqual({
      ok: false,
      problem: 'That is not a valid US number (area code or exchange). Ask again.',
    })
    expect(toE164('0151 2345 6789', 'US').ok).toBe(false)
  })

  test('German words for digits, and national numbers with the leading 0', () => {
    expect(toE164('0151 2345 6789', 'DE')).toEqual(ok('+4915123456789'))
    expect(toE164('030 1234567', 'DE')).toEqual(ok('+49301234567'))
    expect(toE164('null eins fünf eins, zwei drei vier fünf, sechs sieben acht neun', 'DE')).toEqual(
      ok('+4915123456789'),
    )
    expect(toE164('0049 151 23456789', 'DE')).toEqual(ok('+4915123456789'))
    expect(toE164('+1 503 555 0142', 'DE')).toEqual(ok('+15035550142'))
    expect(toE164('0151', 'DE')).toMatchObject({ ok: false, problem: expect.stringMatching(/Only 4 digits/) })
  })

  test('Mexico: 55 1234 5678, as digits or in Spanish words', () => {
    expect(toE164('55 1234 5678', 'MX')).toEqual(ok('+525512345678'))
    expect(toE164('cinco cinco, uno dos tres cuatro, cinco seis siete ocho', 'MX')).toEqual(ok('+525512345678'))
    expect(toE164('+1 503 555 0142', 'MX')).toEqual(ok('+15035550142'))
  })

  test('Japan: 03-1234-5678 and 090 mobiles', () => {
    expect(toE164('03-1234-5678', 'JP')).toEqual(ok('+81312345678'))
    expect(toE164('090 1234 5678', 'JP')).toEqual(ok('+819012345678'))
  })

  test('Korea: 010-1234-5678, also in Korean digits', () => {
    expect(toE164('010-1234-5678', 'KR')).toEqual(ok('+821012345678'))
    expect(toE164('공일공 일이삼사 오육칠팔', 'KR')).toEqual(ok('+821012345678'))
    expect(spokenDigits('공일공 일이삼사 오육칠팔')).toBe('01012345678')
  })

  test('United Kingdom: 07400 123456 and 020 7946 0958', () => {
    expect(toE164('07400 123456', 'GB')).toEqual(ok('+447400123456'))
    expect(toE164('oh two oh, seven nine four six, oh nine five eight', 'GB')).toEqual(ok('+442079460958'))
  })

  test('whole numbers in messages follow the country', () => {
    expect(isWholePhoneNumber('0151 2345 6789', 'DE')).toBe(true)
    expect(isWholePhoneNumber('0151 2345 6789')).toBe(false)
    expect(phoneNumbersIn('Rückruf an 0151 2345 6789', 'DE')).toEqual(['+4915123456789'])
  })
})

describe('the workspace language on a call', () => {
  const assistant = (languages: Assistant['languages']) =>
    ({ id: 'a', greeting: 'Hi', languages }) as unknown as Assistant

  test('an assistant without a main language speaks the workspace language, when calls can be answered in it', () => {
    expect(withWorkspaceLanguage(assistant({ mode: 'english', allowed: [] }), 'de')?.languages).toEqual({
      mode: 'english',
      allowed: [],
      main: 'de',
    })
    // Its own main language wins; English and a language calls can't be answered in change nothing.
    const own = assistant({ main: 'en', mode: 'english', allowed: [] })
    expect(withWorkspaceLanguage(own, 'de')).toBe(own)
    const plain = assistant({ mode: 'english', allowed: [] })
    expect(withWorkspaceLanguage(plain, 'en')).toBe(plain)
    expect(withWorkspaceLanguage(plain, 'he')).toBe(plain)
    expect(withWorkspaceLanguage(plain, undefined)).toBe(plain)
  })

  test('the language line: the workspace language when the assistant has none', () => {
    const english = assistant({ mode: 'english', allowed: [] })
    expect(languageLine(english.languages)).toBe('Always reply in English.')
    expect(languageLine(withWorkspaceLanguage(english, 'de')!.languages)).toBe('Always reply in German.')
    // A Hebrew workspace: calls in English.
    expect(languageLine(withWorkspaceLanguage(english, 'he')!.languages)).toBe('Always reply in English.')
  })

  test('the summary is in the workspace language; English as before', () => {
    expect(summarySystem()).toBe(summarySystem('en'))
    expect(summarySystem('en')).toMatch(
      /Write the title, summary and action items in English, also when the call was in another language\. When it was not in English, begin the summary with "Call in <language>\."/,
    )
    expect(summarySystem('de')).toMatch(/action items in German \(language code "de"\)/)
    expect(summarySystem('ko')).toMatch(/in Korean/)
  })
})
