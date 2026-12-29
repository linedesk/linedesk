import type { ClosedDay, DerivedDay } from '@linedesk/actions'
import type { Closure, HolidayCalendar } from '@linedesk/db/types'
import { describe, expect, test } from 'vitest'
import {
  addDays,
  closureState,
  derivedAfter,
  shortDate,
  todayIn,
  upcomingDays,
  withChange,
  withDays,
} from './closedDaysModel.ts'

// Every date here is fixed: `now` is an instant, `today` a date string, so neither the machine's time zone nor the
// current date changes a result.

const day = (date: string, name = '', more: Partial<ClosedDay> = {}): ClosedDay => ({
  date,
  name,
  start: null,
  end: null,
  ...more,
})

describe('todayIn', () => {
  // 2026-01-01 05:30 UTC: still New Year's Eve in Los Angeles, already New Year's Day in Tokyo.
  const now = Date.parse('2026-01-01T05:30:00Z')

  test("is the date in the workspace's time zone, not UTC's", () => {
    expect(todayIn('UTC', now)).toBe('2026-01-01')
    expect(todayIn('America/Los_Angeles', now)).toBe('2025-12-31')
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-01-01')
  })

  test('changes date at local midnight', () => {
    // Midnight in New York (UTC−5 in winter) is 05:00 UTC.
    expect(todayIn('America/New_York', Date.parse('2026-03-02T04:59:59Z'))).toBe('2026-03-01')
    expect(todayIn('America/New_York', Date.parse('2026-03-02T05:00:00Z'))).toBe('2026-03-02')
    // Ahead of UTC: Auckland (UTC+13 in its summer) is already on the next day.
    expect(todayIn('Pacific/Auckland', Date.parse('2026-01-15T11:00:00Z'))).toBe('2026-01-16')
  })

  test('falls back to the UTC date for a time zone Intl does not know', () => {
    expect(todayIn('Not/AZone', now)).toBe('2026-01-01')
  })
})

describe('addDays', () => {
  test('crosses a month end', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  })

  test('crosses a year end, both ways', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08')
  })

  test('is the same date for 0, and is not moved by a clock change', () => {
    expect(addDays('2026-07-04', 0)).toBe('2026-07-04')
    // US daylight saving starts on 2026-03-08: a whole day is still a whole day.
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
  })
})

describe('withDays', () => {
  test('merges the added days, sorted by date', () => {
    const days = [day('2026-12-25', 'Christmas'), day('2026-07-03', 'Day before')]
    expect(withDays(days, [day('2026-11-26', 'Thanksgiving'), day('2026-01-01', 'New Year')]).map(d => d.date)).toEqual(
      ['2026-01-01', '2026-07-03', '2026-11-26', '2026-12-25'],
    )
  })

  test('adds no duplicate: a date already in the list keeps its entry', () => {
    const own = day('2026-12-24', 'Christmas Eve', { start: '08:00', end: '12:00' })
    const merged = withDays([own], [day('2026-12-24', 'Added again'), day('2026-12-31', 'New Year’s Eve')])
    expect(merged).toEqual([own, day('2026-12-31', 'New Year’s Eve')])
  })

  test('leaves the lists it is given as they were', () => {
    const days = [day('2026-12-25')]
    const added = [day('2026-01-01')]
    withDays(days, added)
    expect(days).toEqual([day('2026-12-25')])
    expect(added).toEqual([day('2026-01-01')])
  })
})

describe('closureState', () => {
  const closure: Closure = { from: '2026-12-24', until: '2027-01-02', greeting: '' }

  test('scheduled before the first day', () => {
    expect(closureState(closure, '2026-12-23')).toBe('scheduled')
  })

  test('on from the first through the last day, across the year end', () => {
    expect(closureState(closure, '2026-12-24')).toBe('on')
    expect(closureState(closure, '2026-12-31')).toBe('on')
    expect(closureState(closure, '2027-01-01')).toBe('on')
    expect(closureState(closure, '2027-01-02')).toBe('on')
  })

  test('ended after the last day', () => {
    expect(closureState(closure, '2027-01-03')).toBe('ended')
  })

  test('a one-day closure is on only that day', () => {
    const one: Closure = { from: '2026-07-04', until: '2026-07-04', greeting: '' }
    expect(closureState(one, '2026-07-03')).toBe('scheduled')
    expect(closureState(one, '2026-07-04')).toBe('on')
    expect(closureState(one, '2026-07-05')).toBe('ended')
  })
})

describe('shortDate', () => {
  test("without the year in today's year", () => {
    expect(shortDate('2026-11-26', '2026-01-10')).toBe('Thu, Nov 26')
  })

  test('with the year in another year', () => {
    expect(shortDate('2027-01-05', '2026-12-28')).toBe('Tue, Jan 5, 2027')
    expect(shortDate('2025-12-31', '2026-01-02')).toBe('Wed, Dec 31, 2025')
  })

  test('is the date as written, whatever the time zone', () => {
    // The first and the last day of a year stay on their date (no shift by the machine's offset).
    expect(shortDate('2026-01-01', '2026-06-01')).toBe('Thu, Jan 1')
    expect(shortDate('2026-12-31', '2026-06-01')).toBe('Thu, Dec 31')
  })
})

const calendar = (more: Partial<HolidayCalendar> = {}): HolidayCalendar => ({
  on: true,
  country: 'US',
  state: 'OR',
  off: [],
  changes: [],
  ...more,
})

describe('withChange', () => {
  test('adds a change, sorted by date', () => {
    const before = calendar({
      changes: [{ date: '2026-12-25', name: 'Christmas Day', open: true, start: null, end: null }],
    })
    const next = withChange(before, '2026-11-26', {
      date: '2026-11-26',
      name: 'Thanksgiving Day',
      open: false,
      start: '08:00',
      end: '12:00',
    })
    expect(next.changes.map(c => c.date)).toEqual(['2026-11-26', '2026-12-25'])
    // The calendar it was given is unchanged.
    expect(before.changes).toHaveLength(1)
  })

  test("replaces that date's change, and null removes it", () => {
    const before = calendar({
      changes: [
        { date: '2026-11-26', name: 'Thanksgiving Day', open: true, start: null, end: null },
        { date: '2026-12-25', name: 'Christmas Day', open: true, start: null, end: null },
      ],
    })
    const hours = { date: '2026-11-26', name: 'Thanksgiving Day', open: false, start: '09:00', end: '13:00' }
    expect(withChange(before, '2026-11-26', hours).changes).toEqual([hours, before.changes[1]])
    expect(withChange(before, '2026-11-26', null).changes).toEqual([before.changes[1]])
    // Keeps the rest of the calendar.
    expect(withChange(before, '2026-11-26', null)).toMatchObject({ on: true, country: 'US', state: 'OR', off: [] })
  })
})

describe('derivedAfter', () => {
  const thanksgiving: DerivedDay = {
    date: '2026-11-26',
    name: 'Thanksgiving Day',
    start: null,
    end: null,
    source: 'holiday',
    key: 'Thanksgiving Day',
  }
  const christmas: DerivedDay = {
    date: '2026-12-25',
    name: 'Christmas Day',
    start: null,
    end: null,
    source: 'holiday',
    key: 'Christmas Day',
  }
  const repeat: DerivedDay = {
    date: '2027-07-03',
    name: 'Day before',
    start: null,
    end: null,
    source: 'repeat',
    key: '2026-07-03',
  }
  const derived = [thanksgiving, christmas, repeat]

  test('keeps every day when nothing changed', () => {
    expect(derivedAfter(derived, calendar())).toEqual(derived)
  })

  test('drops the holidays when the calendar is off, but keeps the repeats', () => {
    expect(derivedAfter(derived, calendar({ on: false }))).toEqual([repeat])
  })

  test('drops a holiday the business is open on (by name, every year)', () => {
    expect(derivedAfter(derived, calendar({ off: ['Christmas Day'] }))).toEqual([thanksgiving, repeat])
  })

  test("drops a date opened this year and puts in a date's changed hours", () => {
    const next = calendar({
      changes: [
        { date: '2026-11-26', name: 'Thanksgiving Day', open: false, start: '08:00', end: '12:00' },
        { date: '2027-07-03', name: 'Day before', open: true, start: null, end: null },
      ],
    })
    expect(derivedAfter(derived, next)).toEqual([{ ...thanksgiving, start: '08:00', end: '12:00' }, christmas])
  })
})

describe('upcomingDays', () => {
  test('own days from today, derived days and opened days, by date', () => {
    const own = [day('2026-06-01', 'Past'), day('2026-12-24', 'Christmas Eve', { yearly: true })]
    const derived: DerivedDay[] = [
      {
        date: '2026-11-26',
        name: 'Thanksgiving Day',
        start: '08:00',
        end: '12:00',
        source: 'holiday',
        key: 'Thanksgiving Day',
      },
    ]
    const cal = calendar({
      changes: [
        { date: '2026-11-26', name: 'Thanksgiving Day', open: false, start: '08:00', end: '12:00' },
        { date: '2026-12-25', name: 'Christmas Day', open: true, start: null, end: null },
        { date: '2026-01-01', name: 'New Year’s Day', open: true, start: null, end: null },
      ],
    })
    const days = upcomingDays(own, derived, cal, '2026-11-01')
    expect(days.map(d => [d.date, d.kind, d.yearly, d.changed])).toEqual([
      ['2026-11-26', 'holiday', false, true],
      ['2026-12-24', 'own', true, false],
      ['2026-12-25', 'opened', false, true],
    ])
  })
})
