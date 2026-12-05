// The assistant and the business's Shopify store during a call (LIN-666, docs/crm-sync.md "Shopify"): the caller's
// customer and last orders at call start, order and product search, and the changes the business allows (a return,
// a new shipping address, a cancellation). Reading needs no check (be as helpful as possible); a
// change runs only after the caller gave what the business picked (Integrations › Shopify, "Before a change") and it
// matched the order. The comparison is here, never left to the model. Shopify's HTTP is in @linedesk/connectors.
import {
  appSettingOn,
  type ShopChange,
  type ShopCustomerView,
  type ShopifyCallContextData,
  type ShopifyCallSetup,
  type ShopifyChangeOrderData,
  type ShopifyFindOrdersData,
  type ShopifyFindProductsData,
  type ShopOrderView,
  type ShopVerify,
  SHOP_VERIFY_SETTINGS,
} from '@linedesk/actions'
import {
  AppError,
  createShopifyStore,
  quoteTerm,
  samePhone,
  type ShopifyAddress,
  type ShopifyOrder,
  type ShopifyPolicy,
  type ShopifyStore,
  type TokenSource,
} from '@linedesk/connectors'
import { type AppConnection, app_connections, calls, type Tx } from '@linedesk/db'
import { and, eq } from 'drizzle-orm'
import { appServicesOf, appTokenSource, errorMessage } from './app-connections.ts'
import type { Actor } from './context.ts'
import { type Handler, type HandlerCtx, Reject } from './handler-context.ts'

type CallRow = typeof calls.$inferSelect

/** How many orders a search or the call start gives the assistant. */
const ORDERS_SHOWN = 5
/** A policy longer than this is cut: the assistant's instructions stay short. */
const POLICY_MAX = 1500
/** Wrong answers to the checks one call may give before no change is possible on it any more. */
const MISMATCHES_PER_CALL = 3
const POLICY_TTL_MS = 10 * 60_000

export const SHOP_CHANGE_SWITCH: Record<ShopChange, 'shop_returns' | 'shop_address' | 'shop_cancel'> = {
  return: 'shop_returns',
  address: 'shop_address',
  cancel: 'shop_cancel',
}

const storeOf = (ctx: Pick<HandlerCtx, 'apps'>): ShopifyStore => appServicesOf(ctx).shopify?.() ?? createShopifyStore()

async function loadCall(tx: Tx, actor: Actor, callId: string): Promise<CallRow> {
  if (!actor.workspaceId) throw new Reject('no workspace (send x-workspace-id)')
  const [call] = await tx
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.workspace_id, actor.workspaceId)))
  if (!call) throw Reject.t('server.api.callNotFound')
  return call
}

async function shopConnection(tx: Tx, workspaceId: string): Promise<AppConnection | null> {
  const [connection] = await tx
    .select()
    .from(app_connections)
    .where(and(eq(app_connections.workspace_id, workspaceId), eq(app_connections.provider, 'shopify')))
  return connection ?? null
}

/** What call.start tells the agent: the changes the business allows and the checks they need; null: no store. */
export async function shopifyCallSetup(tx: Tx, workspaceId: string): Promise<ShopifyCallSetup | null> {
  const connection = await shopConnection(tx, workspaceId)
  if (!connection) return null
  const changes = (Object.keys(SHOP_CHANGE_SWITCH) as ShopChange[]).filter(change =>
    appSettingOn(connection.settings, SHOP_CHANGE_SWITCH[change], 'shopify'),
  )
  const proof = SHOP_VERIFY_SETTINGS.filter(id => appSettingOn(connection.settings, id, 'shopify'))
  return { changes, proof }
}

// --- How the assistant sees it -----------------------------------------------------------------

const words = (value: string) => value.toLowerCase().replaceAll('_', ' ')

/**
 * Shopify's order and shipment states in plain words the assistant can say in any language (rule 11): "unfulfilled"
 * is store jargon, and a caller hears it as is. A state not listed here keeps its own words.
 */
// i18n-ignore: text the voice assistant reads (rule 11), not shown in the app
const ORDER_STATE_WORDS: Record<string, string> = {
  UNFULFILLED: 'not shipped yet',
  OPEN: 'not shipped yet',
  REQUEST_DECLINED: 'not shipped yet',
  RESTOCKED: 'not shipped, the items went back to stock',
  IN_PROGRESS: 'being prepared, not shipped yet',
  PENDING_FULFILLMENT: 'being prepared, not shipped yet',
  ON_HOLD: 'on hold, not shipped yet',
  SCHEDULED: 'scheduled to ship later',
  PARTIALLY_FULFILLED: 'partly shipped',
  FULFILLED: 'shipped',
  FULFILLMENT_NOT_REQUIRED: 'nothing to ship',
}
// Shopify's FulfillmentDisplayStatus: one shipment, from the label to the door.
// i18n-ignore: text the voice assistant reads (rule 11), not shown in the app
const SHIPMENT_STATE_WORDS: Record<string, string> = {
  SUBMITTED: 'sent to the warehouse, not shipped yet',
  LABEL_PURCHASED: 'label created, not with the carrier yet',
  LABEL_PRINTED: 'label created, not with the carrier yet',
  CONFIRMED: 'label created, not with the carrier yet',
  LABEL_VOIDED: 'shipping label cancelled',
  FULFILLED: 'shipped',
  MARKED_AS_FULFILLED: 'shipped',
  CARRIER_PICKED_UP: 'picked up by the carrier',
  ATTEMPTED_DELIVERY: 'delivery attempted, not delivered yet',
  CANCELED: 'shipment cancelled',
  FAILURE: 'no tracking information',
}
const orderState = (value: string) => ORDER_STATE_WORDS[value] ?? words(value)
const shipmentState = (value: string) => SHIPMENT_STATE_WORDS[value] ?? words(value)
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null)

/**
 * Where an order goes, as the assistant may say it before any check: the city and country only. Never the name, the
 * street or the postcode: those are what the checks before a change compare (security review of #1531), and an
 * unchecked caller must not hear a stranger's address.
 */
function addressLine(address: ShopifyAddress | null): string | null {
  if (!address) return null
  const parts = [address.city, address.province, address.country].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

export function orderView(order: ShopifyOrder): ShopOrderView {
  const status = order.cancelledAt
    ? // i18n-ignore: text the voice assistant reads (rule 11), not shown in the app
      `cancelled on ${day(order.cancelledAt)}`
    : order.fulfillmentStatus
      ? orderState(order.fulfillmentStatus)
      : 'unknown'
  return {
    number: order.name,
    placedOn: day(order.createdAt) ?? '',
    status,
    payment: order.financialStatus ? words(order.financialStatus) : null,
    total: order.total,
    items: order.items.map(item => `${item.quantity} × ${item.title}`),
    shipTo: addressLine(order.shippingAddress),
    shipments: order.shipments.map(s =>
      [
        s.status ? shipmentState(s.status) : 'shipment',
        s.carrier ? `with ${s.carrier}` : null,
        s.tracking ? `tracking number ${s.tracking}` : null,
        s.deliveredAt
          ? `delivered ${day(s.deliveredAt)}`
          : s.estimatedDelivery
            ? `expected ${day(s.estimatedDelivery)}`
            : null,
      ]
        .filter(Boolean)
        .join(', '),
    ),
    // Not the name: it is a check before a change (see addressLine).
    customer: null,
  }
}

// --- Searching -------------------------------------------------------------------------------

/** "#1001", "1001", "order 1001" → "1001"; null when there are no digits. */
export const orderDigits = (value: string) => value.replace(/\D/g, '') || null

/** Postcodes compared without spaces and case; US ZIP+4 on its first five digits. */
export function samePostcode(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string) => v.replace(/[\s-]/g, '').toUpperCase()
  if (!a || !b) return false
  const x = norm(a)
  const y = norm(b)
  if (/^\d{5}(\d{4})?$/.test(x) && /^\d{5}(\d{4})?$/.test(y)) return x.slice(0, 5) === y.slice(0, 5)
  return x === y
}

const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1)

/**
 * Whether the name the caller gave is the one on the order: their family name must be the family name of the shipping
 * name or of the customer. Speech recognition spells first names loosely, so only the family name is
 * compared, and a first name alone never passes.
 */
export function sameName(given: string | null | undefined, order: ShopifyOrder): boolean {
  const said = plain(given ?? '')
  if (said.length < 2) return false
  const familyNames = [order.shippingAddress?.name, order.customer?.name]
    .map(name => plain(name ?? '').at(-1))
    .filter((name): name is string => !!name)
  return familyNames.includes(said.at(-1)!)
}

const gidNumber = (gid: string) => gid.split('/').at(-1) ?? gid

const STATUS_QUERY: Record<string, string> = {
  open: 'status:open',
  // A cancelled order counts as unshipped at Shopify; the caller means one still on its way.
  unshipped: 'fulfillment_status:unshipped AND -status:cancelled',
  shipped: 'fulfillment_status:shipped',
  cancelled: 'status:cancelled',
}

type OrderSearch = {
  orderNumber?: string
  email?: string
  name?: string
  postcode?: string
  phone?: string
  status?: string
}

/**
 * A phone number as the caller said it, in the form the store keeps (E.164): "(503) 555-0118" and "503-555-0118" find
 * nothing at Shopify, "+15035550118" does. Ten digits are a North American number while the caller's own number is
 * one too (or unknown); anything else is passed on as said.
 */
export function phoneForSearch(spoken: string, callerNumber?: string | null): string | null {
  const said = spoken.trim()
  const digits = said.replace(/\D/g, '')
  if (!digits) return null
  if (said.startsWith('+')) return `+${digits}`
  if (digits.startsWith('00')) return `+${digits.slice(2)}`
  const northAmerican = !callerNumber || callerNumber.startsWith('+1')
  if (northAmerican && digits.length === 10) return `+1${digits}`
  if (northAmerican && digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return digits
}

/** Words that are a title, not part of the name ("Mr Weber", "Frau Dr. Weber"). */
const TITLES = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'mister',
  'missus',
  'sir',
  'madam',
  'dr',
  'prof',
  'herr',
  'frau',
])

/** A word of a name as compared: plain letters; null for a title or an initial ("J."). */
const nameWord = (word: string) => {
  const w = plain(word)[0]
  return w && !TITLES.has(w) ? w : null
}

/** The name as the caller said it, without titles and initials: the first names (null: none) and the family name. */
function nameParts(name: string): { first: string | null; family: string } | null {
  const words = name.split(/\s+/).filter(word => nameWord(word))
  if (words.length === 0) return null
  return { first: words.length > 1 ? words.slice(0, -1).join(' ') : null, family: words.at(-1)! }
}

/** Whether two words differ in at most one letter (one added, left out or changed). */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1)
}

/**
 * Whether one of these names has the family name the caller said or, from five letters on, one that differs in one
 * letter ("Brenan" as speech recognition heard Brennan). Only the family name counts: speech recognition spells first
 * names loosely, and a first name never makes up for another family name.
 */
function familyFits(given: string, names: (string | null | undefined)[]): boolean {
  const said = given
    .split(/\s+/)
    .map(nameWord)
    .filter((w): w is string => !!w)
    .at(-1)
  if (!said) return false
  return names.some(name => {
    const family = plain(name ?? '').at(-1)
    return !!family && (family === said || (said.length >= 5 && oneEditApart(family, said)))
  })
}

/** Whether an order a name search found belongs to that name (its customer or its shipping name); else it is dropped. */
export const nameFits = (given: string, order: ShopifyOrder) =>
  familyFits(given, [order.customer?.name, order.shippingAddress?.name])

/**
 * The customer searches for a name, most exact first: the first and the family name, then the family name alone
 * ("Michael Brennan" for Mike Brennan), then its first four letters ("Brenan" as speech recognition heard Brennan).
 * Only field searches: Shopify stems free text ("Weber" finds every order from the web shop), so a free-text first and
 * family name found the order of another customer with the same first name (LIN-899). One word is a family name,
 * never a first name.
 */
export function nameQueries(name: string): string[] {
  const parts = nameParts(name)
  if (!parts) return []
  const family = `last_name:${quoteTerm(parts.family)}`
  const queries = parts.first ? [`first_name:${quoteTerm(parts.first)} AND ${family}`, family] : [family]
  const stem = plain(parts.family)
    .join('')
    .replace(/[^a-z]/g, '')
  if (stem.length >= 5) queries.push(`last_name:${stem.slice(0, 4)}*`)
  return queries
}

/** At most this many customers one name brings into the order search. */
const CUSTOMERS_PER_NAME = 5

/** The customers with the name the caller said: the first customer search that finds one whose family name fits. */
async function customersNamed(store: ShopifyStore, token: TokenSource, name: string) {
  for (const query of nameQueries(name)) {
    const found = await store.findCustomers(token, query, CUSTOMERS_PER_NAME)
    const named = found.filter(c => familyFits(name, [c.name]))
    if (named.length) return named
  }
  return []
}

const byCustomers = (customers: { id: string }[]) =>
  `(${customers.map(c => `customer_id:${gidNumber(c.id)}`).join(' OR ')})`

/** At most this many searches at the store for one lookup. */
const SEARCHES_PER_LOOKUP = 6

/**
 * The orders matching what the caller said, newest first. Everything they said together first; when that finds
 * nothing, each detail alone (order number, email, phone, name, in that order), so one detail the speech recognition
 * got wrong does not hide the order. A postcode narrows the others down; alone it finds none. A phone number or a
 * name finds the customers first, then their orders; an order a name search returns for another name is dropped.
 */
export async function searchOrders(
  store: ShopifyStore,
  token: TokenSource,
  search: OrderSearch,
  callerNumber?: string | null,
): Promise<ShopifyOrder[] | null> {
  // Each detail the caller gave, with its searches, most exact first.
  const details: string[][] = []
  // A phone number or name that no customer has: nothing found (not: nothing to search by).
  let noCustomer = false
  const digits = search.orderNumber ? orderDigits(search.orderNumber) : null
  if (digits) details.push([`(name:${quoteTerm(`#${digits}`)} OR name:${quoteTerm(digits)})`])
  if (search.email?.trim()) details.push([`email:${quoteTerm(search.email.trim())}`])
  const phone = search.phone ? phoneForSearch(search.phone, callerNumber) : null
  if (phone) {
    // An order keeps the customer's number on the customer: find them by it, then their orders.
    const customers = await store.findCustomers(token, `phone:${quoteTerm(phone)}`, 3)
    if (customers.length) details.push([byCustomers(customers)])
    else noCustomer = true
  }
  const name = search.name?.trim() || null
  const named = name ? await customersNamed(store, token, name) : []
  const byName = named.length ? byCustomers(named) : null
  if (byName) details.push([byName])
  else if (name) noCustomer = true
  if (details.length === 0) return noCustomer ? [] : null
  const status = search.status && search.status !== 'any' ? STATUS_QUERY[search.status] : undefined
  const first = search.postcode ? 20 : ORDERS_SHOWN
  const tried = new Set<string>()
  const run = async (terms: string[]) => {
    const query = [...terms, status].filter(Boolean).join(' AND ')
    if (tried.has(query) || tried.size >= SEARCHES_PER_LOOKUP) return []
    tried.add(query)
    let found = await store.findOrders(token, query, first)
    if (name && byName && terms.includes(byName)) found = found.filter(o => nameFits(name, o))
    return search.postcode ? found.filter(o => samePostcode(o.shippingAddress?.zip, search.postcode)) : found
  }
  const together = await run(details.map(d => d[0]!))
  if (together.length) return together.slice(0, ORDERS_SHOWN)
  for (const searches of details)
    for (const query of searches) {
      const found = await run([query])
      if (found.length) return found.slice(0, ORDERS_SHOWN)
    }
  return []
}

// --- Policies, kept for a while per store -----------------------------------------------------

const policyCache = new Map<string, { at: number; policies: ShopifyPolicy[] }>()

async function policiesOf(store: ShopifyStore, token: TokenSource, connection: AppConnection) {
  const cached = policyCache.get(connection.id)
  if (cached && Date.now() - cached.at < POLICY_TTL_MS) return cached.policies
  const policies = await store.policies(token)
  policyCache.set(connection.id, { at: Date.now(), policies })
  return policies
}

// --- Checks before a change -------------------------------------------------------------------

/** Calls that made their change: one change per call (this API process), so one call cannot work through orders. */
const changesDone = new Set<string>()

/** Wrong answers per call (this API process); a few, then no change on that call. */
const mismatches = new Map<string, { count: number; at: number }>()
const MISMATCH_TTL_MS = 2 * 60 * 60_000

function mismatchCount(callId: string) {
  const entry = mismatches.get(callId)
  if (!entry || Date.now() - entry.at > MISMATCH_TTL_MS) return 0
  return entry.count
}

function countMismatch(callId: string) {
  for (const [id, entry] of mismatches) if (Date.now() - entry.at > MISMATCH_TTL_MS) mismatches.delete(id)
  mismatches.set(callId, { count: mismatchCount(callId) + 1, at: Date.now() })
}

type Proof = { name?: string; postcode?: string; email?: string; orderNumber?: string }

/** Which checks the caller has not given yet, and whether one they gave does not match the order. */
export function checkProof(
  required: readonly ShopVerify[],
  proof: Proof,
  order: ShopifyOrder,
  callerNumber: string,
): { missing: ShopVerify[]; mismatch: boolean } {
  const missing: ShopVerify[] = []
  let mismatch = false
  const check = (id: ShopVerify, given: string | undefined, matches: (v: string) => boolean) => {
    if (!required.includes(id)) return
    if (!given?.trim()) missing.push(id)
    else if (!matches(given)) mismatch = true
  }
  check('verify_name', proof.name, v => sameName(v, order))
  check('verify_postcode', proof.postcode, v => samePostcode(v, order.shippingAddress?.zip))
  check('verify_email', proof.email, v => {
    const want = v.trim().toLowerCase()
    return [order.email, order.customer?.email].some(e => e?.toLowerCase() === want)
  })
  check('verify_order_number', proof.orderNumber, v => orderDigits(v) === orderDigits(order.name))
  // Nothing to ask: the number the caller calls from.
  if (required.includes('verify_caller_number')) {
    const phones = [order.phone, order.customer?.phone, order.shippingAddress?.phone]
    if (!phones.some(p => samePhone(callerNumber, p))) mismatch = true
  }
  return { missing, mismatch }
}

// --- Handlers ---------------------------------------------------------------------------------

type StoreAccess = { connection: AppConnection; token: TokenSource; store: ShopifyStore }

/** The workspace's connected store and how to reach it; null: none connected. */
async function storeAccess(ctx: Pick<HandlerCtx, 'tx' | 'apps'>, workspaceId: string): Promise<StoreAccess | null> {
  const connection = await shopConnection(ctx.tx, workspaceId)
  if (!connection) return null
  return { connection, token: appTokenSource(ctx.tx, appServicesOf(ctx), connection), store: storeOf(ctx) }
}

async function withStore<T>(
  ctx: HandlerCtx,
  input: { callId: string },
  run: (args: StoreAccess & { call: CallRow }) => Promise<T>,
): Promise<T | 'no_store'> {
  const call = await loadCall(ctx.tx, ctx.actor, input.callId)
  const access = await storeAccess(ctx, call.workspace_id)
  if (!access) return 'no_store'
  return run({ call, ...access })
}

/**
 * What to search for a product the caller named, in turn until one finds something: what they said, then with the
 * last words left out ("Complete Snowboard Powder" finds nothing: the color is a variant, not in the title). At most
 * three searches, never a single word shorter than three letters.
 */
export function productQueries(query: string): string[] {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const queries: string[] = []
  for (let n = words.length; n >= 1 && queries.length < 3; n--) {
    const candidate = words.slice(0, n).join(' ')
    if (n === 1 && candidate.length < 3) break
    queries.push(candidate)
  }
  return queries.length ? queries : [query.trim()]
}

const failed = (what: string, e: unknown) => console.warn(`shopify ${what}: ${errorMessage(e)}`)

const policyViews = (policies: ShopifyPolicy[]) =>
  policies.map(p => ({
    title: p.title,
    text: p.body.length > POLICY_MAX ? `${p.body.slice(0, POLICY_MAX)}…` : p.body,
  }))

/** Orders by what the caller said; `callerNumber` (the number they call from) only when they asked to search by it. */
async function findOrders(
  { token, store }: StoreAccess,
  input: OrderSearch & { callerNumber?: boolean },
  fromNumber: string | null,
): Promise<ShopifyFindOrdersData> {
  const phone = input.phone ?? (input.callerNumber && fromNumber ? fromNumber : undefined)
  try {
    const orders = await searchOrders(store, token, { ...input, phone }, fromNumber)
    if (orders === null) return { orders: [], problem: 'nothing' }
    return { orders: orders.map(orderView), problem: null }
  } catch (e) {
    failed('find orders', e)
    return { orders: [], problem: 'failed' }
  }
}

async function findProducts({ token, store }: StoreAccess, asked: string): Promise<ShopifyFindProductsData> {
  try {
    let products: Awaited<ReturnType<ShopifyStore['findProducts']>> = []
    for (const query of productQueries(asked)) {
      products = await store.findProducts(token, query)
      if (products.length) break
    }
    return {
      products: products.map(p => ({
        title: p.title,
        variants: p.variants.map(v => ({
          title: v.title,
          price: v.price,
          available: v.available,
          inStock: v.inStock,
        })),
      })),
      problem: null,
    }
  } catch (e) {
    failed('find products', e)
    return { products: [], problem: 'failed' }
  }
}

/**
 * The store for Try a question (knowledge-try.ts, LIN-824): what a call gets from it, without a call. No caller
 * number, so no customer and no orders at the start; the lookups read only, and nothing can be changed.
 */
export type StoreLookups = {
  setup: ShopifyCallSetup
  context: ShopifyCallContextData
  findOrders: (input: OrderSearch) => Promise<ShopifyFindOrdersData>
  findProducts: (query: string) => Promise<ShopifyFindProductsData>
}

export async function storeLookups(
  ctx: Pick<HandlerCtx, 'tx' | 'apps'>,
  workspaceId: string,
): Promise<StoreLookups | null> {
  const [setup, access] = [await shopifyCallSetup(ctx.tx, workspaceId), await storeAccess(ctx, workspaceId)]
  if (!setup || !access) return null
  const policies = await policiesOf(access.store, access.token, access.connection).catch(
    e => (failed('policies', e), [] as ShopifyPolicy[]),
  )
  return {
    setup,
    context: { connected: true, customer: null, orders: [], policies: policyViews(policies) },
    findOrders: input => findOrders(access, input, null),
    findProducts: query => findProducts(access, query),
  }
}

export const shopifyCallHandlers: Record<string, Handler> = {
  'shopify.callContext': async (ctx, input: { callId: string }) => {
    const result = await withStore(ctx, input, async ({ call, connection, token, store }) => {
      const [customerFound, policies] = await Promise.all([
        call.from_number && /^\+\d{7,15}$/.test(call.from_number)
          ? store
              .findCustomers(token, `phone:${quoteTerm(call.from_number)}`, 1)
              .catch(e => (failed('customer', e), []))
          : Promise.resolve([]),
        policiesOf(store, token, connection).catch(e => (failed('policies', e), [] as ShopifyPolicy[])),
      ])
      const found = customerFound[0] ?? null
      const orders = found
        ? await store.findOrders(token, `customer_id:${gidNumber(found.id)}`, 3).catch(e => (failed('orders', e), []))
        : []
      // The first name only (a greeting), never the email or the family name: those are checks before a change.
      const customer: ShopCustomerView | null = found
        ? { name: found.name?.split(/\s+/)[0] ?? null, email: null, orders: found.ordersCount }
        : null
      const data: ShopifyCallContextData = {
        connected: true,
        customer,
        orders: orders.map(orderView),
        policies: policyViews(policies),
      }
      return data
    })
    return { rows: {}, data: result === 'no_store' ? ({ connected: false } satisfies ShopifyCallContextData) : result }
  },

  'shopify.findOrders': async (ctx, input: OrderSearch & { callId: string; callerNumber?: boolean }) => {
    const result = await withStore(ctx, input, ({ call, ...access }) => findOrders(access, input, call.from_number))
    return { rows: {}, data: result === 'no_store' ? { orders: [], problem: 'no_store' } : result }
  },

  'shopify.findProducts': async (ctx, input: { callId: string; query: string }) => {
    const result = await withStore(ctx, input, access => findProducts(access, input.query))
    return { rows: {}, data: result === 'no_store' ? { products: [], problem: 'no_store' } : result }
  },

  'shopify.changeOrder': async (
    ctx,
    input: {
      callId: string
      orderNumber: string
      change: ShopChange
      proof: Proof
      items?: string[]
      address?: { address1: string; address2?: string; city?: string; zip?: string }
      reason?: string
    },
  ) => {
    const result = await withStore(
      ctx,
      input,
      async ({ call, connection, token, store }): Promise<ShopifyChangeOrderData> => {
        if (!appSettingOn(connection.settings, SHOP_CHANGE_SWITCH[input.change], 'shopify'))
          return { status: 'not_allowed', detail: null }
        if (changesDone.has(call.id)) return { status: 'not_allowed', detail: 'one change per call' }
        if (mismatchCount(call.id) >= MISMATCHES_PER_CALL)
          return { status: 'not_allowed', detail: 'too many wrong answers' }
        const digits = orderDigits(input.orderNumber)
        if (!digits) return { status: 'not_found', detail: null }
        let order: ShopifyOrder | undefined
        try {
          order = (
            await store.findOrders(token, `name:${quoteTerm(`#${digits}`)} OR name:${quoteTerm(digits)}`, 5)
          ).find(o => orderDigits(o.name) === digits)
        } catch (e) {
          failed('change: find order', e)
          return { status: 'failed', detail: null }
        }
        if (!order) return { status: 'not_found', detail: null }
        const required = SHOP_VERIFY_SETTINGS.filter(id => appSettingOn(connection.settings, id, 'shopify'))
        // The order number alone proves nothing (it names the order): at least one other check (the settings refuse
        // anything less too).
        if (!required.some(id => id !== 'verify_order_number')) return { status: 'not_allowed', detail: null }
        const { missing, mismatch } = checkProof(required, input.proof, order, call.from_number)
        if (mismatch) countMismatch(call.id)
        if (missing.length || mismatch) return { status: 'not_verified', missing, mismatch }
        const note = [`Linedesk call ${call.id}`, input.reason].filter(Boolean).join(': ')
        try {
          if (input.change === 'return') {
            const lines = await store.returnableLines(token, order.id)
            const wanted = input.items?.length
              ? lines.filter(line => input.items!.some(item => line.title.toLowerCase().includes(item.toLowerCase())))
              : lines
            const returnable = wanted.filter(line => line.quantity > 0 && line.fulfillmentLineItemId)
            // i18n-ignore: text the voice assistant reads (rule 11), not shown in the app
            if (returnable.length === 0) return { status: 'too_late', detail: 'nothing on this order can be returned' }
            const name = await store.requestReturn(token, order.id, returnable, note)
            changesDone.add(call.id)
            return { status: 'done', detail: name }
          }
          // An address or a cancellation only before anything left the warehouse.
          if (order.cancelledAt) return { status: 'too_late', detail: 'cancelled already' }
          if (order.fulfillmentStatus && order.fulfillmentStatus !== 'UNFULFILLED')
            return { status: 'too_late', detail: orderState(order.fulfillmentStatus) }
          if (input.change === 'address') {
            // i18n-ignore: text the voice assistant reads (rule 11), not shown in the app
            if (!input.address?.address1) return { status: 'failed', detail: 'no new address' }
            await store.updateShippingAddress(token, order.id, input.address)
            changesDone.add(call.id)
            return { status: 'done', detail: null }
          }
          await store.cancelOrder(token, order.id, note)
          changesDone.add(call.id)
          return { status: 'done', detail: null }
        } catch (e) {
          failed(`change ${input.change}`, e)
          return { status: 'failed', detail: e instanceof AppError && e.kind === 'invalid' ? e.message : null }
        }
      },
    )
    return { rows: {}, data: result === 'no_store' ? { status: 'no_store', detail: null } : result }
  },
}
