// The day a caller names, worked out in code: models count weekdays wrong ("next Wednesday" a day off), so the
// tools take the caller's words and this turns them into a date, or into a question when they can mean two days.
export type Day = { date: string } | { ask: string } | { unknown: string }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

export const addDays = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + days, 12)).toISOString().slice(0, 10)
}
const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay()
/** "Wednesday, November 18": how a date is said back to the caller. */
export const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })

/** Today in a time zone, YYYY-MM-DD. */
export const todayIn = (timeZone: string, now = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/**
 * The day `said` names, from `today` (YYYY-MM-DD): a date (YYYY-MM-DD, "November 17", "11/17"), "today",
 * "tomorrow", "the day after tomorrow", a weekday ("Wednesday", "this Wednesday": the coming one), "the 17th" (the
 * coming one), "this week" / "next week" (its Monday, or with `end` its Sunday). "next Wednesday" can mean this week's
 * or the following week's: then the caller is asked.
 */
export function resolveDay(said: string, today: string, { end = false } = {}): Day {
  const s = said
    .trim()
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^(on|for) /, '')
    // A time is not part of the day: "November 16 at 7 AM", "Monday 9am".
    .replace(/ (at|around|by) .*$/, '')
    .replace(/ \d{1,2}(:\d{2})? ?(am|pm)$/, '')
    .trim()

  // "Monday, November 16th", "Monday the 16th": the date decides; a weekday that does not fit it is asked back.
  const lead = s.match(/^(sunday|monday|tuesday|wednesday|thursday|friday|saturday) (.+)$/)
  if (lead) {
    const inner = resolveDay(lead[2]!, today, { end })
    if ('date' in inner) {
      const named = lead[1]!
      if (WEEKDAYS[weekdayOf(inner.date)] === named) return inner
      return {
        ask: `${dayLabel(inner.date)} is not a ${named[0]!.toUpperCase()}${named.slice(1)}. Ask the caller which day they mean, then call this again with it.`,
      }
    }
  }
  if (s === 'today' || s === 'tonight') return { date: today }
  if (s === 'tomorrow') return { date: addDays(today, 1) }
  if (s === 'the day after tomorrow' || s === 'day after tomorrow') return { date: addDays(today, 2) }

  const week = s.match(/^(this|next) week$/)
  if (week) {
    const monday = addDays(today, -((weekdayOf(today) + 6) % 7) + (week[1] === 'next' ? 7 : 0))
    return { date: end ? addDays(monday, 6) : week[1] === 'this' && !end ? today : monday }
  }

  const weekday = s.match(/^(this |next |coming |this coming )?([a-z]+)$/)
  const index = weekday ? WEEKDAYS.indexOf(weekday[2]!) : -1
  if (weekday && index >= 0) {
    const ahead = (index - weekdayOf(today) + 7) % 7
    const coming = addDays(today, ahead || (weekday[1]?.trim() === 'this' ? 0 : 7))
    if (weekday[1]?.trim() !== 'next') return { date: coming }
    const following = addDays(coming, 7)
    return {
      ask: `"${said.trim()}" can mean ${dayLabel(coming)} or ${dayLabel(following)}. Ask the caller which one, then call this again with that date.`,
    }
  }

  const dayOfMonth = s.match(/^(?:the )?(\d{1,2})(?:st|nd|rd|th)?$/)
  if (dayOfMonth) {
    const day = Number(dayOfMonth[1])
    for (const months of [0, 1, 2]) {
      const [y, m] = today.split('-').map(Number)
      const date = new Date(Date.UTC(y!, m! - 1 + months, day, 12))
      const iso = date.toISOString().slice(0, 10)
      if (date.getUTCDate() === day && iso >= today) return { date: iso }
    }
  }

  const date = parseDate(s, today)
  if (date) return { date }
  return {
    unknown: `Could not tell which day "${said.trim()}" is. Ask the caller for the date (like "Tuesday" or "November 17").`,
  }
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

/** "2026-11-14", "11/14/2026", "November 14th 2026", "Nov 14" (year from today) → "2026-11-14"; null when not a real date. */
export function parseDate(said: string, today: string): string | null {
  const s = said.trim().toLowerCase().replace(/,/g, ' ')
  const thisYear = Number(today.slice(0, 4))
  let y: number | undefined
  let m: number | undefined
  let d: number | undefined
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const us = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/)
  const words = s.match(
    /^(?:the\s+)?(?:([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+))(?:\s+(\d{2,4}))?$/,
  )
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  else if (us) [m, d, y] = [Number(us[1]), Number(us[2]), us[3] ? Number(us[3]) : thisYear]
  else if (words) {
    const month = (words[1] ?? words[4])!
    const index = MONTHS.findIndex(name => name.startsWith(month.slice(0, 3)) && month.length >= 3)
    if (index < 0) return null
    m = index + 1
    d = Number(words[2] ?? words[3])
    y = words[5] ? Number(words[5]) : thisYear
  } else return null
  if (y! < 100) y = y! + (y! > (thisYear % 100) + 1 ? 1900 : 2000)
  const date = new Date(Date.UTC(y!, m! - 1, d!))
  if (date.getUTCMonth() !== m! - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}
