// What a call takes from the assistant's settings besides the prompt builder (assistant-template.ts): the business
// info (Global instructions), the greeting outside business hours, the booking tools' lines, what earlier calls taught
// about the caller, and how numbers are read. apps/agent/src/prompt.ts re-exports it.
import type { Assistant, Contact } from '@linedesk/db/types'
import type { BookingContext, CallerHistory } from './calls.ts'

/** The business hours as a call sees them (call.start's businessHours). */
export type BusinessHours = { openNow: boolean; summary: string; closure?: { greeting: string } }

/** +15035550142 → "503 555 0142", the way a voice reads a number digit group by digit group. */
export function spokenNumber(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164)
  return m ? `${m[1]} ${m[2]} ${m[3]}` : e164.replace(/^\+/, '')
}

/** +15035550142 → "+1 503 555 0142", the way the app shows numbers. */
export const displayNumber = (e164: string) => (/^\+1\d{10}$/.test(e164) ? `+1 ${spokenNumber(e164)}` : e164)

// i18n-ignore: text the assistant reads on calls (rule 11), moved unchanged from apps/agent; not UI
export const FALLBACK_GREETING = 'Thanks for calling. How can I help?'

const line = (label: string, value?: string) => (value ? `${label}: ${value}` : null)

/** The older structured fields (before free-text instructions). */
function businessFacts({ business_profile: p }: Pick<Assistant, 'business_profile'>): string {
  return [
    line('About', p.description),
    line('Services', p.services?.filter(s => s.trim()).join(', ')),
    line('Service area', p.service_area),
    line('Address', p.address),
    line('Hours', p.hours),
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * What the business told the assistant (the Global instructions): its free-text instructions, or the older structured
 * fields.
 */
export function businessKnowledge(assistant: Pick<Assistant, 'business_profile'>): string {
  const instructions = assistant.business_profile.instructions?.trim()
  return instructions || businessFacts(assistant)
}

/**
 * Outside business hours an assistant greets with its outside greeting, where it has one; in vacation or closure mode
 * with the closure's greeting.
 */
export function forHours(assistant: Assistant | null, hours: BusinessHours | null | undefined): Assistant | null {
  if (!assistant || !hours || hours.openNow) return assistant
  // Vacation or closure mode has its own greeting; empty: the outside-hours one.
  return {
    ...assistant,
    greeting: hours.closure?.greeting.trim() || assistant.greeting_outside?.trim() || assistant.greeting,
  }
}

/** Whether the assistant may offer booking changes on this call; an API of an older version did not say, so no. */
export const canChangeBookings = (booking: BookingContext) => booking.canChangeBookings === true

type BookingType = BookingContext['appointmentTypes'][number]

/** How the details a type needs are said; an API of an older version did not list the name, which it always wanted. */
const DETAIL_LABEL = { name: 'name', phone: 'phone number', email: 'email address', address: 'address' } as const

/**
 * "- Repair visit (60 minutes), id at_1. Use when: the caller needs a repair. Before booking ask for: name, address."
 * `callerNumber`: caller ID gave the number, which the API puts on the booking, so it is not asked for.
 */
export function typeLine(t: BookingType, callerNumber = false): string {
  const condition = t.instruction?.trim()
  const wanted: BookingType['required_fields'] =
    t.instruction === undefined && !t.required_fields.includes('name')
      ? ['name', ...t.required_fields]
      : t.required_fields
  const fields = callerNumber ? wanted.filter(f => f !== 'phone') : wanted
  return [
    `- ${t.name} (${t.duration_min} min, id ${t.id})`,
    condition ? `: use when ${condition}.` : '.',
    fields.length
      ? ` Ask for: ${fields.map(f => DETAIL_LABEL[f]).join(', ')}.`
      : ' Nothing to ask for beyond the reason.',
  ].join('')
}

/** "- Office, id acal_1. Use when: no other calendar fits. (default)" */
export function calendarLine(c: BookingContext['calendars'][number]): string {
  const condition = c.instruction.trim()
  return `- ${c.name} (id ${c.id})${condition ? `: use when ${condition}` : ''}${c.is_default ? ' (default)' : ''}.`
}

/** Delimiters around what callers and the team wrote; removed from that text so it cannot read as one. */
const CALLER_TAGS = /<\s*\/?\s*caller_(?:notes|history|details)\b[^>]*>/gi

/** The longest contact note the assistant gets; longer ones are cut. */
export const CALLER_NOTE_MAX_CHARS = 2000

/** The contact's note as one line of plain text (whitespace collapsed, our delimiters removed, capped); null when there is none. */
export function callerNoteOf(contact: Pick<Contact, 'note'> | null | undefined): string | null {
  const note = contact?.note?.replace(CALLER_TAGS, ' ').replace(/\s+/g, ' ').trim()
  if (!note) return null
  const chars = [...note]
  return chars.length > CALLER_NOTE_MAX_CHARS ? `${chars.slice(0, CALLER_NOTE_MAX_CHARS - 1).join('')}…` : note
}

/**
 * Text from outside the business's own settings (a name callers gave, a greeting filled in with what the
 * business's system said about the caller) as one quoted line of data: no quotes or line breaks of its own,
 * so it cannot close the quote and read as an instruction. `max` cuts it.
 */
export function quotedData(text: string, max = Number.POSITIVE_INFINITY): string {
  const line = text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/["“”„«»]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  return `"${line.slice(0, max).trim()}"`
}

/** One line of the caller's history, from call records: delimiters removed, whitespace collapsed. */
const historyText = (text: string) => text.replace(CALLER_TAGS, ' ').replace(/\s+/g, ' ').trim()

// i18n-ignore: text the assistant reads on calls (rule 11), moved unchanged from apps/agent; not UI
export function historyLines(history: CallerHistory): string[] {
  const calls = history.recentCalls.map(c => {
    const parts = [
      c.title,
      c.summary,
      c.outcome ? `Outcome: ${c.outcome}.` : null,
      c.openSteps.length ? `Open next steps: ${c.openSteps.join('; ')}.` : null,
    ]
    return `- Call on ${c.when}: ${historyText(parts.filter(Boolean).join(' ')) || 'no summary'}`
  })
  const bookings = history.upcomingBookings.map(
    b => `- Appointment on ${b.when} (day ${b.date})${b.type ? `: ${historyText(b.type)}` : ''}`,
  )
  return [
    ...(calls.length ? ['Earlier calls, newest first:', ...calls] : []),
    ...(bookings.length ? ['Upcoming appointments booked under the name on file:', ...bookings] : []),
  ]
}

/**
 * What earlier calls taught about a known caller (the template model's contact memory, LIN-964): the team's note on
 * the contact, then their last calls and upcoming appointments, one line each; null when there is nothing. The prompt
 * builder puts it under its memory heading, only when the assistant's contact memory is on.
 */
export function callerMemoryText(caller: CallerContext | null | undefined): string | null {
  const lines = [callerNoteOf(caller), ...(caller?.history ? historyLines(caller.history) : [])].filter(
    (line): line is string => !!line,
  )
  return lines.length ? lines.join('\n') : null
}

/**
 * The caller as a call sees them: the matched contact's name, note and number (caller ID), and their history.
 * `nameConfirmed`: the name was given or confirmed by the team (for a transfer's briefing).
 */
export type CallerContext = Pick<Contact, 'name' | 'note'> & {
  phone?: string | null
  nameConfirmed?: boolean
  history?: CallerHistory | null
  /** A test room (the web app's test call, a call test): no caller ID, by design. */
  testCall?: boolean
}
