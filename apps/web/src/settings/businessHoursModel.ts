// Business hours without React: the week as rows of the form, and back to what businessHours.set takes.
// A day holds any number of time ranges (8–12 and 13–17 for a lunch break); none: closed.
import { type BusinessHoursSpan, DEFAULT_BUSINESS_DAY } from '@linedesk/actions'
import { fmt } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'

/** One opening time range of a day, wall-clock `HH:MM` (24:00 is the end of the day). */
export type TimeSpan = { start: string; end: string }
/** One weekday of the form: its ranges in the order shown; empty when closed. */
export type DayHours = { weekday: number; spans: TimeSpan[] }

/** Monday first, as a US small business reads its week. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const
export const DEFAULT_SPAN = DEFAULT_BUSINESS_DAY

/** 7:00 AM, 12:30 PM, Midnight, Noon (the clock in the active language: 07:30 in German). */
export function timeOptionLabel(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const { t } = i18n()
  if (h === 24 || (h === 0 && m === 0)) return t('settings.hours.midnight')
  if (h === 12 && m === 0) return t('settings.hours.noon')
  return fmt().time(Date.UTC(2000, 0, 1, h, m), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
}

/** Every half hour from 00:00 to 24:00, labelled in the active language. */
export const timeOptions = () =>
  Array.from({ length: 49 }, (_, i) => {
    const value = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`
    return { value, label: timeOptionLabel(value) }
  })

/** The opening times (no 24:00) and closing times (no 00:00) to pick from. */
export const startTimeOptions = () => timeOptions().filter(o => o.value !== '24:00')
export const endTimeOptions = () => timeOptions().filter(o => o.value !== '00:00')

/** A weekday (0 Sunday … 6 Saturday) in the active language: "Monday", or "Mon" when short. */
export const weekdayName = (weekday: number, width: 'long' | 'short' = 'long') =>
  // 2023-01-01 was a Sunday.
  fmt().dateTime(Date.UTC(2023, 0, 1 + weekday, 12), { weekday: width, timeZone: 'UTC' })

const byStart = (a: TimeSpan, b: TimeSpan) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)
export const sortedSpans = (spans: readonly TimeSpan[]): TimeSpan[] => [...spans].sort(byStart)

/** One row per weekday (0 Sunday … 6 Saturday), each with its ranges sorted by start; a day without any is closed. */
export function dayRows(spans: readonly BusinessHoursSpan[]): DayHours[] {
  return [0, 1, 2, 3, 4, 5, 6].map(weekday => ({
    weekday,
    spans: sortedSpans(spans.filter(s => s.weekday === weekday).map(({ start, end }) => ({ start, end }))),
  }))
}

/** What businessHours.set takes: every range, by weekday and start. */
export const spansOf = (days: readonly DayHours[]): BusinessHoursSpan[] =>
  [...days]
    .sort((a, b) => a.weekday - b.weekday)
    .flatMap(d => sortedSpans(d.spans).map(({ start, end }) => ({ weekday: d.weekday, start, end })))

export function hoursChanged(saved: readonly BusinessHoursSpan[], days: readonly DayHours[]): boolean {
  const key = (spans: readonly BusinessHoursSpan[]) =>
    spans
      .map(s => `${s.weekday} ${s.start} ${s.end}`)
      .sort()
      .join('|')
  return key(saved) !== key(spansOf(days))
}

/** What is wrong with one day's ranges, in words for the user: a range that ends before it starts, or two that overlap. */
export function dayProblem(day: DayHours): string | null {
  const { t } = i18n()
  if (day.spans.some(s => s.end <= s.start)) return t('settings.hours.closingBeforeOpening')
  const sorted = sortedSpans(day.spans)
  if (sorted.some((s, i) => i > 0 && s.start < sorted[i - 1]!.end)) return t('settings.hours.overlap')
  return null
}

/** Why the hours cannot be saved, in words for the user; null when they can. */
export const hoursProblem = (days: readonly DayHours[]): string | null =>
  days.map(dayProblem).find(p => p !== null) ?? null

// Editing a day (pure, so the grid and the tests share them).

const minutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
const DAY_END = 24 * 60

/** Opens a closed day with the default hours, 8:00 AM–5:00 PM. */
export const openDay = (day: DayHours): DayHours => ({ ...day, spans: [{ ...DEFAULT_SPAN }] })
export const closeDay = (day: DayHours): DayHours => ({ ...day, spans: [] })

/** Whether one more range fits after the day's last one. */
export const canAddSpan = (day: DayHours): boolean =>
  day.spans.length > 0 && Math.max(...day.spans.map(s => minutes(s.end))) < DAY_END

/** Adds a range after the day's last one: an hour after it ends, four hours long (cut at midnight). */
export function addSpan(day: DayHours): DayHours {
  if (!canAddSpan(day)) return day
  const lastEnd = Math.max(...day.spans.map(s => minutes(s.end)))
  const start = Math.min(lastEnd + 60, DAY_END - 30)
  return { ...day, spans: [...day.spans, { start: clock(start), end: clock(Math.min(start + 240, DAY_END)) }] }
}

export const removeSpan = (day: DayHours, index: number): DayHours => ({
  ...day,
  spans: day.spans.filter((_, i) => i !== index),
})

export const changeSpan = (day: DayHours, index: number, change: Partial<TimeSpan>): DayHours => ({
  ...day,
  spans: day.spans.map((s, i) => (i === index ? { ...s, ...change } : s)),
})

/** Gives each of the `to` weekdays the ranges of `from` (sorted). */
export function copyDay(days: readonly DayHours[], from: number, to: readonly number[]): DayHours[] {
  const spans = sortedSpans(days.find(d => d.weekday === from)?.spans ?? [])
  return days.map(d => (to.includes(d.weekday) && d.weekday !== from ? { ...d, spans: spans.map(s => ({ ...s })) } : d))
}

/** The open days, days with the same hours grouped: ["Mon–Fri 8:00 AM–Noon, 1:00 PM–5:00 PM", "Sat 8:00 AM–Noon"]; none when closed every day. */
export function weekGroups(days: readonly DayHours[]): string[] {
  const groups: { first: number; last: number; text: string }[] = []
  for (const weekday of WEEK_ORDER) {
    const day = days.find(d => d.weekday === weekday)
    if (!day?.spans.length) continue
    const text = fmt().list(
      sortedSpans(day.spans).map(s =>
        i18n().t('settings.hours.range', { start: timeOptionLabel(s.start), end: timeOptionLabel(s.end) }),
      ),
      { type: 'unit', style: 'short' },
    )
    const prev = groups.at(-1)
    if (prev && prev.text === text && WEEK_ORDER.indexOf(prev.last as never) + 1 === WEEK_ORDER.indexOf(weekday))
      prev.last = weekday
    else groups.push({ first: weekday, last: weekday, text })
  }
  const { t } = i18n()
  return groups.map(g =>
    g.first === g.last
      ? t('settings.hours.summaryDay', { day: weekdayName(g.first, 'short'), hours: g.text })
      : t('settings.hours.summaryDays', {
          first: weekdayName(g.first, 'short'),
          last: weekdayName(g.last, 'short'),
          hours: g.text,
        }),
  )
}

/** The week in one line: "Mon–Fri 7:00 AM–6:00 PM · Sat 8:00 AM–Noon". */
export function weekSummary(days: readonly DayHours[]): string {
  const groups = weekGroups(days)
  return groups.length ? groups.join(' · ') : i18n().t('settings.hours.closedEveryDay')
}
