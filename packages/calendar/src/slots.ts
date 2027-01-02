// Free appointment slots = working hours − busy intervals (± buffer) − minimum notice, inside the
// search window and the type's booking horizon. Pure: no I/O, no clock, no vendor code.
// Field names match the database rows, so rows can be passed in as they are.
import { addDays, localDate, weekdayOf, zonedTimeToInstant } from './zoned-time.ts'

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
export const DEFAULT_STEP_MIN = 30

/** Two instants as ISO 8601 strings; `end` is exclusive. */
export type Interval = { start: string; end: string }
/**
 * Open hours on one weekday (0 = Sunday … 6 = Saturday), wall-clock `HH:MM`. Several per day are allowed.
 * `end_time` must be after `start_time` (`24:00` = end of day): hours cannot cross midnight.
 */
export type WorkingHours = { weekday: number; start_time: string; end_time: string }
/** Replaces the weekly hours on `date` (`YYYY-MM-DD`). Without times (both null) the day is closed. */
export type HoursException = { date: string; start_time: string | null; end_time: string | null }
/**
 * `buffer_before_min`: free time kept between the end of a busy interval and the start of a slot;
 * `buffer_after_min`: between the end of a slot and the next busy interval. Without them, `buffer_min`
 * counts on both sides (rows from before the two fields).
 */
export type SlotRules = {
  duration_min: number
  buffer_min: number
  buffer_before_min?: number
  buffer_after_min?: number
  min_notice_hours: number
  max_days_ahead: number
}

/** The free time kept before and after a slot, in minutes. */
export const buffersOf = (type: SlotRules) => ({
  before: type.buffer_before_min ?? type.buffer_min,
  after: type.buffer_after_min ?? type.buffer_min,
})

export interface FindSlotsInput {
  /** IANA time zone the working hours are written in. */
  timeZone: string
  hours: readonly WorkingHours[]
  exceptions: readonly HoursException[]
  appointmentType: SlotRules
  /** Existing bookings and provider free/busy. Order and overlaps do not matter. */
  busy: readonly Interval[]
  /** Slots lie completely inside this window. */
  window: Interval
  now: string
  /** Distance between slot starts, counted from the start of each configured open period. */
  stepMin?: number
  /** Return at most this many slots (the earliest ones). */
  limit?: number
}

type Span = { start: number; end: number }

function toInstant(iso: string) {
  const instant = Date.parse(iso)
  if (Number.isNaN(instant)) throw new RangeError(`invalid instant ${iso}`)
  return instant
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$|^24:00(:00)?$/

function assertTimeRange(label: string, start: string, end: string) {
  if (!TIME.test(start) || !TIME.test(end)) throw new RangeError(`${label}: ${start}–${end} is not a valid time range`)
  if (end.slice(0, 5) <= start.slice(0, 5)) throw new RangeError(`${label}: end ${end} must be after start ${start} (hours cannot cross midnight)`)
}

/** Throws a RangeError for input the engine cannot give a correct answer for. */
function assertValid({ hours, exceptions, appointmentType: type, stepMin = DEFAULT_STEP_MIN, limit }: FindSlotsInput) {
  if (!(type.duration_min > 0)) throw new RangeError('duration_min must be positive')
  if (!(stepMin > 0)) throw new RangeError('stepMin must be positive')
  if (limit !== undefined && !(limit > 0)) throw new RangeError('limit must be positive')
  for (const field of ['buffer_min', 'min_notice_hours', 'max_days_ahead'] as const) {
    if (!(type[field] >= 0)) throw new RangeError(`${field} must not be negative`)
  }
  for (const field of ['buffer_before_min', 'buffer_after_min'] as const) {
    const value = type[field]
    if (value !== undefined && !(value >= 0)) throw new RangeError(`${field} must not be negative`)
  }
  for (const h of hours) {
    if (!Number.isInteger(h.weekday) || h.weekday < 0 || h.weekday > 6) throw new RangeError(`weekday ${h.weekday} must be 0 (Sunday) to 6`)
    assertTimeRange(`working hours on weekday ${h.weekday}`, h.start_time, h.end_time)
  }
  for (const e of exceptions) {
    if (e.start_time === null && e.end_time === null) continue
    if (e.start_time === null || e.end_time === null) throw new RangeError(`exception on ${e.date}: needs both times or none`)
    assertTimeRange(`exception on ${e.date}`, e.start_time, e.end_time)
  }
}

/** The open periods of one local date as instants: its exceptions if it has any, else the weekly hours. */
function openPeriods(date: string, { timeZone, hours, exceptions }: FindSlotsInput): Span[] {
  const dayExceptions = exceptions.filter(e => e.date === date)
  const ranges = dayExceptions.length ? dayExceptions : hours.filter(h => h.weekday === weekdayOf(date))
  return ranges.flatMap(r => r.start_time && r.end_time
    ? [{ start: zonedTimeToInstant(date, r.start_time, timeZone), end: zonedTimeToInstant(date, r.end_time, timeZone) }]
    : [])
}

/** Continuous openings in instant order: adjacent ranges are one opening, even across local midnight. */
function continuousOpenings(periods: readonly Span[]): Span[] {
  const openings: Span[] = []
  for (const period of [...periods].sort((a, b) => a.start - b.start)) {
    if (period.end <= period.start) continue // an opening wholly inside a skipped DST hour
    const last = openings.at(-1)
    if (last && period.start <= last.end) last.end = Math.max(last.end, period.end)
    else openings.push({ ...period })
  }
  return openings
}

/** The span in which slots may lie: window ∩ [now + notice, end of the last bookable local day). */
function bookableSpan({ timeZone, appointmentType: type, window, now }: FindSlotsInput): Span {
  const nowInstant = toInstant(now)
  const dayAfterLast = addDays(localDate(nowInstant, timeZone), type.max_days_ahead + 1)
  return {
    start: Math.max(toInstant(window.start), nowInstant + type.min_notice_hours * HOUR_MS),
    end: Math.min(toInstant(window.end), zonedTimeToInstant(dayAfterLast, '00:00', timeZone)),
  }
}

/** Free slots, earliest first. Empty when nothing fits. Throws a RangeError for invalid input. */
export function findSlots(input: FindSlotsInput): Interval[] {
  assertValid(input)
  const { timeZone, appointmentType: type, limit = Infinity } = input
  const duration = type.duration_min * MINUTE_MS
  const step = (input.stepMin ?? DEFAULT_STEP_MIN) * MINUTE_MS
  // A slot may start `before` after a busy interval ends, and must end `after` before the next one starts.
  const buffers = buffersOf(type)
  const blocked = input.busy.map(b => ({
    start: toInstant(b.start) - buffers.after * MINUTE_MS,
    end: toInstant(b.end) + buffers.before * MINUTE_MS,
  }))
  const isFree = (start: number) => blocked.every(b => start + duration <= b.start || start >= b.end)
  const bookable = bookableSpan(input)

  if (bookable.start >= bookable.end) return []
  const starts = new Set<number>()
  const lastDate = localDate(bookable.end, timeZone)
  const periodsByDate = new Map<string, Span[]>()
  const periodsOn = (date: string) => {
    let periods = periodsByDate.get(date)
    if (!periods) {
      periods = openPeriods(date, input).filter(p => p.end > p.start)
      periodsByDate.set(date, periods)
    }
    return periods
  }
  // Keep each day's configured start grids, but allow a slot to finish in a touching or overlapping opening.
  // The hours are stored as separate rows at midnight, so look ahead far enough for the day's last slot to end.
  // Only look ahead as far as needed; a search for a few slots can still stop after the first day.
  for (let date = localDate(bookable.start, timeZone); date <= lastDate && starts.size < limit; date = addDays(date, 1)) {
    const periods = periodsOn(date)
    if (!periods.length) continue
    const lastEnd = periods.reduce((latest, period) => Math.max(latest, period.end), bookable.start)
    const through = localDate(Math.min(bookable.end, lastEnd + duration), timeZone)
    const coverage = [...periods]
    for (let next = addDays(date, 1); next <= through; next = addDays(next, 1)) {
      coverage.push(...periodsOn(next))
    }
    const openings = continuousOpenings(coverage)
    for (const period of periods) {
      const closing = openings.find(o => o.start <= period.start && o.end >= period.end)?.end ?? period.end
      for (let start = period.start; start < period.end && start + duration <= closing; start += step) {
        if (start >= bookable.start && start + duration <= bookable.end && isFree(start)) starts.add(start)
      }
    }
  }
  return [...starts].sort((a, b) => a - b).slice(0, limit)
    .map(start => ({ start: new Date(start).toISOString(), end: new Date(start + duration).toISOString() }))
}

/**
 * When a type may be booked, relative to the business hours: inside them (the default), outside them,
 * or at any time of any day.
 */
export type BookWhen = 'business_hours' | 'outside_business_hours' | 'any_time'

const WHOLE_DAY = { start_time: '00:00', end_time: '24:00' }

/** The parts of a day (`00:00`–`24:00`) not covered by `ranges`, in order. */
function gapsOf(ranges: readonly { start_time: string; end_time: string }[]): { start_time: string; end_time: string }[] {
  const sorted = [...ranges].sort((a, b) => a.start_time.localeCompare(b.start_time))
  const gaps: { start_time: string; end_time: string }[] = []
  let from = '00:00'
  for (const r of sorted) {
    const start = r.start_time.slice(0, 5)
    const end = r.end_time.slice(0, 5)
    if (start > from) gaps.push({ start_time: from, end_time: start })
    if (end > from) from = end
  }
  if (from < '24:00') gaps.push({ start_time: from, end_time: '24:00' })
  return gaps
}

/**
 * The hours and exceptions slots of a type are found in, from the business hours and their
 * exceptions: the same for `business_hours`; every day, all day for `any_time`; and for
 * `outside_business_hours` the rest of each day (a closed day is open all day, a day open all day is closed).
 */
export function hoursFor(
  bookWhen: BookWhen,
  hours: readonly WorkingHours[],
  exceptions: readonly HoursException[],
): { hours: WorkingHours[]; exceptions: HoursException[] } {
  if (bookWhen === 'business_hours') return { hours: [...hours], exceptions: [...exceptions] }
  const everyDay = [0, 1, 2, 3, 4, 5, 6]
  if (bookWhen === 'any_time') return { hours: everyDay.map(weekday => ({ weekday, ...WHOLE_DAY })), exceptions: [] }
  const outsideHours = everyDay.flatMap(weekday => gapsOf(hours.filter(h => h.weekday === weekday)).map(g => ({ weekday, ...g })))
  const dates = [...new Set(exceptions.map(e => e.date))]
  const outsideExceptions = dates.flatMap((date): HoursException[] => {
    const open = exceptions.filter(e => e.date === date && e.start_time && e.end_time) as { start_time: string; end_time: string }[]
    const gaps = gapsOf(open)
    return gaps.length ? gaps.map(g => ({ date, ...g })) : [{ date, start_time: null, end_time: null }]
  })
  return { hours: outsideHours, exceptions: outsideExceptions }
}
