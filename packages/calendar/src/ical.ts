// The part of iCalendar (RFC 5545) the CalDAV adapter needs: read the events of a calendar object, with their times
// as instants and their recurrences within a window, and write one event. Not a general parser: properties of
// VEVENT only (alarms and time zone definitions skipped), times in UTC or an IANA TZID; all-day and floating times
// (and a TZID that is no IANA zone) are read in the business's time zone.
import { addDays, weekdayOf, zonedTimeToInstant } from './zoned-time.ts'
import type { Interval } from './slots.ts'

type Prop = { name: string; params: Record<string, string>; value: string }

/** A VEVENT as read: its properties by name (the first of each, EXDATE all of them). */
export type VEvent = { props: Map<string, Prop>; exdates: Prop[] }

/** Unfolds the lines (RFC 5545 3.1) and splits each into name, parameters and value. */
function propsOf(text: string): Prop[] {
  const lines = text.replace(/\r\n[ \t]|\n[ \t]/g, '').split(/\r?\n/)
  const props: Prop[] = []
  for (const line of lines) {
    if (!line) continue
    // The value starts at the first colon outside a quoted parameter value.
    let quoted = false
    let colon = -1
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted
      else if (line[i] === ':' && !quoted) {
        colon = i
        break
      }
    }
    if (colon < 0) continue
    const [name, ...params] = line.slice(0, colon).split(';')
    props.push({
      name: name!.toUpperCase(),
      params: Object.fromEntries(
        params.map(p => {
          const eq = p.indexOf('=')
          return [p.slice(0, eq).toUpperCase(), p.slice(eq + 1).replace(/^"|"$/g, '')]
        }),
      ),
      value: line.slice(colon + 1),
    })
  }
  return props
}

/** The VEVENTs of a calendar object; nested components (VALARM) are skipped. */
export function parseEvents(text: string): VEvent[] {
  const events: VEvent[] = []
  let current: VEvent | null = null
  let nested = 0
  for (const prop of propsOf(text)) {
    if (prop.name === 'BEGIN') {
      if (current) nested++
      else if (prop.value.toUpperCase() === 'VEVENT') current = { props: new Map(), exdates: [] }
      continue
    }
    if (prop.name === 'END') {
      if (current && nested) nested--
      else if (current && prop.value.toUpperCase() === 'VEVENT') {
        events.push(current)
        current = null
      }
      continue
    }
    if (!current || nested) continue
    if (prop.name === 'EXDATE') current.exdates.push(prop)
    else if (!current.props.has(prop.name)) current.props.set(prop.name, prop)
  }
  return events
}

export const unescapeText = (value: string) =>
  value.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))

/** A DATE or DATE-TIME as wall clock: date `YYYY-MM-DD`, time `HH:MM:SS` (null for a date), and its zone. */
type Wall = { date: string; time: string | null; zone: 'utc' | 'floating' | string }

function wallOf(prop: Pick<Prop, 'params' | 'value'>, value = prop.value): Wall | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const date = `${m[1]}-${m[2]}-${m[3]}`
  if (!m[4]) return { date, time: null, zone: 'floating' }
  const zone = m[7] ? 'utc' : (prop.params.TZID ?? 'floating')
  return { date, time: `${m[4]}:${m[5]}:${m[6]}`, zone }
}

/** Whether a TZID is an IANA zone this runtime knows, asked once per zone (a refused one costs a throwing formatter). */
const knownZones = new Map<string, boolean>()
function isKnownZone(zone: string): boolean {
  let known = knownZones.get(zone)
  if (known === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone })
      known = true
    } catch {
      known = false
    }
    // A full cache keeps what it knows: a zone it has no room for counts as unknown (the business's zone is used).
    if (knownZones.size >= 1000) return false
    knownZones.set(zone, known)
  }
  return known
}

/**
 * The instant (ms) a wall clock time stands for; floating ones and an unknown TZID (a Windows zone name) in
 * `timeZone`. NaN for a date or time that does not exist (month 13): the caller leaves such an event out.
 */
function instantOf(wall: Wall, timeZone: string): number {
  const time = wall.time ?? '00:00:00'
  const utc = Date.parse(`${wall.date}T${time}Z`)
  if (wall.zone === 'utc' || Number.isNaN(utc)) return utc
  const zone = wall.zone !== 'floating' && isKnownZone(wall.zone) ? wall.zone : timeZone
  if (!isKnownZone(zone)) return utc
  try {
    return zonedTimeToInstant(wall.date, time, zone) + Number(time.slice(6, 8)) * 1000
  } catch {
    return Number.NaN
  }
}

/** An ISO 8601 duration as ms (P1D, PT1H30M, -PT15M; weeks too). */
function durationMs(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim())
  if (!m) return null
  const [, sign, w, d, h, min, s] = m
  const ms =
    ((Number(w ?? 0) * 7 + Number(d ?? 0)) * 24 * 3600 +
      Number(h ?? 0) * 3600 +
      Number(min ?? 0) * 60 +
      Number(s ?? 0)) *
    1000
  return sign === '-' ? -ms : ms
}

/** An event's own span: DTEND, else DURATION, else a day for an all-day event and nothing for a timed one. */
function spanOf(event: VEvent, timeZone: string): { start: Wall; startMs: number; lengthMs: number } | null {
  const dtstart = event.props.get('DTSTART')
  const start = dtstart && wallOf(dtstart)
  if (!start) return null
  const startMs = instantOf(start, timeZone)
  const dtend = event.props.get('DTEND')
  const end = dtend && wallOf(dtend)
  const duration = event.props.get('DURATION')
  const lengthMs = end
    ? instantOf(end, timeZone) - startMs
    : duration
      ? (durationMs(duration.value) ?? 0)
      : start.time
        ? 0
        : 86_400_000
  if (!Number.isFinite(startMs) || !Number.isFinite(lengthMs)) return null
  return { start, startMs, lengthMs: Math.max(0, lengthMs) }
}

/** Free time (TRANSP:TRANSPARENT) and cancelled events take no time. */
const takesTime = (event: VEvent) =>
  event.props.get('TRANSP')?.value.toUpperCase() !== 'TRANSPARENT' &&
  event.props.get('STATUS')?.value.toUpperCase() !== 'CANCELLED'

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
/** RRULE parts expanded here; a rule with others is read as "every day" (busy too often rather than double-booked). */
const UNDERSTOOD = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'WKST'])
/** Longest span between two occurrences of each FREQ, in days: bounds a COUNT series whose rule is not expanded here. */
const PERIOD_DAYS: Record<string, number> = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }
const MAX_INTERVAL = 1000
const MAX_COUNT = 1_000_000
/** No series is followed further than this from its DTSTART (days, about 400 years). */
const MAX_SPAN_DAYS = 146_000

/**
 * How many occurrences one availability check may compute, over all events of all calendars. The calendar is the
 * member's (and invitations reach it from anyone), so a hostile series must not hold up the API.
 */
export const MAX_OCCURRENCES_PER_CHECK = 20_000
export type OccurrenceBudget = { left: number }
export class OccurrenceBudgetExceeded extends Error {}
const MAX_DATE_MS = 8.64e15
/** Events in one calendar object, and EXDATE values in one event, that are read at most; more fails the check. */
const MAX_EVENTS_PER_OBJECT = 5000
const MAX_EXDATES_PER_EVENT = 1000

function spend(budget: OccurrenceBudget) {
  budget.left--
  if (budget.left < 0) throw new OccurrenceBudgetExceeded('too many occurrences')
}

function addMonths(date: string, months: number): string | null {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const t = new Date(Date.UTC(y, m - 1 + months, d))
  // The 31st in a month without one has no occurrence (RFC 5545 3.3.10).
  return t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** A whole number from an RRULE part within [min, max], or null when it is missing or no number. */
function wholeNumber(value: string | undefined, min: number, max: number): number | null {
  if (!value || !/^\d+$/.test(value)) return null
  return Math.min(max, Math.max(min, Number(value)))
}

/** Occurrences i in [0, steps) of a DAILY rule with BYDAY (`first` + i·interval on one of `days`); the weekdays repeat every 7 steps. */
function dailyByDayBefore(first: string, interval: number, days: string[], steps: number): number {
  const w0 = weekdayOf(first)
  const hit = (i: number) => days.includes(WEEKDAYS[(w0 + ((i * interval) % 7)) % 7]!)
  const perWeek = [0, 1, 2, 3, 4, 5, 6].filter(hit).length
  let n = Math.floor(steps / 7) * perWeek
  for (let i = Math.floor(steps / 7) * 7; i < steps; i++) if (hit(i)) n++
  return n
}

const POSITIONAL_MONTHLY_BYDAY = /^(\+?[1-4]|-1)(SU|MO|TU|WE|TH|FR|SA)$/

type MonthlyByDay = { pos: number; weekday: number }

/** Single positional BYDAY entry supported for MONTHLY rules (`1`..`4` or `-1` + weekday), else null. */
function parseMonthlyByDay(byDay: string[] | undefined): MonthlyByDay | null {
  if (byDay?.length !== 1) return null
  const match = POSITIONAL_MONTHLY_BYDAY.exec(byDay[0]!)
  if (!match) return null
  return { pos: Number(match[1]), weekday: WEEKDAYS.indexOf(match[2]!) }
}

/**
 * The `pos`-th (`1..4`, or `-1` for the last) occurrence of `weekday` (`0 = SU .. 6 = SA`) in the month `monthsOffset`
 * months after `first`, or null outside years `0001..9999`.
 */
function monthlyPositionalDate(first: string, monthsOffset: number, pos: number, weekday: number): string | null {
  const [y, m] = first.split('-').map(Number) as [number, number]
  const total = y * 12 + (m - 1) + monthsOffset
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  if (year < 1 || year > 9999) return null
  const t = new Date(0)
  let day: number
  if (pos > 0) {
    t.setUTCFullYear(year, month - 1, 1)
    day = 1 + ((weekday - t.getUTCDay() + 7) % 7) + (pos - 1) * 7
  } else {
    t.setUTCFullYear(year, month, 0)
    day = t.getUTCDate() - ((t.getUTCDay() - weekday + 7) % 7)
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * The start dates (wall clock) of a recurring event from `fromDate` (or DTSTART, when later) until `lastDate`, in
 * order. FREQ DAILY, WEEKLY (BYDAY), MONTHLY (DTSTART's day or one positional BYDAY in `1..4` / `-1`) and YEARLY by
 * DTSTART's day, with INTERVAL, COUNT, UNTIL and WKST. Occurrences before `fromDate` are skipped by arithmetic, COUNT
 * included, so a series that started years ago costs no more. Any other rule counts as every day of the series (with
 * COUNT: of the longest the series could last).
 */
function recurrenceDates(
  rule: Record<string, string>,
  first: string,
  fromDate: string,
  lastDate: string,
  budget: OccurrenceBudget,
): string[] {
  const freq = rule.FREQ ?? ''
  const interval = wholeNumber(rule.INTERVAL, 1, MAX_INTERVAL) ?? 1
  const count = wholeNumber(rule.COUNT, 0, MAX_COUNT) ?? Number.POSITIVE_INFINITY
  const ruleUntil = /^\d{8}/.test(rule.UNTIL ?? '')
    ? `${rule.UNTIL!.slice(0, 4)}-${rule.UNTIL!.slice(4, 6)}-${rule.UNTIL!.slice(6, 8)}`
    : null
  const farthest = addDays(first, MAX_SPAN_DAYS)
  let until = [lastDate, farthest, ...(ruleUntil && !Number.isNaN(Date.parse(ruleUntil)) ? [ruleUntil] : [])].sort()[0]!
  const start = fromDate > first ? fromDate : first
  const dates: string[] = []
  if (start > until || count === 0) return dates

  const known = Object.keys(rule).every(k => UNDERSTOOD.has(k)) && freq in PERIOD_DAYS
  const byDay = rule.BYDAY?.split(',').map(d => d.trim().toUpperCase())
  const monthlyByDay = freq === 'MONTHLY' ? parseMonthlyByDay(byDay) : null
  // Plain weekday BYDAY applies to DAILY/WEEKLY; MONTHLY accepts only one positional BYDAY (1..4 or -1).
  const plainByDay = !byDay || byDay.every(d => WEEKDAYS.includes(d))
  if (!known || (!monthlyByDay && (!plainByDay || (byDay && freq !== 'WEEKLY' && freq !== 'DAILY')))) {
    if (Number.isFinite(count)) {
      const seriesEnd = addDays(first, Math.min(count * (PERIOD_DAYS[freq] ?? 366) * interval, MAX_SPAN_DAYS))
      if (seriesEnd < until) until = seriesEnd
    }
    for (let d = start; d <= until; d = addDays(d, 1)) {
      spend(budget)
      dates.push(d)
    }
    return dates
  }

  const skipped = daysBetween(first, start)
  // Weeks start on WKST (Monday by default, RFC 5545 3.3.10); with INTERVAL > 1 it decides which weeks are skipped.
  const wkst = WEEKDAYS.indexOf(rule.WKST?.trim().toUpperCase() ?? '')
  const weekStartDay = wkst < 0 ? 1 : wkst
  const intoWeek = (weekdayOf(first) - weekStartDay + 7) % 7
  const day = Number(first.slice(8, 10))
  // The first step to compute, and how many occurrences came before it (they count towards COUNT).
  let step = 0
  let seen = 0
  if (freq === 'DAILY') {
    step = Math.max(0, Math.floor(skipped / interval) - 1)
    seen = byDay ? dailyByDayBefore(first, interval, byDay, step) : step
  } else if (freq === 'WEEKLY') {
    const days = byDay ?? [WEEKDAYS[weekdayOf(first)]!]
    step = Math.max(0, Math.floor((skipped + intoWeek) / 7 / interval) - 1)
    const firstWeek = WEEKDAYS.filter((d, i) => days.includes(d) && (i - weekStartDay + 7) % 7 >= intoWeek).length
    seen = step === 0 ? 0 : firstWeek + (step - 1) * new Set(days).size
  } else if (monthlyByDay || day <= 28 || !Number.isFinite(count)) {
    // Skipped by month arithmetic. With a COUNT every skipped step must be an occurrence: every month has positions
    // 1..4 and -1 (month 0 counts only when on or after DTSTART) and every day <= 28; without a COUNT none need counting.
    const months =
      (Number(start.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
      Number(start.slice(5, 7)) -
      Number(first.slice(5, 7))
    step = Math.max(0, Math.floor(months / (freq === 'YEARLY' ? 12 : 1) / interval) - 1)
    if (monthlyByDay && step > 0) {
      const firstHit = monthlyPositionalDate(first, 0, monthlyByDay.pos, monthlyByDay.weekday)
      seen = (firstHit !== null && firstHit >= first ? 1 : 0) + step - 1
    } else if (!monthlyByDay && day <= 28) {
      seen = step
    }
  }
  const keep = (date: string) => {
    seen++
    if (seen <= count && date >= start && date <= until) dates.push(date)
  }
  for (const firstStep = step; seen < count; step++) {
    spend(budget)
    if (freq === 'DAILY') {
      const date = addDays(first, step * interval)
      if (date > until) break
      if (!byDay || byDay.includes(WEEKDAYS[weekdayOf(date)]!)) keep(date)
    } else if (freq === 'WEEKLY') {
      const weekStart = addDays(first, step * 7 * interval - intoWeek)
      if (weekStart > until) break
      const days = byDay ?? [WEEKDAYS[weekdayOf(first)]!]
      for (let i = 0; i < 7; i++) {
        const date = addDays(weekStart, i)
        if (date >= first && days.includes(WEEKDAYS[(weekStartDay + i) % 7]!)) keep(date)
      }
    } else {
      const date = monthlyByDay
        ? monthlyPositionalDate(first, step * interval, monthlyByDay.pos, monthlyByDay.weekday)
        : addMonths(first, step * interval * (freq === 'YEARLY' ? 12 : 1))
      if (monthlyByDay && !date) break
      if (date && date > until) break
      if (date && date >= first) keep(date)
      if (step > firstStep + 12 * 400) break
    }
  }
  return dates
}

/** A range change applies to later original occurrences, not to other explicitly specified instances. */
type RangeChange = { from: number; shift: number; wallShift: boolean; lengthMs: number; busy: boolean }
type RangeSeries = { changes: RangeChange[]; moved: Set<number> }

const isRangeChange = (event: VEvent) =>
  event.props.get('RECURRENCE-ID')?.params.RANGE?.toUpperCase() === 'THISANDFUTURE'

const wallMs = (wall: Wall) => Date.parse(`${wall.date}T${wall.time ?? '00:00:00'}Z`)

function rangeChangeOf(event: VEvent, original: Wall, from: number, timeZone: string): RangeChange | null {
  const span = spanOf(event, timeZone)
  const busy = takesTime(event)
  if (!span) return busy ? null : { from, shift: 0, wallShift: false, lengthMs: 0, busy }
  // In the same local calendar, moving an event by a day (or a few hours) keeps that wall-clock difference
  // after a clock change. With different zones, use the difference between the named instants.
  const wallShift =
    original.zone !== 'utc' &&
    original.zone === span.start.zone &&
    (original.time === null) === (span.start.time === null)
  const shift = wallShift ? wallMs(span.start) - wallMs(original) : span.startMs - from
  return { from, shift, wallShift, lengthMs: span.lengthMs, busy }
}

function shiftedStart(wall: Wall, original: number, change: RangeChange, timeZone: string) {
  if (!change.wallShift) return original + change.shift
  const shifted = new Date(wallMs(wall) + change.shift).toISOString()
  return instantOf(
    { ...wall, date: shifted.slice(0, 10), time: wall.time === null ? null : shifted.slice(11, 19) },
    timeZone,
  )
}

/**
 * The times the events of one calendar object take inside `window`. A recurring event the server did not expand is
 * expanded here. RECURRENCE-ID replaces an original occurrence (and later ones for RANGE=THISANDFUTURE); EXDATE
 * removes one. Events with dates that cannot be read are left out. `budget` is shared by every call of one availability
 * check: past it, the check fails with OccurrenceBudgetExceeded instead of computing on.
 */
export function busyOf(
  text: string,
  window: Interval,
  timeZone = 'UTC',
  budget: OccurrenceBudget = { left: MAX_OCCURRENCES_PER_CHECK },
): Interval[] {
  const lo = Date.parse(window.start)
  const hi = Date.parse(window.end)
  const events = parseEvents(text)
  if (events.length > MAX_EVENTS_PER_OBJECT) throw new OccurrenceBudgetExceeded('too many events')
  // Dates (wall clock) that can matter for the window, with a day of margin for zones; anything else is not converted.
  const near = (date: string, from: string, last: string) => date >= from && date <= last
  const windowFrom = new Date(lo - 2 * 86_400_000).toISOString().slice(0, 10)
  const windowLast = new Date(hi + 86_400_000).toISOString().slice(0, 10)
  const out: Interval[] = []
  const moved = new Set<number>()
  // Range changes can affect a query long after their anchor, and their shifted dates can be far from the window.
  const rangeSeries = new Map<string, RangeSeries>()
  for (const event of events) {
    const uid = event.props.get('UID')?.value
    if (uid && isRangeChange(event) && !rangeSeries.has(uid)) rangeSeries.set(uid, { changes: [], moved: new Set() })
  }
  for (const event of events) {
    spend(budget)
    const recurrenceId = event.props.get('RECURRENCE-ID')
    const wall = recurrenceId && wallOf(recurrenceId)
    if (!wall) continue
    const uid = event.props.get('UID')?.value
    const series = uid ? rangeSeries.get(uid) : undefined
    if (series) {
      const from = instantOf(wall, timeZone)
      if (!Number.isFinite(from)) continue
      series.moved.add(from)
      if (isRangeChange(event)) {
        const change = rangeChangeOf(event, wall, from, timeZone)
        if (change) series.changes.push(change)
      }
    } else if (near(wall.date, windowFrom, windowLast)) moved.add(instantOf(wall, timeZone))
  }
  const add = (startMs: number, lengthMs: number) => {
    const endMs = startMs + Math.max(lengthMs, 0)
    // Dates outside what a Date can hold (±275,000 years) are no time anyone books into.
    if (!(Math.abs(startMs) <= MAX_DATE_MS) || !(Math.abs(endMs) <= MAX_DATE_MS)) return
    if (startMs < hi && endMs > lo && endMs > startMs)
      out.push({ start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() })
  }
  for (const event of events) {
    spend(budget)
    const span = spanOf(event, timeZone)
    if (!span) continue
    const rrule = event.props.get('RRULE')
    const busy = takesTime(event)
    if (!rrule || event.props.has('RECURRENCE-ID')) {
      if (busy) add(span.startMs, span.lengthMs)
      continue
    }
    const uid = event.props.get('UID')?.value
    const series = uid ? rangeSeries.get(uid) : undefined
    const ranges = series?.changes ?? []
    if (!busy && !ranges.length) continue
    ranges.sort((a, b) => a.from - b.from)
    const replaced = series?.moved ?? moved
    const rule = Object.fromEntries(
      rrule.value
        .split(';')
        .map(part => part.split('=') as [string, string])
        .map(([k, v]) => [k.toUpperCase(), v ?? '']),
    )
    // Dates around the window, with margin for zones and the event's own length; add drops what does not overlap.
    const fromMs = lo - Math.min(span.lengthMs, MAX_SPAN_DAYS * 86_400_000) - 2 * 86_400_000
    const fromDate = new Date(Math.max(fromMs, Date.parse('0001-01-01T00:00:00Z'))).toISOString().slice(0, 10)
    const lastDate = new Date(hi + 86_400_000).toISOString().slice(0, 10)
    // Excluded dates: convert those near the window (or the original dates of a shifted series).
    const excluded = new Set<number>()
    let exdates = 0
    for (const p of event.exdates) {
      for (const v of p.value.split(',')) {
        if (++exdates > MAX_EXDATES_PER_EVENT) throw new OccurrenceBudgetExceeded('too many excluded dates')
        spend(budget)
        const w = wallOf(p, v)
        if (w && (ranges.length || near(w.date, fromDate, lastDate))) excluded.add(instantOf(w, timeZone))
      }
    }
    // Partition the original recurrence into ranges. Expand each only around the source dates that can reach the
    // window after its shift; keep the original recurrence rule and COUNT, and do not stack multiple shifts.
    for (let i = 0; i <= ranges.length; i++) {
      const change = ranges[i - 1]
      const first = change?.from ?? -Infinity
      const last = ranges[i]?.from ?? Infinity
      if (!(change?.busy ?? busy)) continue
      const lengthMs = change?.lengthMs ?? span.lengthMs
      const shift = change?.shift ?? 0
      // Wall-clock shifts may differ at a clock change: the margins cover zones and the shift's offset change.
      const from = ranges.length
        ? new Date(
            Math.max(
              Date.parse('0001-01-01T00:00:00Z'),
              lo - Math.min(lengthMs, MAX_SPAN_DAYS * 86_400_000) - shift - 2 * 86_400_000,
              first - 2 * 86_400_000,
            ),
          )
            .toISOString()
            .slice(0, 10)
        : fromDate
      const until = ranges.length
        ? new Date(Math.min(hi - shift + 2 * 86_400_000, last + 86_400_000)).toISOString().slice(0, 10)
        : lastDate
      for (const date of recurrenceDates(rule, span.start.date, from, until, budget)) {
        const wall = { ...span.start, date }
        const original = instantOf(wall, timeZone)
        if (original < first || original >= last || excluded.has(original) || replaced.has(original)) continue
        add(change ? shiftedStart(wall, original, change, timeZone) : original, lengthMs)
      }
    }
  }
  return out
}

/** What Linedesk reads back from an event it wrote: title, times, whether it was cancelled. */
export function eventOf(text: string): {
  uid: string
  title: string
  description: string
  location: string | undefined
  start: string
  end: string
  cancelled: boolean
  sequence: number
} | null {
  const event = parseEvents(text)[0]
  const span = event && spanOf(event, 'UTC')
  if (!event || !span) return null
  const text_ = (name: string) => {
    const p = event.props.get(name)
    return p ? unescapeText(p.value) : undefined
  }
  return {
    uid: text_('UID') ?? '',
    title: text_('SUMMARY') ?? '',
    description: text_('DESCRIPTION') ?? '',
    location: text_('LOCATION'),
    start: new Date(span.startMs).toISOString(),
    end: new Date(span.startMs + span.lengthMs).toISOString(),
    cancelled: event.props.get('STATUS')?.value.toUpperCase() === 'CANCELLED',
    sequence: Number(event.props.get('SEQUENCE')?.value) || 0,
  }
}

/**
 * Text as an iCalendar TEXT value: every line break (CRLF, LF and a bare CR) becomes \\n and other control characters
 * go, so a caller's words can never start a property of their own (an ATTENDEE that makes the server send invitations).
 */
const escapeText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/\p{Cc}/gu, c => (c === '\t' ? c : ''))

/** Lines longer than 75 octets are folded (RFC 5545 3.1), never inside a UTF-8 character. */
function fold(line: string): string {
  const bytes = new TextEncoder()
  if (bytes.encode(line).length <= 75) return line
  const parts: string[] = []
  let part = ''
  for (const char of line) {
    const limit = parts.length ? 74 : 75
    if (bytes.encode(part + char).length > limit) {
      parts.push(part)
      part = ''
    }
    part += char
  }
  parts.push(part)
  return parts.join('\r\n ')
}

/** 2030-01-08T18:00:00.000Z → 20300108T180000Z */
export const icalUtc = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')

/** One event as a calendar object. Times in UTC: every client shows them in its own zone. */
export function eventIcs(
  event: {
    uid: string
    title: string
    description: string
    start: string
    end: string
    location?: string
    sequence?: number
  },
  now = new Date(),
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Linedesk//Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${icalUtc(now.toISOString())}`,
    `DTSTART:${icalUtc(event.start)}`,
    `DTEND:${icalUtc(event.end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    `SEQUENCE:${event.sequence ?? 0}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}
