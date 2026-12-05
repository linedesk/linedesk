import { expect, test } from 'vitest'
import {
  addSpan,
  canAddSpan,
  changeSpan,
  closeDay,
  copyDay,
  dayProblem,
  dayRows,
  hoursChanged,
  hoursProblem,
  openDay,
  removeSpan,
  spansOf,
  timeOptionLabel,
  timeOptions,
  weekdayName,
  weekSummary,
} from './businessHoursModel.ts'

const weekdays = [1, 2, 3, 4, 5].map(weekday => ({ weekday, start: '07:00', end: '18:00' }))

const lunchBreak = [1, 2, 3, 4, 5].flatMap(weekday => [
  { weekday, start: '08:00', end: '12:00' },
  { weekday, start: '13:00', end: '17:00' },
])

test('the week as form rows and back', () => {
  const rows = dayRows(weekdays)
  expect(rows).toHaveLength(7)
  expect(rows.find(d => d.weekday === 0)).toEqual({ weekday: 0, spans: [] })
  expect(rows.find(d => d.weekday === 1)).toEqual({ weekday: 1, spans: [{ start: '07:00', end: '18:00' }] })
  expect(spansOf(rows)).toEqual(weekdays)
})

test('a day keeps all its ranges, sorted by start, in and out', () => {
  const shuffled = [...lunchBreak].reverse()
  const rows = dayRows(shuffled)
  expect(rows.find(d => d.weekday === 3)!.spans).toEqual([
    { start: '08:00', end: '12:00' },
    { start: '13:00', end: '17:00' },
  ])
  expect(spansOf(rows)).toEqual(lunchBreak)
  // Ranges typed out of order are saved in order.
  const typed = rows.map(d => (d.weekday === 1 ? { ...d, spans: [...d.spans].reverse() } : d))
  expect(
    spansOf(typed)
      .filter(s => s.weekday === 1)
      .map(s => s.start),
  ).toEqual(['08:00', '13:00'])
})

test('changed only when the open hours differ', () => {
  const rows = dayRows(weekdays)
  expect(hoursChanged(weekdays, rows)).toBe(false)
  expect(
    hoursChanged(
      weekdays,
      rows.map(d => (d.weekday === 6 ? openDay(d) : d)),
    ),
  ).toBe(true)
  expect(hoursChanged(lunchBreak, dayRows(lunchBreak))).toBe(false)
  expect(
    hoursChanged(
      lunchBreak,
      dayRows(lunchBreak).map(d => (d.weekday === 2 ? removeSpan(d, 1) : d)),
    ),
  ).toBe(true)
})

test('editing a day: open at 8 to 5, add a range after the last, remove, close', () => {
  const closed = { weekday: 6, spans: [] }
  const opened = openDay(closed)
  expect(opened.spans).toEqual([{ start: '08:00', end: '17:00' }])
  const two = addSpan(opened)
  expect(two.spans).toEqual([
    { start: '08:00', end: '17:00' },
    { start: '18:00', end: '22:00' },
  ])
  expect(addSpan({ weekday: 1, spans: [{ start: '08:00', end: '22:00' }] }).spans[1]).toEqual({
    start: '23:00',
    end: '24:00',
  })
  expect(canAddSpan({ weekday: 1, spans: [{ start: '08:00', end: '24:00' }] })).toBe(false)
  expect(canAddSpan(closed)).toBe(false)
  expect(changeSpan(two, 1, { end: '20:00' }).spans[1]).toEqual({ start: '18:00', end: '20:00' })
  expect(removeSpan(two, 0).spans).toEqual([{ start: '18:00', end: '22:00' }])
  expect(closeDay(two).spans).toEqual([])
})

test('copy a day to the picked days only', () => {
  const rows = dayRows(lunchBreak)
  const copied = copyDay(rows, 1, [6, 0])
  expect(copied.find(d => d.weekday === 6)!.spans).toEqual(rows.find(d => d.weekday === 1)!.spans)
  expect(copied.find(d => d.weekday === 0)!.spans).toHaveLength(2)
  expect(copied.find(d => d.weekday === 2)).toEqual(rows.find(d => d.weekday === 2))
  // A copy, not the same objects: changing Saturday later leaves Monday alone.
  expect(copied.find(d => d.weekday === 6)!.spans[0]).not.toBe(rows.find(d => d.weekday === 1)!.spans[0])
})

test('half-hour options from midnight to midnight', () => {
  const options = timeOptions()
  expect(options).toHaveLength(49)
  expect(options[0]).toEqual({ value: '00:00', label: 'Midnight' })
  expect(options[48]).toEqual({ value: '24:00', label: 'Midnight' })
  expect(timeOptionLabel('12:00')).toBe('Noon')
  // Intl puts a narrow no-break space before AM/PM.
  expect(timeOptionLabel('07:30')).toMatch(/^7:30\sAM$/)
  expect(timeOptionLabel('18:00')).toMatch(/^6:00\sPM$/)
})

test('weekday names and the week in one line', () => {
  expect(weekdayName(0)).toBe('Sunday')
  expect(weekdayName(1, 'short')).toBe('Mon')
  const summary = weekSummary(dayRows(weekdays)).replace(/\s/g, ' ')
  expect(summary).toBe('Mon–Fri 7:00 AM–6:00 PM')
  expect(weekSummary(dayRows([]))).toBe('Closed every day')
})

test('every range must end after it starts, and ranges of a day must not overlap', () => {
  const rows = dayRows(lunchBreak)
  expect(hoursProblem(rows)).toBeNull()
  const backwards = rows.map(d => (d.weekday === 2 ? changeSpan(d, 1, { start: '18:00', end: '17:00' }) : d))
  expect(hoursProblem(backwards)).toBe('Each time range must end after it starts.')
  expect(hoursProblem(backwards.map(d => (d.weekday === 2 ? closeDay(d) : d)))).toBeNull()
  const overlapping = {
    weekday: 1,
    spans: [
      { start: '13:00', end: '17:00' },
      { start: '08:00', end: '13:30' },
    ],
  }
  expect(dayProblem(overlapping)).toBe("Time ranges on the same day can't overlap.")
  // Touching is fine: one ends when the next starts.
  expect(
    dayProblem({
      weekday: 1,
      spans: [
        { start: '08:00', end: '12:00' },
        { start: '12:00', end: '17:00' },
      ],
    }),
  ).toBeNull()
})

test('the week in one line lists every range of a day', () => {
  const summary = weekSummary(dayRows([...lunchBreak, { weekday: 6, start: '09:00', end: '12:00' }])).replace(
    /\s/g,
    ' ',
  )
  expect(summary).toBe('Mon–Fri 8:00 AM–Noon, 1:00 PM–5:00 PM · Sat 9:00 AM–Noon')
})
