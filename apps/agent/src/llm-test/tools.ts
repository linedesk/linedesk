// The tools of a simulated call (LIN-391): the real definitions the worker gives the model (assistantTools, built with
// light fakes for the LiveKit and API pieces), sent as OpenAI function schemas the way LiveKit's OpenAI plugin sends
// them, so a new or changed tool description is tested without touching this suite. When the model calls one:
// - check_availability, book_appointment, cancel_appointment, reschedule_appointment, lookup_* and the store's tools
//   run their real code against a fake API that answers what the case says (free times, a lookup answer, a failure);
// - transfer_call, which dials out, returns what the real tool returns for the outcome the case picks
//   (notConnectedReply);
// - end_call is played by the conversation engine (conversation.ts): one call ends the call.
import {
  type BookData,
  type CallAskWebhookData,
  type FindSlotsData,
  type ShopChange,
  type ShopifyCallContextData,
  type ShopifyChangeOrderData,
  type ShopifyFindOrdersData,
  type ShopifyFindProductsData,
  type ShopOrderView,
  type ShopProductView,
  appointmentBook,
  appointmentCancel,
  appointmentReschedule,
  calendarFindSlots,
  callAskWebhook,
  shopifyChangeOrder,
  shopifyFindOrders,
  shopifyFindProducts,
} from '@linedesk/actions'
import { llm } from '@livekit/agents'
import type { z } from 'zod'
import { ActionError, type ApiClient } from '../api-client.ts'
import { assistantTools, type Transfer } from '../assistant-tools.ts'
import type { CallLog } from '../call-log.ts'
import type { CallSession } from '../call-session.ts'
import { teamWords } from '../team-text.ts'
import { BUSINESS_NUMBER, type Setup } from './setups.ts'

/** A tool as the chat completions API takes it. */
export type OpenAiTool = {
  type: 'function'
  function: { name: string; description?: string; parameters: Record<string, unknown> }
}

// biome-ignore lint/suspicious/noExplicitAny: tools of different parameter types in one map
export type Tools = Record<string, llm.AnonFunctionTool<any, any, any>>

/** What the fake world answers; every field has a default (simDefaults). */
export type SimOptions = {
  /** Free times check_availability finds, as ISO starts; [] for none; 'fail' when the calendar cannot be reached. */
  slots?: string[] | 'fail'
  /** Whether book_appointment goes through. */
  bookFails?: boolean
  /** What cancel_appointment and reschedule_appointment find: the booking, or no match. */
  changeMatches?: boolean
  /** What lookup_* answers: an answer text, or 'fail' (the business's system cannot be reached). */
  lookup?: string | 'fail'
  /** Whether the person picks up when the assistant puts the caller through. */
  transfer?: 'connected' | 'not_connected'
}

/** Default free times: the next three weekdays after `now`, at 9 AM and 1 PM Portland time (PST). */
export function defaultSlots(now: number): string[] {
  const out: string[] = []
  // Today in Portland, as a UTC date (PST is UTC-8 all of November).
  const local = new Date(now - 8 * 3600_000)
  for (let i = 1; out.length < 6 && i < 10; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i))
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue
    for (const hour of [9, 13]) out.push(new Date(day.getTime() + (hour + 8) * 3600_000).toISOString())
  }
  return out
}

/** "Tuesday, November 17 at 9:00 AM", as the API labels a time (apps/api bookings.ts slotLabel). */
export function slotLabel(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).formatToParts(new Date(iso))
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  return `${part('weekday')}, ${part('month')} ${part('day')} at ${part('hour')}:${part('minute')} ${part('dayPeriod')}`
}

// ── A Shopify store (shopify-tools.ts): two orders of the demo caller and one product ─────────────────────────────

type ShopOrder = ShopOrderView & { name: string; email: string; zip: string; shipped: boolean }
const SHOP_ORDERS: ShopOrder[] = [
  {
    number: '#1042',
    placedOn: 'November 14, 2026',
    status: 'not shipped yet',
    payment: 'paid',
    total: '$699.95',
    items: ['The Complete Snowboard (Powder)'],
    shipTo: 'Portland, Oregon, United States',
    shipments: [],
    customer: null,
    name: 'Dana Ruiz',
    email: 'dana.ruiz@example.com',
    zip: '97213',
    shipped: false,
  },
  {
    number: '#1038',
    placedOn: 'November 2, 2026',
    status: 'delivered',
    payment: 'paid',
    total: '$24.95',
    items: ['Selling Plans Ski Wax'],
    shipTo: 'Portland, Oregon, United States',
    shipments: ['Delivered on November 6, 2026 (UPS)'],
    customer: null,
    name: 'Dana Ruiz',
    email: 'dana.ruiz@example.com',
    zip: '97213',
    shipped: true,
  },
]
const SHOP_PRODUCT: ShopProductView = {
  title: 'The Complete Snowboard',
  variants: ['Ice', 'Dawn', 'Powder'].map(title => ({ title, price: '699.95', available: true, inStock: 10 })),
}

/** What call.start's store context gives an unknown caller: no customer, the store's return policy. */
export const SHOP_CONTEXT: ShopifyCallContextData = {
  connected: true,
  customer: null,
  orders: [],
  policies: [
    { title: 'Refund policy', text: 'Returns within 30 days of delivery, unused and in the original packaging.' },
  ],
}

const view = ({ name: _n, email: _e, zip: _z, shipped: _s, ...order }: ShopOrder): ShopOrderView => order
const family = (name: string) => name.trim().toLowerCase().split(/\s+/).at(-1) ?? ''
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '')

/** shopify.findOrders against the two orders: by number, name (family name), email or the caller's number. */
function findShopOrders(input: Record<string, unknown>): ShopifyFindOrdersData {
  const number = digits(input.orderNumber)
  const name = typeof input.name === 'string' ? family(input.name) : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (!number && !name && !email && !input.callerNumber && !input.phone) return { orders: [], problem: 'nothing' }
  const found = SHOP_ORDERS.filter(
    o =>
      (number ? digits(o.number) === number : true) &&
      (name ? family(o.name) === name : true) &&
      (email ? o.email === email : true),
  )
  // The demo caller's number is not on the orders: a search by it alone finds none.
  const byNumberOnly = !number && !name && !email
  return { orders: byNumberOnly ? [] : found.map(view), problem: null }
}

/** shopify.changeOrder as the server decides it: allowed, the order, the checks, then shipped or not. */
function changeShopOrder(setup: Setup, input: Record<string, unknown>): ShopifyChangeOrderData {
  const change = input.change as ShopChange
  if (!setup.shopify?.changes.includes(change)) return { status: 'not_allowed', detail: null }
  const order = SHOP_ORDERS.find(o => digits(o.number) === digits(input.orderNumber))
  if (!order) return { status: 'not_found', detail: null }
  const proof = (input.proof ?? {}) as Record<string, string | undefined>
  const missing = setup.shopify.proof.filter(id =>
    id === 'verify_name' ? !proof.name : id === 'verify_postcode' ? !proof.postcode : false,
  )
  const mismatch =
    (!!proof.name && family(proof.name) !== family(order.name)) ||
    (!!proof.postcode && digits(proof.postcode).slice(0, 5) !== order.zip)
  if (missing.length || mismatch) return { status: 'not_verified', missing, mismatch }
  if (change === 'return')
    return order.shipped ? { status: 'done', detail: '#1038-R1' } : { status: 'too_late', detail: 'not shipped yet' }
  return order.shipped ? { status: 'too_late', detail: 'shipped' } : { status: 'done', detail: null }
}

/** The API as far as the booking and lookup tools use it, answering from the case's SimOptions. */
function fakeApi(setup: Setup, sim: SimOptions): ApiClient {
  const run = async (action: { name: string }, input: Record<string, unknown>) => {
    if (action === calendarFindSlots) {
      if (sim.slots === 'fail') throw new ActionError(action.name, 502, 'the calendar did not answer')
      const from = typeof input.fromDate === 'string' ? input.fromDate : null
      const to = typeof input.toDate === 'string' ? input.toDate : null
      const local = (iso: string) =>
        new Intl.DateTimeFormat('en-CA', { timeZone: setup.timeZone }).format(new Date(iso))
      const starts = (sim.slots ?? defaultSlots(setup.now)).filter(
        s => (!from || local(s) >= from) && (!to || local(s) <= to),
      )
      const data: FindSlotsData = {
        appointmentTypeId: String(input.appointmentTypeId),
        timeZone: setup.timeZone,
        slots: starts.map(start => ({
          start,
          end: new Date(Date.parse(start) + 3600_000).toISOString(),
          label: slotLabel(start, setup.timeZone),
        })),
      }
      return { data }
    }
    if (action === appointmentBook) {
      if (sim.bookFails) throw new ActionError(action.name, 409, 'that time is no longer free')
      const start = String(input.start)
      const data: BookData = {
        bookingId: 'bk_llm_test',
        start,
        end: start,
        label: slotLabel(start, setup.timeZone),
        calendarName: 'Service calendar',
      }
      return { data }
    }
    if (action === appointmentCancel || action === appointmentReschedule) {
      return {
        data:
          sim.changeMatches === false
            ? { changed: false, refused: 'no booking matches' }
            : { changed: true, label: 'Thursday, November 19 at 9:00 AM' },
      }
    }
    if (action === callAskWebhook) {
      const lookup = setup.lookups.find(l => l.name === input.lookup)
      const values = (input.values ?? {}) as Record<string, unknown>
      const missing = (lookup?.fields ?? [])
        .filter(f => f.required && (values[f.name] === undefined || values[f.name] === ''))
        .map(f => f.name)
      const data: CallAskWebhookData = missing.length
        ? { answer: null, problem: 'missing', missing }
        : sim.lookup === 'fail'
          ? { answer: null, problem: 'failed' }
          : {
              answer: sim.lookup ?? 'Job BW-1234: the technician is on the way and arrives between 2 and 4 PM today.',
              problem: null,
            }
      return { data }
    }
    if (action === shopifyFindOrders) return { data: findShopOrders(input) }
    if (action === shopifyFindProducts) {
      const query = String(input.query ?? '').toLowerCase()
      const data: ShopifyFindProductsData = {
        products: /snowboard|complete/.test(query) ? [SHOP_PRODUCT] : [],
        problem: null,
      }
      return { data }
    }
    if (action === shopifyChangeOrder) return { data: changeShopOrder(setup, input) }
    // Recording the transfer, ...: the fake API takes it.
    return { data: {} }
  }
  return { run } as unknown as ApiClient
}

/** What the tools record on the call; only what they read back matters here. */
export type FakeLog = {
  bookings: string[]
  /** What the store-order check reads (storeOrderCall): the caller's lines and whether a Shopify tool ran. */
  lines: { speaker: string; text: string }[]
  storeOrder: boolean
  record: () => void
  /** The words the tools write their transcript lines with (CallLog.words). */
  words: ReturnType<typeof teamWords>
}

/** A tool's options as LiveKit passes them, with nothing behind them: the tools only pause interruptions and nudge. */
export function fakeToolOptions(id: string): llm.ToolOptions {
  const session = { agentState: 'speaking', userState: 'listening', generateReply() {} }
  return {
    toolCallId: id,
    ctx: { disallowInterruptions() {}, session, speechHandle: {} },
    abortSignal: new AbortController().signal,
  } as unknown as llm.ToolOptions
}

export type SimTools = {
  tools: Tools
  log: FakeLog
}

/** The call as the worker knows it at its start, for this setup (the tools and the prompt read it). */
export function simCall(setup: Setup): CallSession {
  return {
    callId: 'call_llm_test',
    workspaceId: setup.assistant.workspace_id,
    assistant: setup.assistant,
    booking: setup.booking,
    // The case's fixed day: "Thursday" or "tomorrow" must resolve to the week the fake free times are in.
    now: () => setup.now,
    lookups: setup.lookups,
    shopify: setup.shopify,
    caller: setup.caller,
    contact: setup.caller?.phone ? { name: setup.caller.name, phone: setup.caller.phone } : null,
    timeZone: setup.timeZone,
    teamLanguage: setup.teamLanguage,
    businessNumber: BUSINESS_NUMBER,
  } as unknown as CallSession
}

/** The real tools of a call with this setup (assistantTools in assistant-tools.ts). */
export function buildTools(setup: Setup, sim: SimOptions = {}): SimTools {
  const log: FakeLog = {
    bookings: [],
    lines: [],
    storeOrder: false,
    record() {},
    words: teamWords('en'),
  }
  const transfer = (setup.transfers.length ? { contacts: setup.transfers } : null) as Transfer
  const tools = assistantTools(
    fakeApi(setup, sim),
    simCall(setup),
    log as unknown as CallLog,
    () => 'end_call is played by the conversation engine',
    transfer,
    () => {},
  ) as Tools
  return { tools, log }
}

/** The tools as LiveKit's OpenAI plugin sends them: sorted by name, the zod parameters as JSON schema, not strict. */
export function openAiTools(tools: Tools): OpenAiTool[] {
  return Object.entries(tools)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, tool]) => {
      const { $schema: _dropped, ...parameters } = llm.toJsonSchema(tool.parameters, true, false) as Record<
        string,
        unknown
      >
      return { type: 'function', function: { name, description: tool.description, parameters } }
    })
}

/** The arguments as LiveKit reads them: JSON (LiveKit also repairs broken JSON; this does not), checked against the tool's zod schema. */
export function parseArgs(
  tool: Tools[string],
  raw: string,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  let args: unknown
  try {
    args = JSON.parse(raw || '{}')
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` }
  }
  const parsed = (tool.parameters as z.ZodType).safeParse(args)
  if (!parsed.success) return { ok: false, error: `Invalid arguments: ${parsed.error.message}` }
  return { ok: true, args: parsed.data as Record<string, unknown> }
}
