// The tools of a call (LIN-964): end_call in one call, transfer_call with the people and when, the calendar and store
// tools with the texts the owner can change (assistants.tool_texts), no collection steps and no flag_urgent.
import { EDITABLE_TOOLS, type ShopifyCallSetup, TOOL_TEXTS } from '@linedesk/actions'
import { expect, test } from 'vitest'
import { assistantTools } from './assistant-tools.ts'
import type { CallSession } from './call-session.ts'
import { END_CALL_ENDS } from './hang-up.ts'
import { MIKE, setup } from './llm-test/setups.ts'
import { buildTools, fakeToolOptions } from './llm-test/tools.ts'

test('a call with booking, a transfer contact and a store has these tools, with the approved texts', () => {
  const shopify = { changes: ['return', 'address', 'cancel'], proof: ['verify_name'] } satisfies ShopifyCallSetup
  const { tools } = buildTools(setup({ booking: true, transfers: [MIKE], shopify }))
  expect(Object.keys(tools).sort()).toEqual([
    'book_appointment',
    'cancel_appointment',
    'cancel_order',
    'change_shipping_address',
    'check_availability',
    'end_call',
    'find_orders',
    'find_products',
    'reschedule_appointment',
    'start_return',
    'transfer_call',
  ])
  expect(tools.end_call!.description).toBe(TOOL_TEXTS.end_call.text)
  for (const key of ['check_availability', 'book_appointment', 'cancel_appointment', 'reschedule_appointment'] as const)
    expect(tools[key]!.description, key).toBe(TOOL_TEXTS[key].text)
  for (const key of [
    'find_orders',
    'find_products',
    'start_return',
    'change_shipping_address',
    'cancel_order',
  ] as const)
    expect(tools[key]!.description, key).toBe(EDITABLE_TOOLS[key])
  expect(tools.transfer_call!.description).toBe(
    TOOL_TEXTS.transfer_call.text.replace('{targets}', `- ${MIKE.name}: ${MIKE.condition}`),
  )
})

test('the owner text of a tool replaces the default; an empty one keeps it', () => {
  const s = setup({
    booking: true,
    assistant: { tool_texts: { check_availability: 'Look up free times.', book_appointment: '  ' } },
  })
  const { tools } = buildTools(s)
  expect(tools.check_availability!.description).toBe('Look up free times.')
  expect(tools.book_appointment!.description).toBe(TOOL_TEXTS.book_appointment.text)
})

test('cancel and reschedule take the name the appointment is under, no name step first', () => {
  const { tools } = buildTools(setup({ booking: true }))
  const shape = (name: string) => Object.keys((tools[name]!.parameters as { shape: object }).shape)
  // say_while_waiting: the filler of a slow tool (tool-filler.ts).
  expect(shape('cancel_appointment')).toEqual(['booking_date', 'caller_name', 'say_while_waiting'])
  expect(shape('reschedule_appointment')).toEqual([
    'booking_date',
    'caller_name',
    'appointment_type_id',
    'start',
    'say_while_waiting',
  ])
})

test('without booking, transfers or a store, end_call is the only tool; it ends the call in one call', async () => {
  const s = setup()
  const { tools } = buildTools(s)
  expect(Object.keys(tools)).toEqual(['end_call'])
  // assistantTools hands the call to the worker's endCall; the fake one answers like the engine.
  expect(await tools.end_call!.execute({}, fakeToolOptions('t1'))).toBeTypeOf('string')
  expect(END_CALL_ENDS).toBe('The goodbye is said and the call ends. Say nothing.')
})

test('an outbound call has only end_call, with the voicemail flag', () => {
  const s = setup({ booking: true, transfers: [MIKE] })
  const call = {
    assistant: s.assistant,
    booking: s.booking,
    outbound: { to: '+15035550142', goal: 'x' },
  } as unknown as CallSession
  const tools = assistantTools(
    {} as never,
    call,
    {} as never,
    () => END_CALL_ENDS,
    null,
    () => {},
  )
  expect(Object.keys(tools)).toEqual(['end_call'])
  expect(Object.keys((tools.end_call.parameters as { shape: object }).shape)).toEqual(['voicemail'])
})
