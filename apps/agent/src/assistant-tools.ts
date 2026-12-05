// The tools the assistant has on a call (LIN-391: moved here from worker.ts unchanged, so the LLM test suite in
// llm-test/ offers the model exactly these definitions). The worker passes the call's runtime pieces in.
// The template model (LIN-964, decision 6): end_call ends the call in one call, transfer_call lists the owner's people
// with when to put a caller through to them, the calendar tools and the store's tools have descriptions the owner can
// change (assistants.tool_texts). No collection steps and no flag_urgent: the prompt says what to ask for, and the
// values are the tools' parameters.
import { TOOL_TEXTS, toolText } from '@linedesk/actions'
import { llm } from '@livekit/agents'
import { z } from 'zod'
import type { ApiClient } from './api-client.ts'
import { type BookArgs, bookingTools, type FindSlotsArgs } from './booking-tools.ts'
import type { CallLog } from './call-log.ts'
import type { CallSession } from './call-session.ts'
import type { Reply } from './hang-up.ts'
import { lookupTools } from './lookup-tools.ts'
import { calendarLine, canChangeBookings, typeLine } from './prompt.ts'
import { nudgeIfQuiet } from './quiet-nudge.ts'
import { shopifyTools } from './shopify-tools.ts'
import { type ToolStarted, withFillers } from './tool-filler.ts'
import { textTools } from './text-tools.ts'
import { transferTool } from './transfer-tool.ts'

/**
 * A tool that saves something (a booking): from its start the caller can't interrupt the turn, so an interruption
 * never cancels the tool after the API saved and the assistant always hears the result.
 */
export function saving(opts: llm.ToolOptions): void {
  opts.ctx.disallowInterruptions()
}

async function nudged(opts: llm.ToolOptions, result: Promise<string>): Promise<string> {
  const text = await result
  nudgeIfQuiet(opts.ctx.session)
  return text
}

// i18n-ignore: text the assistant reads (rule 11); the list after it is the owner's appointment types
const TYPE_ID = 'The id of the appointment type whose "use when" fits the request, one of:'
// i18n-ignore: text the assistant reads (rule 11); the list after it is the owner's calendars
const CALENDAR_ID = 'The id of the calendar whose "use when" fits the request, one of:'
// i18n-ignore: text the assistant reads (rule 11)
const BOOKED_NAME = 'The name the appointment is under, as the caller said it.'

/**
 * check_availability and book_appointment, only when the assistant has an appointment type and a calendar; cancel and
 * reschedule too when the API offers booking changes. The appointment types (and the calendars, when there are several)
 * are listed in the parameter the model picks them with.
 */
// biome-ignore lint/suspicious/noExplicitAny: tools of different parameter types in one map
type AnyTools = Record<string, llm.AnonFunctionTool<any, any, any>>

export function bookingToolset(api: ApiClient, call: CallSession, log: CallLog): AnyTools {
  if (!call.booking) return {}
  const booking = bookingTools(api, call, log)
  const texts = call.assistant?.tool_texts
  const types = call.booking.appointmentTypes.map(type => typeLine(type, !!call.caller)).join('\n')
  const typeId = z.string().describe(`${TYPE_ID}\n${types}`)
  // One calendar: the tools use it by themselves, so there is nothing to pick.
  const several = call.booking.calendars.length > 1
  const calendarId = z
    .string()
    .nullish()
    .describe(`${CALENDAR_ID}\n${call.booking.calendars.map(calendarLine).join('\n')}`)
  const calendar = several ? { calendar_id: calendarId } : {}
  const bookingDate = z
    .string()
    .describe(
      'The day of the appointment the caller wants to change, as the caller said it, in English ("Tuesday", "the 17th", "November 17") or YYYY-MM-DD.',
    )
  const bookedName = z.string().describe(BOOKED_NAME)
  return {
    check_availability: llm.tool({
      description: toolText(texts, 'check_availability'),
      parameters: z.object({
        appointment_type_id: typeId,
        ...calendar,
        from_date: z
          .string()
          .nullish()
          .describe(
            'First day to look at, as the caller said it, in English ("tomorrow", "Wednesday", "next week", "the 17th", "November 17") or YYYY-MM-DD; omit for today.',
          ),
        to_date: z
          .string()
          .nullish()
          .describe(
            'Last day to look at, said the same way ("Friday", "next week" for its Sunday); omit to look ahead as far as possible.',
          ),
      }),
      execute: (args, opts) => nudged(opts, booking.findSlots(args as FindSlotsArgs)),
    }),
    book_appointment: llm.tool({
      description: toolText(texts, 'book_appointment'),
      parameters: z.object({
        appointment_type_id: typeId,
        ...calendar,
        start: z.string().describe('The key in brackets of the chosen time from check_availability, like s3.'),
        caller_name: z.string().nullish().describe("The caller's name; needed when the appointment type asks for it."),
        reason: z.string().describe('One sentence: what the appointment is for.'),
        address: z.string().nullish().describe('Where the visit is, if it is on site.'),
        email: z
          .string()
          .nullish()
          .describe("The caller's email address, if they gave one: the confirmation goes there."),
      }),
      execute: (args, opts) => (saving(opts), nudged(opts, booking.book(args as BookArgs))),
    }),
    ...(canChangeBookings(call.booking)
      ? {
          cancel_appointment: llm.tool({
            description: toolText(texts, 'cancel_appointment'),
            parameters: z.object({ booking_date: bookingDate, caller_name: bookedName }),
            execute: (args, opts) => (saving(opts), nudged(opts, booking.cancel(args))),
          }),
          reschedule_appointment: llm.tool({
            description: toolText(texts, 'reschedule_appointment'),
            parameters: z.object({
              booking_date: bookingDate,
              caller_name: bookedName,
              appointment_type_id: typeId,
              ...(several
                ? { calendar_id: calendarId.describe('The calendar id you used for check_availability.') }
                : {}),
              start: z.string().describe('The key in brackets of the new time from check_availability, like s3.'),
            }),
            execute: ({ start, appointment_type_id, calendar_id, ...which }, opts) => (
              saving(opts),
              nudged(
                opts,
                booking.reschedule(which, start, { appointment_type_id, calendar_id: calendar_id as string | null }),
              )
            ),
          }),
        }
      : {}),
  }
}

/** transfer_call, when the assistant has transfer contacts that take calls now; given from the start of the call. */
export type Transfer = Omit<Parameters<typeof transferTool>[0], 'api' | 'call' | 'log'> | null

/** end_call's parameter on an outbound call: a voicemail is not the person, so call.dial's retry may call again. */
const voicemailParameter = z.object({
  voicemail: z
    .boolean()
    .optional()
    .describe('true when you reached a voicemail or answering machine and left your message: it hangs up at once.'),
})

export function assistantTools(
  api: ApiClient,
  call: CallSession,
  log: CallLog,
  endCall: (toolReply: Reply, voicemail?: boolean) => string,
  transfer: Transfer,
  filler: ToolStarted,
) {
  const end_call = call.outbound
    ? llm.tool({
        description: TOOL_TEXTS.end_call.text,
        parameters: voicemailParameter,
        execute: async ({ voicemail }, { ctx }) => endCall(ctx.speechHandle, voicemail === true),
      })
    : llm.tool({
        description: TOOL_TEXTS.end_call.text,
        execute: async (_, { ctx }) => endCall(ctx.speechHandle),
      })
  // An outbound call (LIN-873) asks only for what its goal needs: no bookings, lookups or transfers, as before.
  if (call.outbound) return { end_call }
  return {
    // A slow tool gets a filler when the assistant said nothing before it (tool-filler.ts).
    ...withFillers(
      { ...bookingToolset(api, call, log), ...lookupTools(api, call, log), ...shopifyTools(api, call, log) },
      filler,
    ),
    ...textTools(api, call, log),
    ...(transfer ? { transfer_call: transferTool({ ...transfer, api, call, log }) } : {}),
    end_call,
  }
}
