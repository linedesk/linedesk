// The data move of migration 0202 (LIN-964, the template model), replayed as the file stands: every assistant without
// a prompt gets the Book appointments template when it can book (a connected calendar that is on, with a duration or an
// appointment type), else Take messages, with the template's own variables from the settings; an assistant with a
// prompt keeps it. It runs on a temporary copy of assistants in a transaction that is rolled back: nothing else sees it.
import { readFileSync } from 'node:fs'
import { TEMPLATE_TEXTS } from '@linedesk/actions'
import { appointment_types, assistant_calendars, calendar_connections } from '@linedesk/db'
import { eq, sql } from 'drizzle-orm'
import { beforeAll, expect, test } from 'vitest'
import { db } from '../src/db.ts'
import { createWorkspace, type Workspace } from './helpers.ts'

const migration = readFileSync(
  new URL('../../../packages/db/migrations/0202_assistant_prompt_backfill.sql', import.meta.url),
  'utf8',
)

type Row = { id: string; template: string | null; prompt: string | null; variables: { name: string; value: string }[] }

let booking: Workspace
let plain: Workspace
let disconnected: Workspace
let own: Workspace
beforeAll(async () => {
  ;[booking, plain, disconnected, own] = await Promise.all([
    createWorkspace('Brightwater Plumbing & Heating'),
    createWorkspace('Plain Plumbing'),
    createWorkspace('Disconnected Plumbing'),
    createWorkspace('Own Prompt Plumbing'),
  ])
})

/** Runs the migration on a temporary copy of these assistants as an install had them, then rolls back. */
async function migrated(setup: (tx: Tx) => Promise<void>): Promise<Map<string, Row>> {
  let rows: Row[] = []
  const rollback = new Error('rollback')
  await db
    .transaction(async tx => {
      await tx.execute(
        sql.raw('CREATE TEMP TABLE "assistants" (LIKE public."assistants" INCLUDING DEFAULTS) ON COMMIT DROP'),
      )
      const ids = [booking, plain, disconnected, own].map(w => w.assistant.id)
      await tx.execute(sql`INSERT INTO pg_temp."assistants" SELECT * FROM public."assistants" WHERE "id" IN ${ids}`)
      // Before the template model: no prompt, no template, no variables; one owner already wrote a prompt.
      await tx.execute(sql`UPDATE pg_temp."assistants" SET "prompt" = NULL, "template" = NULL, "variables" = '[]'`)
      await tx.execute(
        sql`UPDATE pg_temp."assistants" SET "prompt" = 'My own prompt.', "variables" = '[{"name":"business_name","value":"Mine"}]' WHERE "id" = ${own.assistant.id}`,
      )
      await tx.execute(
        sql`UPDATE pg_temp."assistants" SET "name" = ' Maya ', "business_profile" = '{"hours":"Mon-Fri 7-5","address":"2210 SE Division St"}' WHERE "id" = ${booking.assistant.id}`,
      )
      await setup(tx)
      await tx.execute(sql.raw(migration))
      rows = (await tx.execute(sql`SELECT "id", "template", "prompt", "variables" FROM pg_temp."assistants"`))
        .rows as Row[]
      throw rollback
    })
    .catch(e => {
      if (e !== rollback) throw e
    })
  return new Map(rows.map(r => [r.id, r]))
}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

test('an assistant that can book gets Book appointments, the others Take messages; an own prompt stays', async () => {
  const rows = await migrated(async tx => {
    // Booking: its calendar has a duration. Plain: its calendar is off. Disconnected: the account needs a reconnect.
    await tx
      .update(assistant_calendars)
      .set({ duration_min: 30 })
      .where(eq(assistant_calendars.id, booking.assistantCalendar.id))
    await tx
      .update(assistant_calendars)
      .set({ enabled: false, duration_min: 30 })
      .where(eq(assistant_calendars.id, plain.assistantCalendar.id))
    await tx
      .update(assistant_calendars)
      .set({ duration_min: 30 })
      .where(eq(assistant_calendars.id, disconnected.assistantCalendar.id))
    await tx
      .update(calendar_connections)
      .set({ status: 'needs_reconnect' })
      .where(eq(calendar_connections.id, disconnected.connection.id))
  })
  expect(rows.get(booking.assistant.id)).toEqual({
    id: booking.assistant.id,
    template: 'book_appointments',
    prompt: TEMPLATE_TEXTS.book_appointments.text,
    variables: [
      { name: 'assistant_name', value: 'Maya' },
      { name: 'business_name', value: 'Brightwater Plumbing & Heating' },
      { name: 'opening_hours', value: 'Mon-Fri 7-5' },
      { name: 'business_address', value: '2210 SE Division St' },
    ],
  })
  for (const ws of [plain, disconnected]) {
    const row = rows.get(ws.assistant.id)!
    expect(row.template).toBe('take_messages')
    expect(row.prompt).toBe(TEMPLATE_TEXTS.take_messages.text)
  }
  expect(rows.get(own.assistant.id)).toMatchObject({
    prompt: 'My own prompt.',
    variables: [{ name: 'business_name', value: 'Mine' }],
  })
})

test('without a duration, an enabled appointment type of the workspace makes it Book appointments', async () => {
  const rows = await migrated(async tx => {
    await tx
      .insert(appointment_types)
      .values({ id: 'at_backfill', workspace_id: plain.id, name: 'Repair', duration_min: 60 })
  })
  expect(rows.get(plain.assistant.id)?.template).toBe('book_appointments')
  // An assistant that already has the template's variables keeps their values.
  expect(rows.get(plain.assistant.id)?.variables.map(v => v.name)).toEqual([
    'assistant_name',
    'business_name',
    'opening_hours',
    'business_address',
  ])
})

test('the variables an assistant already has keep their value; the missing ones are added', async () => {
  const rows = await migrated(async tx => {
    await tx.execute(
      sql`UPDATE pg_temp."assistants" SET "variables" = '[{"name":"business_name","value":"Brightwater"},{"name":"promo","value":"10%"}]' WHERE "id" = ${plain.assistant.id}`,
    )
  })
  expect(rows.get(plain.assistant.id)?.variables).toEqual([
    { name: 'business_name', value: 'Brightwater' },
    { name: 'promo', value: '10%' },
    { name: 'assistant_name', value: plain.assistant.name },
    { name: 'opening_hours', value: '' },
    { name: 'business_address', value: '' },
  ])
})
