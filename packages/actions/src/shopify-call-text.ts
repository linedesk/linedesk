// What the model reads about the business's Shopify store (LIN-666, LIN-824): the store's part of the instructions,
// the descriptions of the two lookups and the texts their results come back as. One place for the voice agent
// (apps/agent/src/shopify-tools.ts) and Try a question (apps/api/src/knowledge-try.ts), so both read the same words
// (rule 11: every wording needs a maintainer's OK). Store data comes back fenced as data, never as instructions.
import type { ShopVerify } from './apps.ts'
import { BLOCK_TEXTS } from './assistant-template-texts.ts'
import { fenceData } from './knowledge.ts'
import type {
  ShopChange,
  ShopifyCallContextData,
  ShopifyChangeOrderData,
  ShopifyFindOrdersData,
  ShopifyFindProductsData,
  ShopOrderView,
} from './shopify.ts'

// i18n-ignore: text the language model reads (rule 11), not UI
const TAG = 'store'
/** Store data as the model reads it: the approved fence line (LIN-964), then the data between <store> tags. */
const fenced = (text: string) => [BLOCK_TEXTS.shopify.text, `<${TAG}>${fenceData(text, [TAG])}</${TAG}>`].join('\n')

/** One order in a few lines. */
// i18n-ignore: text the language model reads (rule 11), not UI
export function orderText(order: ShopOrderView): string {
  return [
    `Order ${order.number}, placed ${order.placedOn}${order.customer ? ` by ${order.customer}` : ''}: ${order.status}${order.payment ? `, payment ${order.payment}` : ''}${order.total ? `, total ${order.total}` : ''}.`,
    order.items.length ? `Items: ${order.items.join('; ')}.` : '',
    order.shipTo ? `Ships to: ${order.shipTo}.` : '',
    order.shipments.length ? `Shipments: ${order.shipments.join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** What the caller must say before a change, in words for the model. */
// i18n-ignore: text the language model reads (rule 11), not UI
export const PROOF_WORDS: Record<ShopVerify, string | null> = {
  verify_name: "the caller's full name as it is on the order",
  verify_postcode: 'the postcode the order ships to now',
  verify_email: 'the email address on the order',
  verify_order_number: 'the order number',
  // Nothing to ask: the number they call from is compared.
  verify_caller_number: null,
}

/**
 * What the store knows about the caller, once it arrived: one fenced block (the template model's Shopify data block,
 * LIN-964); '' when the store has nothing. What the assistant can do with the store is in the tools' descriptions.
 */
// i18n-ignore: text the language model reads (rule 11), not UI
export function shopifyContextText(context: ShopifyCallContextData | null): string {
  if (!context?.connected) return ''
  const parts: string[] = []
  if (context.customer)
    parts.push(
      [
        `What the store knows about the caller:\nThe caller's phone number belongs to the store customer ${context.customer.name ?? '(no name)'}${context.customer.email ? `, ${context.customer.email}` : ''}, with ${context.customer.orders} order${context.customer.orders === 1 ? '' : 's'}.`,
        ...context.orders.map(orderText),
      ].join('\n'),
    )
  if (context.policies.length)
    parts.push(
      `The store's policies, for questions about returns, refunds and shipping:\n${context.policies.map(p => `${p.title}:\n${p.text}`).join('\n\n')}`,
    )
  return parts.length ? fenced(parts.join('\n\n')) : ''
}

// i18n-ignore: text the language model reads (rule 11), not UI
export function findOrdersReply(data: ShopifyFindOrdersData | null): string {
  if (!data || data.problem === 'failed' || data.problem === 'no_store')
    return 'The store could not be reached. Tell the caller you cannot check orders right now, and offer to take a message.'
  if (data.problem === 'nothing')
    return 'Ask the caller for an order number, their name, email address or phone number first.'
  if (data.orders.length === 0)
    return 'No order matched. Ask for something else to search by (the order number, the email address used for the order, or the name on it), or check the spelling.'
  return [
    fenced(data.orders.map(orderText).join('\n')),
    data.orders.length > 1
      ? 'If more than one order fits, tell the caller the state of the one they already named (by number, date or items); ask which one they mean only when that does not settle it. What the owner wrote about shipping in general does not replace it.'
      : 'Tell the caller the state of this order, in your own words. What the owner wrote about shipping in general does not replace it.',
  ].join('\n')
}

// i18n-ignore: text the language model reads (rule 11), not UI
export function findProductsReply(data: ShopifyFindProductsData | null): string {
  if (!data || data.problem)
    return 'The store could not be reached. Tell the caller you cannot check products right now.'
  if (data.products.length === 0) return 'No product matched. Ask the caller to describe it another way.'
  const text = data.products
    .map(p =>
      [
        p.title,
        ...p.variants.map(
          v =>
            `- ${v.title === 'Default Title' ? 'standard' : v.title}: ${v.price ?? 'no price'}, ${v.available ? (v.inStock !== null && v.inStock > 0 ? `in stock (${v.inStock})` : 'available') : 'sold out'}`,
        ),
      ].join('\n'),
    )
    .join('\n')
  return fenced(text)
}

// i18n-ignore: text the language model reads (rule 11), not UI
export function changeReply(change: ShopChange, data: ShopifyChangeOrderData | null): string {
  if (!data || data.status === 'failed' || data.status === 'no_store')
    return 'The change did not go through. Tell the caller, and offer to take a message so the team can do it.'
  if (data.status === 'done')
    return {
      return: `The return is started${data.detail ? ` (${data.detail})` : ''}. Tell the caller the store will review it and send the next steps by email.`,
      address: 'The shipping address is changed. Tell the caller it is done.',
      cancel:
        'The order is cancelled and will be refunded to the original payment method. Tell the caller they get an email confirmation.',
    }[change]
  if (data.status === 'not_verified') {
    const asks = data.missing.map(id => PROOF_WORDS[id]).filter(Boolean)
    if (data.mismatch)
      return 'What the caller said does not match the order, so nothing was changed. Do not say which detail was wrong. Ask them to check the details once more; if it still does not match, offer to take a message.'
    return `Ask the caller for ${asks.join(' and ')} first, then use this tool again.`
  }
  if (data.status === 'not_found') return 'No order has this number. Find the order with find_orders first.'
  if (data.status === 'too_late')
    return `This order cannot be changed this way any more${data.detail ? ` (${data.detail})` : ''}. Tell the caller, and offer to take a message for the team.`
  return 'You cannot make this change. Offer to take a message for the team instead.'
}

/** A detail the caller may not have given: the model leaves it out then. */
// i18n-ignore: text the language model reads (rule 11), not UI
export const leaveOutUnsaid = (text: string) => `${text} Leave it out if the caller did not say.`

/** find_orders and find_products as the model sees them: the tool's description and each parameter's. */
// i18n-ignore: text the language model reads (rule 11), not UI
export const SHOP_LOOKUP_TEXT = {
  find_orders: {
    description:
      "Find orders in the business's online store. Search by anything the caller gives: the order number, an email address, a name, a postcode, a phone number, or set caller_number to search by the number they are calling from. Use it whenever the caller asks about an order.",
    order_number: leaveOutUnsaid('The order number, like 1001.'),
    email: leaveOutUnsaid('An email address used for the order.'),
    name: leaveOutUnsaid('The name the order is under.'),
    postcode: leaveOutUnsaid('The postcode the order ships to; it narrows a search by name or email.'),
    phone: leaveOutUnsaid('Another phone number the order is under, in international form like +15035550142.'),
    caller_number: 'true: search by the number the caller is calling from.',
    status: 'Only orders in this state; leave it out for all.',
  },
  find_products: {
    description: "Find products in the business's online store: price, sizes or colors, and whether they are in stock.",
    query: 'What the caller is looking for, in a few words.',
  },
} as const

/** The descriptions of the store's change tools (the owner can change them, EDITABLE_TOOLS). */
// i18n-ignore: text the language model reads (rule 11), not UI
export const SHOP_CHANGE_TEXT = {
  start_return:
    'Start a return for an order the caller received, after the caller said yes to it. The store reviews it and emails the next steps. Never use it to cancel an order.',
  change_shipping_address:
    'Change where an order that has not shipped yet is sent. Ask for the street, the city and the postcode of the new address, read the whole address back, and make the change only after the caller said yes.',
  cancel_order:
    'Cancel an order that has not shipped yet, after the caller said yes to cancelling it. The payment is refunded.',
} as const
