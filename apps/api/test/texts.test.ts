// In-call SMS (LIN-941): a server admin turns them on per workspace, the assistant has its texts, and the
// voice agent texts the caller one of them by name (message.sendText): a fixed text with its variables filled, or one
// it wrote from the instruction. Texts go to the dev provider here (TEXT_MESSAGES_TO_LOG=true): nothing leaves the
// server, the rows show what happened.
import { TEXTS_PER_INSTALL_PER_DAY, TEXTS_PER_WORKSPACE_PER_DAY } from '@linedesk/actions'
import { assistants, calls, contacts, text_messages, workspace_settings } from '@linedesk/db'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { db } from '../src/db.ts'
import { prepareSendText, smsText, textSender } from '../src/texts.ts'
import { act, agent, asServerAdmin, createWorkspace, randomNumber, type Workspace } from './helpers.ts'

const BUSINESS = 'Brightwater Plumbing & Heating'
const BOOKING = {
  id: 'booking',
  name: 'Online booking',
  mode: 'fixed',
  body: 'Book online here: https://brightwater.example/book',
} as const
const APPOINTMENT = {
  id: 'appointment',
  name: 'Appointment',
  mode: 'fixed',
  body: 'Hi {caller_name}, your appointment is on {date}.',
} as const
const DIRECTIONS = {
  id: 'directions',
  name: 'Directions',
  mode: 'assistant',
  instruction: 'Directions to our shop and where to park. Include https://maps.example/x',
} as const
const TEXTS = [BOOKING, APPOINTMENT, DIRECTIONS]
const saved = process.env.TEXT_MESSAGES_TO_LOG
let ws: Workspace

beforeAll(async () => {
  process.env.TEXT_MESSAGES_TO_LOG = 'true'
  vi.spyOn(console, 'log').mockImplementation(() => {})
  ws = await createWorkspace(BUSINESS)
  await turnOn(ws)
  const saved = await act(ws.owner, 'assistant.update', { assistantId: ws.assistant.id, text_templates: TEXTS })
  expect(saved.status).toBe(200)
})
afterAll(() => {
  vi.restoreAllMocks()
  if (saved === undefined) delete process.env.TEXT_MESSAGES_TO_LOG
  else process.env.TEXT_MESSAGES_TO_LOG = saved
})

/**
 * An incoming phone call from `from`, as the agent opens it; its call token runs the agent's actions for it. The
 * workspace's earlier calls end first (still textable for a while), so it is never turned away as busy.
 */
async function startCall(from = randomNumber(), workspace = ws) {
  await hangUpAll(workspace)
  const { status, body } = await act(agent(), 'call.start', { from, to: workspace.number })
  expect(status).toBe(200)
  return { callId: body.data.callId as string, as: agent(workspace.id, body.data.callToken), from, data: body.data }
}
type Started = Awaited<ReturnType<typeof startCall>>
const send = (call: Started, name: string = BOOKING.name, rest: { values?: object; text?: string } = {}) =>
  act(call.as, 'message.sendText', { callId: call.callId, name, ...rest })
/** Ends the workspace's live calls, so the next one is not turned away as busy (too many at once). */
const hangUpAll = (workspace = ws) =>
  db
    .update(calls)
    .set({ status: 'completed', ended_at: new Date().toISOString() })
    .where(and(eq(calls.workspace_id, workspace.id), eq(calls.status, 'live')))
const rowsOf = (callId: string) => db.select().from(text_messages).where(eq(text_messages.call_id, callId))
/** A server admin turns In-call SMS on for the workspace. */
const turnOn = (workspace: Workspace) =>
  asServerAdmin(workspace.owner, () =>
    act(workspace.owner, 'workspace.setTexts', { workspaceId: workspace.id, enabled: true }),
  )
const saveTexts = (texts: unknown[], workspace = ws) =>
  act(workspace.owner, 'assistant.update', { assistantId: workspace.assistant.id, text_templates: texts })

test('only a server admin turns texts on; the workspace settings say so', async () => {
  const other = await createWorkspace('Not turned on')
  expect((await act(other.owner, 'workspace.setTexts', { workspaceId: other.id, enabled: true })).status).toBe(403)
  expect((await act(other.owner, 'workspace.getSettings', {})).body.data.textsEnabled).toBe(false)
  expect((await act(ws.owner, 'workspace.getSettings', {})).body.data.textsEnabled).toBe(true)
})

test('texts cannot be saved while In-call SMS is off for the workspace', async () => {
  const other = await createWorkspace('Texts off')
  const refused = await saveTexts([BOOKING], other)
  expect(refused.status).toBe(409)
  expect(refused.body.error).toMatch(/not available/)
  const [row] = await db.select().from(assistants).where(eq(assistants.id, other.assistant.id))
  expect(row!.text_templates).toEqual([])
  // Other changes of the assistant still save.
  expect((await act(other.owner, 'assistant.update', { assistantId: other.assistant.id, name: 'Maya' })).status).toBe(
    200,
  )
})

test('texts are checked when they are saved: variables, links, length', async () => {
  const other = await createWorkspace('Checked texts')
  await turnOn(other)
  const refused = await saveTexts([{ ...BOOKING, body: 'Book here: https://bit.ly/abc' }], other)
  expect(refused.status).toBe(422)
  expect(refused.body.error).toMatch(/link shortener/)
  for (const body of [
    'Book here: http://brightwater.example',
    'Book here: https://user:pass@brightwater.example/book',
    'Book here: https://203.0.113.7/book',
    'Book here: https://bit.ly./abc',
    'Your visit is on {date',
    'Your visit is on {Date}',
    '{a} {b} {c} {d} {e} {f}',
    'x'.repeat(301),
  ])
    expect((await saveTexts([{ ...BOOKING, body }], other)).status, body).toBe(422)
  expect((await saveTexts([{ ...DIRECTIONS, instruction: 'Send https://tinyurl.com/x' }], other)).status).toBe(422)
  expect(
    (
      await saveTexts(
        Array.from({ length: 11 }, (_, i) => ({ ...BOOKING, id: `b${i}`, name: `B${i}` })),
        other,
      )
    ).status,
  ).toBe(422)
  expect((await saveTexts(TEXTS, other)).status).toBe(200)
  const [row] = await db.select().from(assistants).where(eq(assistants.id, other.assistant.id))
  expect(row!.text_templates).toEqual(TEXTS)
})

test('call.start lists the texts: mode, the variables the assistant fills, the instruction', async () => {
  const started = (await startCall()).data
  expect(started.texts).toEqual([
    { name: BOOKING.name, mode: 'fixed', variables: [] },
    { name: APPOINTMENT.name, mode: 'fixed', variables: ['caller_name', 'date'] },
    { name: DIRECTIONS.name, mode: 'assistant', instruction: DIRECTIONS.instruction },
  ])
  expect(started.business).toBe(BUSINESS)
  const abroad = (await startCall('+4915112345678')).data
  expect(abroad.texts).toEqual([])
  expect(abroad.business).toBeNull()
  const other = await createWorkspace('Switch off')
  await turnOn(other)
  await saveTexts([BOOKING], other)
  await asServerAdmin(other.owner, () =>
    act(other.owner, 'workspace.setTexts', { workspaceId: other.id, enabled: false }),
  )
  expect((await startCall(randomNumber(), other)).data.texts).toEqual([])
})

test('a fixed text goes to the number of the call, with the business named before it and the opt-out after', async () => {
  const call = await startCall()
  const sent = await send(call, 'online BOOKING')
  expect(sent.status).toBe(200)
  expect(sent.body.data).toEqual({ status: 'sent' })
  const [row] = await rowsOf(call.callId)
  expect(row).toMatchObject({
    workspace_id: ws.id,
    to_number: call.from,
    template_name: BOOKING.name,
    body: `${BUSINESS}: Book online here: https://brightwater.example/book Reply STOP to opt out, HELP for help.`,
    status: 'sent',
    error: null,
  })
  expect(row!.provider_message_id).toMatch(/^dev_/)
  expect(smsText('B', 'Hi', 'en')).toBe('B: Hi Reply STOP to opt out, HELP for help.')
})

test('a fixed text with variables: the assistant fills them; the caller name comes from the contact when known', async () => {
  await hangUpAll()
  const call = await startCall()
  expect((await send(call, APPOINTMENT.name, { values: { date: 'Monday at 9' } })).body.data).toEqual({
    status: 'not_sent',
    reason: 'bad_values',
  })
  const values = { caller_name: 'Ann', date: 'Monday at 9', extra: 'ignored' }
  expect((await send(call, APPOINTMENT.name, { values })).body.data).toEqual({ status: 'sent' })
  expect((await rowsOf(call.callId)).map(r => r.body)).toEqual([
    `${BUSINESS}: Hi Ann, your appointment is on Monday at 9. Reply STOP to opt out, HELP for help.`,
  ])
  // A caller the business knows by name: the name is the contact's, and the assistant need not give one.
  const known = await startCall()
  const [contactRow] = await db.select({ id: calls.contact_id }).from(calls).where(eq(calls.id, known.callId))
  await db.update(contacts).set({ name: 'Mike Brennan' }).where(eq(contacts.id, contactRow!.id!))
  expect((await send(known, APPOINTMENT.name, { values: { date: 'Friday', caller_name: 'X' } })).body.data.status).toBe(
    'sent',
  )
  expect((await rowsOf(known.callId))[0]!.body).toContain('Hi Mike Brennan, your appointment is on Friday.')
  const next = await startCall(known.from)
  expect(next.data.texts[1]).toEqual({ name: APPOINTMENT.name, mode: 'fixed', variables: ['date'] })
})

test('values must be plain words: no links, at most 100 characters', async () => {
  await hangUpAll()
  const call = await startCall()
  for (const date of ['see https://evil.example', 'evil.example/x', 'x'.repeat(101), 'Mon\u0000day'])
    expect((await send(call, APPOINTMENT.name, { values: { caller_name: 'Ann', date } })).body.data, date).toEqual({
      status: 'not_sent',
      reason: 'bad_values',
    })
  expect(await rowsOf(call.callId)).toEqual([])
})

test('a text the assistant writes: only the links of its instruction, at most 300 characters', async () => {
  await hangUpAll()
  const call = await startCall()
  const bad = (text?: string) => send(call, DIRECTIONS.name, text === undefined ? {} : { text })
  for (const text of [undefined, '', 'Map: https://evil.example/x', 'Map: bit.ly/x', 'x'.repeat(301)])
    expect((await bad(text)).body.data, String(text)).toEqual({ status: 'not_sent', reason: 'bad_text' })
  const text = 'Park behind the shop.\nMap: https://maps.example/x'
  expect((await send(call, DIRECTIONS.name, { text })).body.data).toEqual({ status: 'sent' })
  expect((await rowsOf(call.callId))[0]).toMatchObject({
    template_name: DIRECTIONS.name,
    body: `${BUSINESS}: Park behind the shop. Map: https://maps.example/x Reply STOP to opt out, HELP for help.`,
  })
})

test('the whole text is at most 480 characters', async () => {
  const other = await createWorkspace('Long values')
  await asServerAdmin(other.owner, () =>
    act(other.owner, 'workspace.setTexts', { workspaceId: other.id, enabled: true }),
  )
  const body = `{a} {b} {c} {d} {e} ${'x'.repeat(200)}`
  expect((await saveTexts([{ ...BOOKING, body }], other)).status).toBe(200)
  const call = await startCall(randomNumber(), other)
  const values = (n: number) => Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map(k => [k, 'v'.repeat(n)]))
  expect((await send(call, BOOKING.name, { values: values(100) })).body.data).toEqual({
    status: 'not_sent',
    reason: 'bad_text',
  })
  expect((await send(call, BOOKING.name, { values: values(10) })).body.data).toEqual({ status: 'sent' })
})

test('at most two texts a call; the third is recorded as limited', async () => {
  const call = await startCall()
  expect((await send(call)).body.data.status).toBe('sent')
  expect((await send(call)).body.data.status).toBe('sent')
  expect((await send(call)).body.data).toEqual({ status: 'not_sent', reason: 'limit' })
  expect((await rowsOf(call.callId)).map(r => r.status).sort()).toEqual(['limited', 'sent', 'sent'])
})

test('at most five texts a day to one number, across calls', async () => {
  const from = randomNumber()
  for (let i = 0; i < 5; i++) expect((await send(await startCall(from))).body.data.status).toBe('sent')
  expect((await send(await startCall(from))).body.data).toEqual({ status: 'not_sent', reason: 'limit' })
})

test('sends at the same moment count each other: still at most two on a call', async () => {
  const call = await startCall()
  const results = await Promise.all([send(call), send(call), send(call), send(call)])
  expect(results.filter(r => r.body.data.status === 'sent')).toHaveLength(2)
  const statuses = (await rowsOf(call.callId)).map(r => r.status).sort()
  expect(statuses).toEqual(['limited', 'limited', 'sent', 'sent'])
})

test('daily caps per workspace and per install', async () => {
  const capped = await createWorkspace('Capped')
  await turnOn(capped)
  await saveTexts([BOOKING], capped)
  const old = await startCall(randomNumber(), capped)
  const filler = (n: number, workspaceId: string, callId: string) =>
    Array.from({ length: n }, (_, i) => ({
      id: `txt_fill_${callId}_${i}`,
      workspace_id: workspaceId,
      call_id: callId,
      to_number: randomNumber(),
      template_name: BOOKING.name,
      body: BOOKING.body,
      status: 'sent' as const,
    }))
  const workspaceRows = filler(TEXTS_PER_WORKSPACE_PER_DAY, capped.id, old.callId)
  await db.insert(text_messages).values(workspaceRows)
  expect((await send(await startCall(randomNumber(), capped))).body.data).toEqual({
    status: 'not_sent',
    reason: 'limit',
  })
  // Another workspace still sends, until the install's cap is reached.
  const call = await startCall()
  const [counted] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(text_messages)
    .where(inArray(text_messages.status, ['sent', 'pending']))
  const installRows = filler(Math.max(0, TEXTS_PER_INSTALL_PER_DAY - (counted?.n ?? 0)), ws.id, call.callId)
  await db.insert(text_messages).values(installRows)
  try {
    expect((await send(call)).body.data).toEqual({ status: 'not_sent', reason: 'limit' })
  } finally {
    await db.delete(text_messages).where(
      inArray(
        text_messages.id,
        [...workspaceRows, ...installRows].map(r => r.id),
      ),
    )
  }
  expect((await send(await startCall())).body.data.status).toBe('sent')
})

test('Caribbean numbers of the +1 plan cannot get a text', async () => {
  await hangUpAll()
  for (const from of ['+18765550142', '+18095550142']) {
    expect((await startCall(from)).data.texts).toEqual([])
    expect((await send(await startCall(from))).body.data).toEqual({ status: 'not_sent', reason: 'number' })
  }
})

test('the log-only sender is refused with NODE_ENV=production', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await textSender(db, { TEXT_MESSAGES_TO_LOG: 'true', NODE_ENV: 'production' })).toBeNull()
  expect(await textSender(db, { TEXT_MESSAGES_TO_LOG: 'true', NODE_ENV: 'development' })).not.toBeNull()
})

test('no such text, a number that cannot get a text, or the switch off: not sent, and the agent hears why', async () => {
  expect((await send(await startCall(), 'Menu')).body.data).toEqual({ status: 'not_sent', reason: 'no_text' })
  expect((await send(await startCall('+4915112345678'))).body.data).toEqual({ status: 'not_sent', reason: 'number' })
  const call = await startCall()
  await db.update(workspace_settings).set({ texts_enabled: false }).where(eq(workspace_settings.workspace_id, ws.id))
  try {
    expect((await send(call)).body.data).toEqual({ status: 'not_sent', reason: 'off' })
  } finally {
    await db.update(workspace_settings).set({ texts_enabled: true }).where(eq(workspace_settings.workspace_id, ws.id))
  }
  expect(await rowsOf(call.callId)).toEqual([])
})

test('the agent texts only for its own call, and not long after it ended', async () => {
  const mine = await startCall()
  const other = await startCall()
  expect((await act(mine.as, 'message.sendText', { callId: other.callId, name: BOOKING.name })).status).toBe(403)
  expect((await act(ws.owner, 'message.sendText', { callId: mine.callId, name: BOOKING.name })).status).toBe(403)
  await db
    .update(calls)
    .set({ status: 'completed', ended_at: new Date(Date.now() - 3600_000).toISOString() })
    .where(and(eq(calls.id, mine.callId)))
  expect((await send(mine)).status).toBe(409)
})

test('the numbers registered for SMS come from the provider settings', async () => {
  const env = {
    TELNYX_SMS_API_KEY: 'KEY_test',
    TELNYX_SMS_MESSAGING_PROFILE_ID: 'profile',
    TELNYX_SMS_SENDER_NUMBERS: '+15035550100, +15035550101',
  }
  const sender = await textSender(db, env)
  expect(sender?.registered).toEqual(new Set(['+15035550100', '+15035550101']))
  expect(await textSender(db, { ...env, TELNYX_SMS_SENDER_NUMBERS: '+15035550100, 5035550101' })).toBeNull()
})

test('a text goes out from the number the call used, only when it is registered for SMS', async () => {
  const sent: { from: string; to: string }[] = []
  const provider = {
    name: 'dev' as const,
    send: async (m: { from: string; to: string; text: string }) => (sent.push(m), { id: 'msg_1' }),
  }
  const call = await startCall()
  const input = { callId: call.callId, name: BOOKING.name }
  const elsewhere = { provider, registered: new Set(['+15035550100']) }
  expect((await prepareSendText(ws.id, input, new Date().toISOString(), elsewhere)).data).toEqual({
    status: 'not_sent',
    reason: 'off',
  })
  expect(sent).toEqual([])
  const own = { provider, registered: new Set(['+15035550100', ws.number]) }
  expect((await prepareSendText(ws.id, input, new Date().toISOString(), own)).data).toEqual({ status: 'sent' })
  expect(sent).toEqual([expect.objectContaining({ from: ws.number, to: call.from })])
})

test("call.start offers no texts and a send is off when the call's number is not registered for SMS", async () => {
  const keys = {
    TELNYX_SMS_API_KEY: 'KEY_test',
    TELNYX_SMS_MESSAGING_PROFILE_ID: 'profile',
    TELNYX_SMS_SENDER_NUMBERS: '+15035550100',
  }
  const before = Object.fromEntries(Object.keys(keys).map(k => [k, process.env[k]]))
  Object.assign(process.env, keys)
  try {
    const call = await startCall()
    expect(call.data.texts).toEqual([])
    expect((await send(call)).body.data).toEqual({ status: 'not_sent', reason: 'off' })
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})
