// send_text (LIN-941): offered only with texts, the text names as its choices, `values` and `text` only when a text
// needs them, the send through message.sendText, and what the assistant hears back.
import type { TextChoice } from '@linedesk/actions'
import { expect, test, vi } from 'vitest'
import type { ZodObject } from 'zod'
import type { ApiClient } from './api-client.ts'
import { CallLog } from './call-log.ts'
import type { CallSession } from './call-session.ts'
import { SEND_TEXT_TOOL, sendText, sendTextDescription, sendTextReply, TEXT_WORDS, textTools } from './text-tools.ts'

const TEXTS: TextChoice[] = [
  { name: 'Online booking', mode: 'fixed', variables: [] },
  { name: 'Appointment', mode: 'fixed', variables: ['date'] },
  { name: 'Directions', mode: 'assistant', instruction: 'Where to park. Include https://maps.example/x' },
]
const call = {
  callId: 'call_1',
  workspaceId: 'ws_1',
  callToken: 't',
  lookups: [],
  texts: TEXTS,
  business: 'Brightwater Plumbing & Heating',
  append: async () => {},
} as unknown as CallSession

function fakeApi(data: unknown) {
  const run = vi.fn(async () => ({ ok: true, rows: {}, data: data as Record<string, unknown> }))
  return { api: { run, providerSettings: async () => ({}) } as unknown as ApiClient, run }
}
const toolOf = (texts: TextChoice[] | undefined) =>
  textTools(fakeApi(null).api, { ...call, texts } as CallSession, new CallLog(call))

test('offered only with texts; a name from the list, values per variable, a text only for one it writes', () => {
  const tools = toolOf(TEXTS)
  expect(Object.keys(tools)).toEqual([SEND_TEXT_TOOL])
  const parameters = tools[SEND_TEXT_TOOL]!.parameters as ZodObject
  expect(Object.keys(parameters.shape)).toEqual(['name', 'values', 'text'])
  expect(parameters.safeParse({ name: 'Appointment', values: { date: 'Monday at 9' } }).success).toBe(true)
  expect(parameters.safeParse({ name: 'https://example.com' }).success).toBe(false)
  expect(Object.keys((toolOf([TEXTS[0]!])[SEND_TEXT_TOOL]!.parameters as ZodObject).shape)).toEqual(['name'])
  expect(Object.keys(toolOf([])).length).toBe(0)
  expect(Object.keys(toolOf(undefined)).length).toBe(0)
})

test('the description lists each text: its mode, the values it needs, the instruction to write from', () => {
  expect(sendTextDescription(TEXTS, 'Brightwater Plumbing & Heating')).toBe(
    [
      "Text the caller one of the business's prepared texts, to the number they are calling from. Before you send, ask exactly: \"Can I text that to you? It's one text from Brightwater Plumbing & Heating. Message and data rates may apply; reply STOP to opt out or HELP for help. We don't share your number for marketing.\" Send only after a clear yes. Never read out a link. The texts:",
      '- "Online booking": a fixed text, nothing to fill in.',
      '- "Appointment": a fixed text. Give "values" for: date.',
      '- "Directions": you write it in "text", as this instruction says: Where to park. Include https://maps.example/x',
    ].join('\n'),
  )
  expect(sendTextDescription([{ name: 'A', mode: 'assistant', instruction: 'Costs $& more' }], '$& Co')).toMatch(
    /one text from \$& Co\.[\s\S]*Costs \$& more/,
  )
})

test('the send goes to message.sendText with the call, the name and what it filled; the team sees a line', async () => {
  const { api, run } = fakeApi({ status: 'sent' })
  const log = new CallLog(call)
  const reply = await sendText(api, call, log, { name: 'Appointment', values: { date: 'Monday at 9', x: undefined } })
  expect(reply).toBe(TEXT_WORDS.sent)
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'message.sendText' }),
    { callId: 'call_1', name: 'Appointment', values: { date: 'Monday at 9' } },
    call,
  )
  expect(log.lines.at(-1)).toMatchObject({ speaker: 'system', text: 'Texted "Appointment" to the caller' })
  await sendText(api, call, log, { name: 'Directions', text: 'Park behind the shop.' })
  expect(run).toHaveBeenLastCalledWith(
    expect.anything(),
    { callId: 'call_1', name: 'Directions', text: 'Park behind the shop.' },
    call,
  )
})

test('not sent: the assistant hears why and what to do instead; a failed request does not throw', async () => {
  expect(sendTextReply({ status: 'not_sent', reason: 'opted_out' })).toBe(TEXT_WORDS.notSent.opted_out)
  expect(sendTextReply({ status: 'not_sent', reason: 'bad_text' })).toBe(TEXT_WORDS.notSent.bad_text)
  expect(sendTextReply({ status: 'not_sent', reason: 'bad_values' })).toBe(TEXT_WORDS.notSent.bad_values)
  expect(sendTextReply(null)).toBe(TEXT_WORDS.notSent.failed)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const failing = { run: async () => Promise.reject(new Error('timeout')) } as unknown as ApiClient
  const log = new CallLog(call)
  expect(await sendText(failing, call, log, { name: 'Directions' })).toBe(TEXT_WORDS.notSent.failed)
  expect(log.lines.at(-1)).toMatchObject({ text: 'Could not text "Directions" to the caller' })
})
