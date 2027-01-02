import { describe, expect, it } from 'vitest'
import { parseWhen } from './parseWhen.ts'

// Tuesday, 10 November 2026, 10:30 local time.
const now = new Date(2026, 10, 10, 10, 30)
const at = (text: string) => {
  const d = parseWhen(text, now)
  return d && `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

describe('typed reminder times', () => {
  it('reads days, with the morning as the default time', () => {
    expect(at('tomorrow')).toBe('11/11 8:00')
    expect(at('tomorrow 9am')).toBe('11/11 9:00')
    expect(at('Tomorrow at 2:30 pm')).toBe('11/11 14:30')
    expect(at('fri 2pm')).toBe('11/13 14:00')
    expect(at('tuesday')).toBe('11/17 8:00') // today is Tuesday: next week's
    expect(at('next mon')).toBe('11/16 8:00')
    expect(at('nov 20')).toBe('11/20 8:00')
    expect(at('20 nov 4pm')).toBe('11/20 16:00')
    expect(at('12/1')).toBe('12/1 8:00')
    expect(at('jan 5')).toBe('1/5 8:00') // next year
  })
  it('reads times alone as their next occurrence, and a bare small hour as the afternoon', () => {
    expect(at('3')).toBe('11/10 15:00')
    expect(at('9am')).toBe('11/11 9:00') // already past today
    expect(at('14:15')).toBe('11/10 14:15')
    expect(at('this afternoon')).toBe('11/10 14:00')
    expect(at('tomorrow evening')).toBe('11/11 18:00')
  })
  it('reads relative times', () => {
    expect(at('in 3 hours')).toBe('11/10 13:30')
    expect(at('in 20 min')).toBe('11/10 10:50')
    expect(at('in 2 days')).toBe('11/12 8:00')
    expect(at('in a week')).toBe('11/17 8:00')
    expect(at('in a month')).toBe('12/10 8:00')
  })
  it('reads a part of the day with the hour after it', () => {
    expect(at('tonight at 8')).toBe('11/10 20:00')
    expect(at('this evening at 7')).toBe('11/10 19:00')
    expect(at('tomorrow evening at 7')).toBe('11/11 19:00')
    expect(at('tomorrow evening 7:30')).toBe('11/11 19:30')
    expect(at('fri night at 9')).toBe('11/13 21:00')
    expect(at('tomorrow night at 9')).toBe('11/11 21:00')
    expect(at('tomorrow afternoon at 3')).toBe('11/11 15:00')
    expect(at('tomorrow morning at 6')).toBe('11/11 6:00')
    expect(at('tonight 8pm')).toBe('11/10 20:00')
    expect(at('tonight')).toBe('11/10 19:00')
    expect(at('tomorrow at 8')).toBe('11/11 8:00')
    expect(at('tomorrow at 5')).toBe('11/11 17:00')
  })
  it('reads 12 with noon or afternoon as midday', () => {
    expect(at('12 noon')).toBe('11/10 12:00')
    expect(at('tomorrow 12 noon')).toBe('11/11 12:00')
    expect(at('tomorrow noon 12pm')).toBe('11/11 12:00')
    expect(at('tomorrow 12:30 in the afternoon')).toBe('11/11 12:30')
    expect(at('tomorrow afternoon 12:30pm')).toBe('11/11 12:30')
  })
  it('reads tonight with an hour after midnight as the coming night', () => {
    expect(at('tonight 12am')).toBe('11/11 0:00')
    expect(at('tonight 1am')).toBe('11/11 1:00')
    expect(at('tonight 0:30')).toBe('11/11 0:30')
  })
  it('gives nothing for a part of the day that contradicts or leaves the hour unclear', () => {
    for (const text of [
      'tonight 8am',
      'tomorrow morning 9pm',
      'tonight at 12',
      'tomorrow morning at 12',
      'noon at 3',
      'noon 12am',
      'tomorrow night 12am',
      'tonight 12pm',
      'tomorrow night 12pm',
      'tomorrow evening 12pm',
    ]) {
      expect(at(text)).toBeNull()
    }
  })
  it('gives nothing for tonight once that time has passed', () => {
    expect(parseWhen('tonight at 8', new Date(2026, 10, 10, 21, 0))).toBeNull()
  })
  it('gives nothing for text it does not fully understand or for the past', () => {
    for (const text of [
      '',
      'later',
      'tomorrow lunch-ish',
      '25:00',
      '13pm',
      'feb 30',
      'today 7am',
      'in 3 hours tomorrow',
    ]) {
      expect(at(text)).toBeNull()
    }
  })
})
