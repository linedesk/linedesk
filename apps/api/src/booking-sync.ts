// Upcoming appointments read back from the calendars (job BOOKINGS_SYNC, every 15 minutes): when the owner moves or
// deletes an event in Google Calendar or Outlook, the booking follows. Asked for instead of pushed, so it needs no public
// address. Not for Cal.com and Calendly: there a moved booking gets a new id and the old one reads as cancelled.
import { CalendarError } from '@linedesk/calendar'
import { assistant_calendars, bookings, calendar_connections, organization } from '@linedesk/db'
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne } from 'drizzle-orm'
import { providerFor } from './calendar-connections.ts'
import { db } from './db.ts'
import type { HandlerCtx } from './handler-context.ts'

const DAY_MS = 86_400_000

// shortcut: one request per upcoming booking, one after the other; ask per calendar and time window once a run takes minutes.
export async function syncBookings(ctx: Pick<HandlerCtx, 'calendars'> = {}, now = new Date().toISOString()) {
  const rows = await db
    .select({ booking: bookings, calendarId: assistant_calendars.external_id, connectionId: calendar_connections.id })
    .from(bookings)
    .innerJoin(assistant_calendars, eq(assistant_calendars.id, bookings.calendar_id))
    .innerJoin(calendar_connections, eq(calendar_connections.id, assistant_calendars.connection_id))
    .innerJoin(organization, eq(organization.id, bookings.workspace_id))
    .where(
      and(
        ne(bookings.status, 'cancelled'),
        gt(bookings.start_at, now),
        isNotNull(bookings.external_event_id),
        eq(calendar_connections.status, 'connected'),
        inArray(calendar_connections.provider, ['google', 'microsoft']),
        isNull(organization.disabledAt),
      ),
    )
    .orderBy(asc(bookings.start_at))
  const result = { moved: 0, cancelled: 0, failed: 0 }
  for (const connectionId of new Set(rows.map(r => r.connectionId))) {
    const group = rows.filter(r => r.connectionId === connectionId)
    try {
      const { provider } = await providerFor(db, ctx, group[0]!.booking.workspace_id, connectionId)
      for (const { booking, calendarId } of group) {
        const event = await provider.getEvent(calendarId, booking.external_event_id!).catch(e => {
          if (e instanceof CalendarError) throw e
          // An answer that cannot be read is about this event only: the account's other bookings go on.
          console.warn(`bookings: event of ${booking.id} not read: ${String(e)}`)
          return 'unreadable' as const
        })
        if (event === 'unreadable') {
          result.failed++
          continue
        }
        // "Not found" is also the answer for a calendar the account lost access to: that cancels nothing.
        if (!event && !(await provider.listCalendars()).some(c => c.id === calendarId)) continue
        const gone = !event || event.cancelled
        if (!gone) {
          const length = Date.parse(event.end) - Date.parse(event.start)
          const same = event.start === iso(booking.start_at) && event.end === iso(booking.end_at)
          // An event made all-day has no time to take over.
          if (same || length <= 0 || length >= DAY_MS) continue
        }
        const changed = await db
          .update(bookings)
          .set(gone ? { status: 'cancelled' } : { status: 'rescheduled', start_at: event.start, end_at: event.end })
          // Changed in Linedesk since it was read: that change wins.
          .where(and(eq(bookings.id, booking.id), eq(bookings.version, booking.version)))
          .returning({ id: bookings.id })
        if (changed.length) result[gone ? 'cancelled' : 'moved']++
      }
    } catch (e) {
      // The calendar is busy, down or refuses: its bookings stay as they are until the next run.
      result.failed++
      console.warn(`bookings: calendar account ${connectionId} not read: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return result
}

const iso = (at: string) => new Date(at).toISOString()
