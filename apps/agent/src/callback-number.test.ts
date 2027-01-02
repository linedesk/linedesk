import { expect, test } from 'vitest'
import { callerIdOf, hasCallbackNumber, phoneNumbersIn } from './callback-number.ts'

const callerId = '+15035550142'
const none = { confirmed: [], saved: [] }

test('caller ID is a number from the contact the call matched; withheld or anonymous is none', () => {
  expect(callerIdOf({ contact: { phone: callerId } })).toBe(callerId)
  expect(callerIdOf({ contact: { phone: 'anonymous' } })).toBeNull()
  expect(callerIdOf({ contact: null })).toBeNull()
})

test('whole phone numbers are found in a message; a ZIP, a time or a price are not', () => {
  expect(phoneNumbersIn('Call Lena back on (503) 555-0199 or +1 503 555 0142, ZIP 97214, after 3:30, $250.')).toEqual([
    '+15035550199',
    callerId,
  ])
})

test('a date with a time is not a phone number', () => {
  expect(phoneNumbersIn('Wants a visit on 2026-12-25 10:30.')).toEqual([])
  expect(phoneNumbersIn('Visit 12/25/2026 10:30', 'DE')).toEqual([])
  expect(phoneNumbersIn('Termin am 25.12.2026 10:30 Uhr', 'DE')).toEqual([])
  expect(phoneNumbersIn('Termin am 25.12.26 10.30 Uhr', 'DE')).toEqual([])
  expect(hasCallbackNumber(null, { confirmed: [], saved: ['Wants a visit on 2026-12-25 10:30.'] })).toBe(false)
})

test('a phone number next to a date or a time is still found', () => {
  expect(phoneNumbersIn('Visit 2026-12-25 10:30, call 503-555-0142.')).toEqual([callerId])
  expect(phoneNumbersIn('Visit 10:30-11:00 503-555-0142')).toEqual([callerId])
  expect(phoneNumbersIn('Rückruf 089 12-34-2012 am 25.12.2026', 'DE')).toEqual(['+498912342012'])
  expect(phoneNumbersIn('RDV 25.12.2026, 01.23.45.67.89', 'FR')).toEqual(['+33123456789'])
})

test('the team has a number to call back on: caller ID, a confirmed number, or one in a saved message', () => {
  expect(hasCallbackNumber(callerId, none)).toBe(true)
  expect(hasCallbackNumber(null, { confirmed: ['+15035550199'], saved: [] })).toBe(true)
  expect(hasCallbackNumber(null, { confirmed: [], saved: ['Call Lena back on 503-555-0199.'] })).toBe(true)
  expect(hasCallbackNumber(null, none)).toBe(false)
})
