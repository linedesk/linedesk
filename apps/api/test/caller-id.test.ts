// The caller ID names the caller in every country (the contact's name, the team's note, the history): Germany and
// Australia have no STIR/SHAKEN, so the carrier's check is not read at all (LIN-956).
import { appointment_types, assistants, bookings, calls, contacts } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'
import { db } from '../src/db.ts'
import { act, agent, createWorkspace } from './helpers.ts'

const id = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`
const callRow = async (callId: string) => (await db.select().from(calls).where(eq(calls.id, callId)))[0]!

/** A workspace whose contact Linda Park has a note, an earlier call and an upcoming booking. */
async function knownCaller() {
  const ws = await createWorkspace('Brightwater Plumbing & Heating')
  await db
    .update(contacts)
    .set({ name: 'Linda Park', name_source: 'member', note: 'Gate code 4411' })
    .where(eq(contacts.id, ws.contact.id))
  const typeId = id('at')
  await db.insert(appointment_types).values({ id: typeId, workspace_id: ws.id, name: 'Repair visit', duration_min: 60 })
  const start = new Date(Date.now() + 2 * 86_400_000).toISOString()
  await db.insert(bookings).values({
    id: id('bk'),
    workspace_id: ws.id,
    contact_id: ws.contact.id,
    appointment_type_id: typeId,
    start_at: start,
    end_at: new Date(Date.parse(start) + 3_600_000).toISOString(),
    status: 'confirmed',
    title: 'Repair visit · Linda Park',
  })
  return ws
}

type Started = {
  callId: string
  contact: { id: string; name: string | null; note: string | null; phone: string; name_source: string | null } | null
  callerHistory: unknown
}
const start = async (ws: { number: string; contact: { phone: string } }, extra: Record<string, unknown> = {}) => {
  const res = await act(agent(), 'call.start', { from: ws.contact.phone, to: ws.number, ...extra })
  expect(res.status, JSON.stringify(res.body)).toBe(200)
  return res.body.data as Started
}

test('the caller ID names the caller: name, note and history', async () => {
  const ws = await knownCaller()
  const data = await start(ws)
  expect(data.contact).toMatchObject({ id: ws.contact.id, name: 'Linda Park', note: 'Gate code 4411', name_source: 'member' })
  expect(data.callerHistory).toMatchObject({ recentCalls: expect.any(Array), upcomingBookings: expect.any(Array) })
  expect(await callRow(data.callId)).toMatchObject({ contact_id: ws.contact.id, caller_attestation: null })
})

test('an attestation an older agent still sends and a stored "verified_caller_only" are ignored', async () => {
  const ws = await knownCaller()
  await db
    .update(assistants)
    .set({ behaviours: { verified_caller_only: true } })
    .where(eq(assistants.workspace_id, ws.id))
  const data = await start(ws, { attestation: 'none' })
  expect(data.contact).toMatchObject({ name: 'Linda Park', note: 'Gate code 4411' })
  expect(await callRow(data.callId)).toMatchObject({ caller_attestation: null })
})

test("the carrier's spam flag is kept on the call; a simulated call is always named and never flagged by a phone", async () => {
  const ws = await knownCaller()
  const flagged = await start(ws, { spamLikely: true })
  expect(await callRow(flagged.callId)).toMatchObject({ spam_likely: true })
  const plain = await start(ws)
  expect(await callRow(plain.callId)).toMatchObject({ spam_likely: false })
  const simulated = await start(ws, { source: 'simulated' })
  expect(simulated.contact).toMatchObject({ name: 'Linda Park' })
  expect(await callRow(simulated.callId)).toMatchObject({ spam_likely: false })
})
