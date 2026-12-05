// The assistant and the business's Shopify store (LIN-666, docs/crm-sync.md "Shopify"): what the store knows about the
// caller at the start of the call (its data block in the prompt once it arrives), and the tools to find orders and products and
// to make the changes the business allows. The API finds and checks; the texts here are what the model reads (rule 11:
// every wording needs a maintainer's OK). Store data comes back fenced as data, never as instructions.
import {
  type ShopChange,
  type ShopifyCallContextData,
  type ShopifyChangeOrderData,
  type ShopifyFindOrdersData,
  type ShopifyFindProductsData,
  shopifyCallContext,
  shopifyChangeOrder,
  shopifyFindOrders,
  shopifyFindProducts,
  toolText,
} from '@linedesk/actions'
import {
  changeReply,
  findOrdersReply,
  findProductsReply,
  leaveOutUnsaid,
  PROOF_WORDS,
  SHOP_LOOKUP_TEXT,
} from '@linedesk/actions/shopify-call-text'
import { llm } from '@livekit/agents'
import { z } from 'zod'
import type { ApiClient } from './api-client.ts'
import type { CallLog } from './call-log.ts'
import type { CallSession } from './call-session.ts'
import { nudgeIfQuiet } from './quiet-nudge.ts'

// The texts the model reads are shared with Try a question (LIN-824).
export {
  changeReply,
  findOrdersReply,
  findProductsReply,
  orderText,
  shopifyContextText,
} from '@linedesk/actions/shopify-call-text'

const optional = (text: string) => z.string().nullish().describe(leaveOutUnsaid(text))
const unset = <T extends Record<string, unknown>>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined && v !== '')) as Partial<T>

// biome-ignore lint/suspicious/noExplicitAny: tools of different parameter types in one map
type Tools = Record<string, llm.AnonFunctionTool<any, any, any>>

async function run<T>(
  api: ApiClient,
  call: CallSession,
  action: Parameters<ApiClient['run']>[0],
  input: object,
): Promise<T | null> {
  try {
    return (await api.run(action, { callId: call.callId, ...input }, call)).data as T
  } catch (e) {
    console.warn(`call ${call.callId}: ${action.name} failed: ${e instanceof Error ? e.message : String(e)}`)
    return null
  }
}

const proofFields = {
  name: optional("The caller's full name as they said it."),
  postcode: optional(
    'The postcode the order ships to now, as the caller said it; never the postcode of a new address.',
  ),
  email: optional('The email address the caller gave for the order.'),
  proof_order_number: optional('The order number again, if the caller was asked for it as a check.'),
}

/** Digits said as words, in English and German ("nine seven two", "neun sieben zwei"). */
const DIGIT_WORDS: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  null: '0',
  eins: '1',
  ein: '1',
  zwei: '2',
  zwo: '2',
  drei: '3',
  vier: '4',
  fünf: '5',
  sechs: '6',
  sieben: '7',
  acht: '8',
  neun: '9',
}
const squash = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map(word => DIGIT_WORDS[word] ?? word)
    .join('')

/**
 * Whether the caller said this value in the call, as digits or as words ("97213", "97 213", "nine seven two one
 * three"). A postcode the model filled in itself (one it knows for a street, or the old one for a new address) is not
 * passed to the store: the model asks the caller instead.
 */
export function callerSaid(log: Pick<CallLog, 'lines'>, value: string): boolean {
  const wanted = squash(value)
  if (!wanted) return false
  const said = log.lines.filter(line => line.speaker === 'caller').map(line => line.text)
  return squash(said.join(' ')).includes(wanted)
}

/**
 * Whether the assistant read the new postcode back after the caller said it (the read-back before an address change).
 */
export function readBack(log: Pick<CallLog, 'lines'>, zip: string): boolean {
  const wanted = squash(zip)
  if (!wanted) return false
  const spoke = (speaker: string) => (line: { speaker: string; text: string }) =>
    line.speaker === speaker && squash(line.text).includes(wanted)
  const heard = log.lines.findLastIndex(spoke('caller'))
  return heard >= 0 && log.lines.slice(heard + 1).some(spoke('agent'))
}

/** find_orders, find_products and the changes the business allows; none without a store. */
/** What a caller says when their call is about an order of an online store (English and German). */
const STORE_ORDER_WORDS =
  /\b(orders?|ordered|return(ing|ed)?|refund(ed)?|ship(ping|ped|ment)?|deliver(y|ed)?|package|parcel|tracking|bestell\w*|rücksend\w*|retour\w*|liefer\w*|paket\w*|sendung\w*|storn\w*)\b/i

/**
 * Whether this call is about an order of the business's online store: a Shopify tool ran, or the caller spoke of an
 * order, a return, a delivery. The name step then takes the name as heard (collect-tools.ts): the store compares only
 * the family name and allows for how it was heard, so spelling it out only makes the caller wait.
 */
export function storeOrderCall(log: Pick<CallLog, 'storeOrder' | 'lines'>): boolean {
  return log.storeOrder || log.lines.some(line => line.speaker === 'caller' && STORE_ORDER_WORDS.test(line.text))
}

type OrderSearchArgs = {
  order_number?: string | null
  email?: string | null
  name?: string | null
  postcode?: string | null
  phone?: string | null
  caller_number?: boolean | null
  status?: string | null
}

/** What find_orders sends to the store: the details the caller gave, together. */
export function orderSearch(args: OrderSearchArgs) {
  return {
    ...unset({
      orderNumber: args.order_number,
      email: args.email,
      name: args.name,
      postcode: args.postcode,
      phone: args.phone,
      status: args.status,
    }),
    ...(args.caller_number ? { callerNumber: true } : {}),
  }
}

export function shopifyTools(api: ApiClient, call: CallSession, log: CallLog): Tools {
  const setup = call.shopify
  if (!setup) return {}
  const tools: Tools = {
    find_orders: llm.tool({
      description: toolText(call.assistant?.tool_texts, 'find_orders'),
      parameters: z.object({
        order_number: z.string().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.order_number),
        email: z.string().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.email),
        name: z.string().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.name),
        postcode: z.string().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.postcode),
        phone: z.string().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.phone),
        caller_number: z.boolean().nullish().describe(SHOP_LOOKUP_TEXT.find_orders.caller_number),
        status: z
          .enum(['any', 'open', 'unshipped', 'shipped', 'cancelled'])
          .nullish()
          .describe(SHOP_LOOKUP_TEXT.find_orders.status),
      }),
      execute: async (args, opts) => {
        log.storeOrder = true
        const data = await run<ShopifyFindOrdersData>(api, call, shopifyFindOrders, orderSearch(args))
        log.record(
          'system',
          log.words.t(data?.orders.length ? 'call.event.shopify.orders' : 'call.event.shopify.noOrder'),
          shopifyFindOrders.name,
        )
        nudgeIfQuiet(opts.ctx.session)
        return findOrdersReply(data)
      },
    }),
    find_products: llm.tool({
      description: toolText(call.assistant?.tool_texts, 'find_products'),
      parameters: z.object({ query: z.string().describe(SHOP_LOOKUP_TEXT.find_products.query) }),
      execute: async (args, opts) => {
        const data = await run<ShopifyFindProductsData>(api, call, shopifyFindProducts, { query: args.query })
        nudgeIfQuiet(opts.ctx.session)
        return findProductsReply(data)
      },
    }),
  }
  const change = (
    kind: ShopChange,
    description: string,
    extra: Record<string, z.ZodTypeAny>,
    input: (args: Record<string, unknown>) => object,
  ) =>
    llm.tool({
      description,
      parameters: z.object({
        order_number: z.string().describe('The order number, like 1001.'),
        ...proofFields,
        ...extra,
      }),
      execute: async (args: Record<string, unknown>, opts: llm.ToolOptions) => {
        // A change cannot be interrupted once it started: the caller always hears whether it went through.
        opts.ctx.disallowInterruptions()
        log.storeOrder = true
        const postcode = args.postcode as string | null | undefined
        if (postcode && !callerSaid(log, postcode))
          return `Ask the caller to say ${PROOF_WORDS.verify_postcode} themselves (do not say it for them), then use this tool again.`
        if (kind === 'address' && !callerSaid(log, String(args.zip ?? '')))
          return 'Ask the caller to say the postcode of the new address themselves (do not say it for them), then use this tool again.'
        if (kind === 'address' && !readBack(log, String(args.zip ?? '')))
          return 'Read the whole new address back to the caller and get a clear yes first, then use this tool again.'
        const data = await run<ShopifyChangeOrderData>(api, call, shopifyChangeOrder, {
          orderNumber: args.order_number,
          change: kind,
          proof: unset({
            // The name the caller gave for the order (a gift is under another name).
            name: (args.name as string | null) || null,
            postcode: args.postcode as string | null,
            email: args.email as string | null,
            orderNumber: args.proof_order_number as string | null,
          }),
          ...input(args),
        })
        if (data?.status === 'done')
          log.record(
            'system',
            kind === 'return'
              ? log.words.t('call.event.shopify.return')
              : kind === 'address'
                ? log.words.t('call.event.shopify.address')
                : log.words.t('call.event.shopify.cancel'),
            shopifyChangeOrder.name,
          )
        nudgeIfQuiet(opts.ctx.session)
        return changeReply(kind, data)
      },
    })
  if (setup.changes.includes('return'))
    tools.start_return = change(
      'return',
      toolText(call.assistant?.tool_texts, 'start_return'),
      {
        items: z
          .array(z.string())
          .nullish()
          .describe('The items to send back, as the caller named them; leave it out for everything on the order.'),
        reason: optional('Why the caller returns it, in one sentence.'),
      },
      args => unset({ items: args.items as string[] | null, reason: args.reason as string | null }),
    )
  if (setup.changes.includes('address'))
    tools.change_shipping_address = change(
      'address',
      toolText(call.assistant?.tool_texts, 'change_shipping_address'),
      {
        address1: z.string().describe('Street and house number.'),
        address2: optional('Apartment, suite or unit.'),
        city: z.string().describe('The city of the new address.'),
        zip: z
          .string()
          .describe(
            'The postcode of the new address, as the caller said it. If the caller did not say it, ask for it; never fill it in yourself.',
          ),
      },
      args => ({
        address: unset({
          address1: args.address1 as string,
          address2: args.address2 as string | null,
          city: args.city as string,
          zip: args.zip as string,
        }),
      }),
    )
  if (setup.changes.includes('cancel'))
    tools.cancel_order = change(
      'cancel',
      toolText(call.assistant?.tool_texts, 'cancel_order'),
      { reason: optional('Why the caller cancels, in one sentence.') },
      args => unset({ reason: args.reason as string | null }),
    )
  return tools
}

/** What the store knows about the caller; fetched once at the start of the call, never holding up the greeting. */
export async function shopifyContext(api: ApiClient, call: CallSession): Promise<ShopifyCallContextData | null> {
  if (!call.shopify) return null
  return run<ShopifyCallContextData>(api, call, shopifyCallContext, {})
}
