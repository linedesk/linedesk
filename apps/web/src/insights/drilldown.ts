// The narrow inbox view for an Insights number. Keep classification aligned with apps/api/src/insights.ts.
import type { Booking, Call, TranscriptSegment } from '@linedesk/db/types'
import { parseTs } from '../time.ts'

export const insightMetrics = ['answered', 'missed', 'booked', 'messages', 'transferred', 'other', 'spam'] as const
export type InsightMetric = (typeof insightMetrics)[number]
export type InsightFilter = { metric: InsightMetric; from: string; to: string; zone: string }
const validDay = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const date = new Date(`${s}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s
}

export function insightFilter(query: string): InsightFilter | undefined {
  const p = new URLSearchParams(query)
  const metric = insightMetrics.find(m => m === p.get('insight'))
  const from = p.get('from') ?? ''
  const to = p.get('to') ?? ''
  const zone = p.get('zone') ?? ''
  if (!metric || !validDay(from) || !validDay(to) || from > to || !zone) return undefined
  try {
    // i18n-ignore: Validate an IANA time zone; no text is displayed.
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
  } catch {
    return undefined
  }
  return { metric, from, to, zone }
}

export function insightHash({ metric, from, to, zone }: InsightFilter): string {
  return `#calls?${new URLSearchParams({ insight: metric, from, to, zone })}`
}

type Outcome = Exclude<InsightMetric, 'answered'>
export function insightOutcome(call: Call, spoke: boolean, hasBooking: boolean): Outcome | null {
  if (
    call.deleted_at !== null ||
    call.source !== 'phone' ||
    call.direction !== 'in' ||
    call.from_own_number ||
    call.status !== 'completed'
  )
    return null
  if (call.outcome === 'spam') return 'spam'
  if (call.outcome === 'hangup' && !spoke) return 'missed'
  if (call.outcome === 'booked' || hasBooking) return 'booked'
  if (call.outcome === 'transferred' || call.transfer_result === 'connected') return 'transferred'
  if (call.outcome === 'message' || call.outcome === 'callback') return 'messages'
  return 'other'
}

/** Compare local calendar dates, not fixed 24-hour intervals; DST does not change the date membership. */
export function matchingInsightCalls(
  calls: readonly Call[],
  bookings: readonly Booking[],
  segments: ReadonlyMap<string, TranscriptSegment[]>,
  filter: InsightFilter,
): Call[] {
  const booked = new Set(
    bookings.filter(b => b.call_id && b.status !== 'cancelled').map(b => `${b.workspace_id}:${b.call_id}`),
  )
  // Fixed machine-readable Gregorian date components, not user-facing formatting.
  // i18n-ignore: Fixed Gregorian Latin-digit components for machine date comparisons.
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone: filter.zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return calls.filter(c => {
    const outcome = insightOutcome(
      c,
      (segments.get(c.id) ?? []).some(s => s.speaker === 'agent' || s.speaker === 'human'),
      booked.has(`${c.workspace_id}:${c.id}`),
    )
    if (
      !outcome ||
      (filter.metric === 'answered' ? outcome === 'missed' || outcome === 'spam' : outcome !== filter.metric)
    )
      return false
    const date = parseTs(c.started_at)
    if (!Number.isFinite(date.getTime())) return false
    const parts = day.formatToParts(date)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? ''
    const local = `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`
    return local >= filter.from && local <= filter.to
  })
}
