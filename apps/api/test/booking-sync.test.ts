// Upcoming bookings follow their events in the calendar (booking-sync.ts), read through the real Google and Outlook
// adapters from a calendar in memory.
import { createGoogleCalendar, createMicrosoftCalendar } from '@linedesk/calendar'
import { bookings, calendar_connections } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { beforeEach, expect, test } from 'vitest'
import { syncBookings } from '../src/booking-sync.ts'
import { db } from '../src/db.ts'
import { createWorkspace, type Workspace } from './helpers.ts'

type Event = {
  id: string
  status: string
  start: { dateTime?: string; date?: string }
  end: { dateTime?: string; date?: string }
}

const START = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3 * 86_400_000)
const hour = (n: number) => new Date(START.getTime() + n * 3_600_000).toISOString()

let ws: Workspace
let events: Map<string, Event>
let calendars: string[]
/** Runs while the calendar is asked for an event, before its answer. */
let whileReading: () => Promise<unknown>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const google = (async (input: string) => {
  const { pathname } = new URL(input)
  if (pathname.endsWith('/calendarList')) return json({ items: calendars.map(id => ({ id })) })
  await whileReading()
  const event = calendars.includes('primary') && events.get(pathname.split('/').at(-1)!)
  return event ? json(event) : json({ error: { message: 'Not Found' } }, 404)
}) as typeof fetch
const sync = () =>
  syncBookings({
    calendars: {
      oauth: () => null,
      provider: () => createGoogleCalendar({ accessToken: async () => 't', fetch: google }),
    },
  })

async function booked(values: Partial<typeof bookings.$inferInsert> = {}) {
  const id = `bk_${crypto.randomUUID().slice(0, 8)}`
  const event = `ev_${id}`
  await db.insert(bookings).values({
    id,
    workspace_id: ws.id,
    start_at: hour(0),
    end_at: hour(1),
    calendar_id: ws.assistantCalendar.id,
    external_event_id: event,
    ...values,
  })
  events.set(event, { id: event, status: 'confirmed', start: { dateTime: hour(0) }, end: { dateTime: hour(1) } })
  return { id, event: events.get(event)! }
}
async function stored(id: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id))
  return { status: b!.status, start: new Date(b!.start_at).toISOString(), end: new Date(b!.end_at).toISOString() }
}
const unchanged = { status: 'confirmed', start: hour(0), end: hour(1) }

beforeEach(async () => {
  await db.delete(bookings)
  ws = await createWorkspace('Brightwater Plumbing & Heating')
  events = new Map()
  calendars = ['primary']
  whileReading = async () => {}
})

test('a moved event moves its booking, a deleted one cancels it, and the others stay', async () => {
  const [moved, deleted, purged, same] = [await booked(), await booked(), await booked(), await booked()]
  Object.assign(moved.event, { start: { dateTime: hour(24) }, end: { dateTime: hour(26) } })
  deleted.event.status = 'cancelled'
  events.delete(purged.event.id)

  expect(await sync()).toEqual({ moved: 1, cancelled: 2, failed: 0 })
  expect(await stored(moved.id)).toEqual({ status: 'rescheduled', start: hour(24), end: hour(26) })
  expect((await stored(deleted.id)).status).toBe('cancelled')
  expect((await stored(purged.id)).status).toBe('cancelled')
  expect(await stored(same.id)).toEqual(unchanged)
  // Nothing left to do: a second run writes nothing.
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
})

test('a calendar that is down, or that the account lost access to, cancels nothing', async () => {
  const { id } = await booked()
  whileReading = async () => {
    throw new TypeError('fetch failed')
  }
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 1 })
  whileReading = async () => {}
  calendars = ['another']
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
  expect(await stored(id)).toEqual(unchanged)
})

test('an event made all-day keeps the booked time', async () => {
  const { id, event } = await booked()
  Object.assign(event, { start: { date: hour(0).slice(0, 10) }, end: { date: hour(24).slice(0, 10) } })
  await sync()
  expect(await stored(id)).toEqual(unchanged)
})

test('a booking changed in Linedesk while its event is read keeps that change', async () => {
  const { id, event } = await booked()
  Object.assign(event, { start: { dateTime: hour(24) }, end: { dateTime: hour(25) } })
  whileReading = () =>
    db
      .update(bookings)
      .set({ start_at: hour(5), end_at: hour(6) })
      .where(eq(bookings.id, id))
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
  expect(await stored(id)).toMatchObject({ start: hour(5), end: hour(6) })
})

test('an event that cannot be read does not stop the others of its account', async () => {
  const broken = await booked()
  const deleted = await booked({ start_at: hour(2), end_at: hour(3) })
  Object.assign(broken.event, { start: undefined })
  deleted.event.status = 'cancelled'
  expect(await sync()).toEqual({ moved: 0, cancelled: 1, failed: 1 })
  expect(await stored(broken.id)).toEqual(unchanged)
})

test('Calendly is left out: the old id of a moved booking reads as cancelled there', async () => {
  const { id, event } = await booked()
  event.status = 'cancelled'
  await db
    .update(calendar_connections)
    .set({ provider: 'calendly' })
    .where(eq(calendar_connections.workspace_id, ws.id))
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
  expect(await stored(id)).toEqual(unchanged)
})

test('past and cancelled bookings are not asked for', async () => {
  await booked({ start_at: hour(-96), end_at: hour(-95) })
  await booked({ status: 'cancelled' })
  whileReading = async () => {
    throw new Error('asked')
  }
  expect(await sync()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
})

test('Outlook: a moved event moves its booking, a deleted one cancels it, a lost calendar changes nothing', async () => {
  await db
    .update(calendar_connections)
    .set({ provider: 'microsoft' })
    .where(eq(calendar_connections.workspace_id, ws.id))
  const [moved, cancelled, deleted, same] = [await booked(), await booked(), await booked(), await booked()]
  // Graph gives times without a zone and with seven decimals.
  const at = (n: number) => ({ dateTime: hour(n).replace('Z', '0000'), timeZone: 'UTC' })
  const outlook = new Map([
    [moved.event.id, { start: at(24), end: at(26), isCancelled: false }],
    [cancelled.event.id, { start: at(0), end: at(1), isCancelled: true }],
    [same.event.id, { start: at(0), end: at(1), isCancelled: false }],
  ])
  const graph = (async (input: string) => {
    const { pathname } = new URL(input)
    if (pathname.endsWith('/me/calendars')) return json({ value: calendars.map(id => ({ id })) })
    const id = pathname.split('/').at(-1)!
    const event = calendars.includes('primary') && outlook.get(id)
    return event ? json({ id, ...event }) : json({ error: { code: 'ErrorItemNotFound' } }, 404)
  }) as typeof fetch
  const syncOutlook = () =>
    syncBookings({
      calendars: {
        oauth: () => null,
        provider: () => createMicrosoftCalendar({ accessToken: async () => 't', fetch: graph }),
      },
    })

  calendars = ['another']
  expect(await syncOutlook()).toEqual({ moved: 0, cancelled: 0, failed: 0 })
  expect(await stored(deleted.id)).toEqual(unchanged)

  calendars = ['primary']
  expect(await syncOutlook()).toEqual({ moved: 1, cancelled: 2, failed: 0 })
  expect(await stored(moved.id)).toEqual({ status: 'rescheduled', start: hour(24), end: hour(26) })
  expect((await stored(cancelled.id)).status).toBe('cancelled')
  expect((await stored(deleted.id)).status).toBe('cancelled')
  expect(await stored(same.id)).toEqual(unchanged)
})
