// Server admin › Billing: the page's arithmetic, kept out of the components so it is
// tested on its own. Money crosses the API in cents (actions) and micros (ledger); the page shows and takes dollars.
import type { AdminBillingSummary, AdminBillRow, AdminBillStatus, BillingEventFilter } from '@linedesk/actions'
import { BILLING_EVENT_FILTERS } from '@linedesk/actions'
import type { BillingRules, SignupCountRule, SignupRules } from '@linedesk/db/types'
import { SIGNUP_RULE_RANGES } from '@linedesk/db/types'
import { fmt, intlLocale } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'
import type { LineState } from '../ui/FeatureLine.tsx'
import { formatUsd } from './model.ts'
import { stripeEventsHref } from './route.ts'

/** The most one money action moves: $100,000 (the actions' 10,000,000 cents). */
export const MAX_ACTION_CENTS = 10_000_000

export const usdOfCents = (cents: number) => formatUsd(cents / 100)
export const usdOfMicros = (micros: number) => formatUsd(micros / 1_000_000)
/** A price a minute (in micros): 2 to 4 decimals, so a sub-cent price never rounds ($0.05, $0.0085). */
export const rateOfMicros = (micros: number) => i18n().format.rate(micros / 1_000_000, 'USD')

/**
 * A dollar amount typed by the admin ("20", "$1,250.50", "-5" where `negative` allows it) in whole cents. Empty, zero,
 * more than two decimals or over `max` cents is a problem the field shows.
 */
export function parseDollars(
  text: string,
  { negative = false, zero = false, max = MAX_ACTION_CENTS }: { negative?: boolean; zero?: boolean; max?: number } = {},
): { cents: number } | { problem: string } {
  const { t } = i18n()
  const value = text
    .trim()
    .replace(/^(-?)\$/, '$1')
    .replace(/,/g, '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return { problem: t('admin.bills.amount.invalid') }
  const cents = Math.round(Number(value) * 100)
  if (cents < 0 && !negative) return { problem: t('admin.bills.amount.positive') }
  if (cents === 0 && !zero) return { problem: t('admin.bills.amount.zero') }
  if (Math.abs(cents) > max) return { problem: t('admin.bills.amount.max', { amount: usdOfCents(max) }) }
  return { cents }
}

/** A whole number typed in a field, within its range; empty is null when `empty` allows it. */
export function parseCount(
  text: string,
  min: number,
  max: number,
  { empty = false }: { empty?: boolean } = {},
): { value: number | null } | { problem: string } {
  const value = text.trim()
  if (!value && empty) return { value: null }
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    return { problem: i18n().t('admin.bills.count.invalid', { min, max }) }
  return { value: Number(value) }
}

/** One per dialog: the same request sent twice (a retry, a double click) moves money once (Stripe's idempotency key). */
export const newRequestId = () => crypto.randomUUID()

/** What the reason field takes (the actions' rule): 3 to 500 characters once trimmed. */
export const reasonProblem = (reason: string): string | null =>
  reason.trim().length < 3
    ? i18n().t('admin.bills.reason.missing')
    : reason.trim().length > 500
      ? i18n().t('admin.bills.reason.long')
      : null

// ---- The billing rules editor ----

type Unit = 'seconds' | 'minutes' | 'count' | 'cents' | 'micros'
/**
 * The rule fields the editor shows besides the levels, with the unit the editor shows: seconds stored, `minutes` shown
 * (a whole number of seconds), cents and micros shown in dollars.
 */
export const RULE_FIELDS = [
  ['workspaceMonthlyCents', 'cents'],
  ['workspaceYearlyCents', 'cents'],
  ['partnerMonthlyCents', 'cents'],
  ['partnerYearlyCents', 'cents'],
  ['trialDays', 'count'],
  ['includedStandardSeconds', 'minutes'],
  ['balanceBufferMicros', 'micros'],
  ['concurrentCallsPerWorkspace', 'count'],
  ['concurrentCallsMaxPerWorkspace', 'count'],
  ['extraCallCents', 'cents'],
  ['concurrentCallsBase', 'count'],
  ['trialConcurrentCalls', 'count'],
  ['billedTransferCapSeconds', 'minutes'],
  ['callLimitGraceSeconds', 'seconds'],
  ['includedNumberMaxCents', 'cents'],
  ['rechargeCapPerWorkspaceCents', 'cents'],
] as const satisfies readonly (readonly [Exclude<keyof BillingRules, 'levels'>, Unit])[]
export type RuleField = (typeof RULE_FIELDS)[number][0]

/**
 * The form's text per field: `levels.<level>.price` in dollars a minute, `levels.<level>.factor`, the rest by unit.
 * Stripe Tax is no field here: its switch is on the Stripe page (TaxCard in Billing.tsx).
 */
export type RulesForm = Record<string, string>

const DIVISOR: Record<Unit, number> = { seconds: 1, minutes: 60, count: 1, cents: 100, micros: 1_000_000 }
/** An amount of dollars as the field shows it: whole dollars as they are ("11"), cents with both digits ("0.10"). */
const dollars = (value: number) => {
  const text = String(value)
  return /\.\d$/.test(text) ? `${text}0` : text
}
const shown = (value: number, unit: Unit) =>
  unit === 'cents' || unit === 'micros' ? dollars(value / DIVISOR[unit]) : String(value / DIVISOR[unit])

/** The form for the rules in effect. */
export function rulesForm(rules: BillingRules): RulesForm {
  const form: RulesForm = {}
  for (const [field, unit] of RULE_FIELDS) form[field] = shown(rules[field], unit)
  for (const [name, level] of Object.entries(rules.levels)) {
    form[`levels.${name}.price`] = dollars(level.microsPerMinute / 1_000_000)
    form[`levels.${name}.factor`] = level.allowanceFactor === null ? '' : String(level.allowanceFactor)
  }
  return form
}

const stored = (text: string, unit: Unit): number | null => {
  const value = text.trim()
  if (!/^\d+(\.\d+)?$/.test(value)) return null
  const out = Number(value) * DIVISOR[unit]
  return Number.isInteger(Math.round(out * 1e6) / 1e6) ? Math.round(out) : null
}

/**
 * After a rules card's lede: the server's floor that Save refuses to go under, once for the card instead of under each
 * field. Plans: a month, 12 of it a year, and at most 12 monthly fees; call minutes: a minute, when there is one.
 */
export function rulesFloorText(group: string, minPlanCents: number, minMicrosPerMinute: number): string | undefined {
  const { t } = i18n()
  if (group === 'plans')
    return t('admin.bills.rules.planFloor.line', {
      monthly: usdOfCents(minPlanCents),
      yearly: usdOfCents(12 * minPlanCents),
    })
  if (group === 'minutes' && minMicrosPerMinute > 0)
    return t('admin.bills.rules.minuteFloor.line', { amount: rateOfMicros(minMicrosPerMinute) })
  return undefined
}

/**
 * The rules to store from the form: what differs from the defaults, and null for a field at its default, so it follows
 * a later change of the default (the server merges over the stored rules, and null resets a field). Every field is
 * sent. A changed level is stored whole. `problems`: the fields that are not a number in their unit (the server checks
 * the ranges and the minimum prices).
 */
export function rulesFromForm(
  form: RulesForm,
  defaults: BillingRules,
): { rules: Record<string, unknown>; problems: [] } | { problems: string[] } {
  const rules: Record<string, unknown> = {}
  const problems: string[] = []
  for (const [field, unit] of RULE_FIELDS) {
    // An empty field takes the default (its placeholder), like a field that says the default.
    const value = (form[field] ?? '').trim() ? stored(form[field] ?? '', unit) : defaults[field]
    if (value === null) problems.push(field)
    else rules[field] = value !== defaults[field] ? value : null
  }
  const levels: Record<string, { microsPerMinute: number; allowanceFactor: number | null } | null> = {}
  for (const [name, fallback] of Object.entries(defaults.levels)) {
    const priceText = form[`levels.${name}.price`] ?? ''
    const price = priceText.trim() ? stored(priceText, 'micros') : fallback.microsPerMinute
    const factorText = (form[`levels.${name}.factor`] ?? '').trim()
    const factor = factorText ? stored(factorText, 'count') : null
    if (price === null) problems.push(`levels.${name}.price`)
    if (factorText && factor === null) problems.push(`levels.${name}.factor`)
    if (price === null || (factorText && factor === null)) continue
    levels[name] =
      price !== fallback.microsPerMinute || factor !== fallback.allowanceFactor
        ? { microsPerMinute: price, allowanceFactor: factor }
        : null
  }
  if (Object.keys(levels).length) rules.levels = levels
  return problems.length ? { problems } : { rules, problems: [] }
}

/**
 * The rules editor's groups, in the order the page shows them: every rule field in exactly one (tested), the price per
 * minute of each level in `minutes`. Stripe Tax is its own group after them.
 */
export const RULE_GROUPS = [
  {
    id: 'plans',
    fields: [
      'workspaceMonthlyCents',
      'workspaceYearlyCents',
      'partnerMonthlyCents',
      'partnerYearlyCents',
      'includedNumberMaxCents',
    ],
  },
  { id: 'minutes', fields: ['includedStandardSeconds'] },
  { id: 'trial', fields: ['trialDays', 'trialConcurrentCalls'] },
  {
    id: 'concurrency',
    fields: ['concurrentCallsPerWorkspace', 'concurrentCallsMaxPerWorkspace', 'extraCallCents', 'concurrentCallsBase'],
  },
  {
    id: 'limits',
    fields: [
      'balanceBufferMicros',
      'rechargeCapPerWorkspaceCents',
      'billedTransferCapSeconds',
      'callLimitGraceSeconds',
    ],
  },
] as const satisfies readonly { id: string; fields: readonly RuleField[] }[]
export type RuleGroupId = (typeof RULE_GROUPS)[number]['id']

/** A rule's unit, as the editor shows it inside the field: money is in dollars, time in the unit the field takes. */
export type FieldUnit =
  | 'usd'
  | 'usdPerMonth'
  | 'usdPerYear'
  | 'usdPerMinute'
  | 'minutes'
  | 'days'
  | 'seconds'
  | 'calls'
  | 'times'
const RULE_UNITS: Record<RuleField, FieldUnit> = {
  workspaceMonthlyCents: 'usdPerMonth',
  workspaceYearlyCents: 'usdPerYear',
  partnerMonthlyCents: 'usdPerMonth',
  partnerYearlyCents: 'usdPerYear',
  includedNumberMaxCents: 'usdPerMonth',
  extraCallCents: 'usdPerMonth',
  balanceBufferMicros: 'usd',
  rechargeCapPerWorkspaceCents: 'usd',
  includedStandardSeconds: 'minutes',
  billedTransferCapSeconds: 'minutes',
  callLimitGraceSeconds: 'seconds',
  trialDays: 'days',
  trialConcurrentCalls: 'calls',
  concurrentCallsPerWorkspace: 'calls',
  concurrentCallsMaxPerWorkspace: 'calls',
  concurrentCallsBase: 'calls',
}

/** The unit of a field of the rules form (a rule field, or a level's price or allowance factor). */
export function ruleUnit(key: string): FieldUnit {
  if (key.endsWith('.price')) return 'usdPerMinute'
  if (key.endsWith('.factor')) return 'times'
  return RULE_UNITS[key as RuleField]
}

/** The dollar sign in the page's language ("$", "US$"): money fields show it before the amount. */
export function usdSymbol(): string {
  return (
    new Intl.NumberFormat(intlLocale(), { style: 'currency', currency: 'USD' })
      .formatToParts(0)
      .find(part => part.type === 'currency')?.value ?? 'USD'
  )
}

/** A field's default as the page says it ("$11.00", "$0.05", "50"), from its text in the form of the defaults. */
export function defaultText(key: string, text: string): string {
  const unit = ruleUnit(key)
  if (!text.trim()) return text
  if (unit === 'usd' || unit === 'usdPerMonth' || unit === 'usdPerYear') return formatUsd(Number(text))
  if (unit === 'usdPerMinute') return rateOfMicros(Math.round(Number(text) * 1_000_000))
  return fmt().number(Number(text))
}

/**
 * Whether an empty field is a value of its own rather than the default: a level's included-minutes factor, where
 * empty means the level uses none of the included minutes.
 */
export const blankIsNone = (key: string) => key.endsWith('.factor')

/** Whether a field's text is the install's own value: it differs from the default, and an empty field is the default. */
export const isOwnValue = (key: string, text: string, fallback: string) =>
  (text.trim() !== '' || blankIsNone(key)) && !sameText(text, fallback)

/** The same value typed two ways ("0.1" and "0.10") is no change. */
export const sameText = (a: string, b: string) =>
  a.trim() === b.trim() || (/^\d+(\.\d+)?$/.test(a.trim()) && Number(a.trim()) === Number(b.trim()) && b.trim() !== '')

/** The fields whose text differs from the defaults: the install's own values. */
export const customFields = (form: RulesForm, defaults: RulesForm) =>
  Object.keys(defaults).filter(key => isOwnValue(key, form[key] ?? '', defaults[key] ?? ''))

/** The fields whose form text differs from `before`: what Save would change. */
export const changedFields = (form: RulesForm, before: RulesForm) =>
  Object.keys(form).filter(key => !sameText(form[key]!, before[key] ?? ''))

// ---- The bills list ----

/**
 * The bills list's filter: the current bills (every bill but the canceled ones, the default), every bill, the ones
 * held for review, or one status.
 */
export type BillFilter = 'current' | 'all' | 'held' | AdminBillStatus

/** The bills the filter keeps. */
export const filterBills = (bills: readonly AdminBillRow[], filter: BillFilter): AdminBillRow[] =>
  filter === 'all'
    ? [...bills]
    : filter === 'current'
      ? bills.filter(b => b.status !== 'canceled')
      : filter === 'held'
        ? bills.filter(b => b.heldForReviewAt)
        : bills.filter(b => b.status === filter)

export const BILL_FILTERS: readonly BillFilter[] = [
  'current',
  'held',
  'pending_payment',
  'trialing',
  'active',
  'past_due',
  'suspended',
  'comped',
  'canceled',
  'all',
]

/** The query of a Billing address (`#admin/billing/bills?status=past_due`): what a link from the overview asks for. */
const hashQuery = (hash: string) => new URLSearchParams(hash.split('?')[1] ?? '')

/** The bills filter a link asked for (`?status=`); the current bills (canceled ones hidden) otherwise. */
export function billFilterOfHash(hash: string): BillFilter {
  const status = hashQuery(hash).get('status')
  return BILL_FILTERS.includes(status as BillFilter) ? (status as BillFilter) : 'current'
}

/** The address of the bills, filtered. */
export const billsHref = (filter: BillFilter) =>
  `#admin/billing/bills${filter === 'current' ? '' : `?status=${filter}`}`

/** The Stripe events filter a link asked for (`?filter=`); every event otherwise. */
export function eventFilterOfHash(hash: string): BillingEventFilter {
  const filter = hashQuery(hash).get('filter')
  return (BILLING_EVENT_FILTERS as readonly string[]).includes(filter ?? '') ? (filter as BillingEventFilter) : 'all'
}

/** The address of the Stripe events, filtered: a part of Billing (`#admin/billing/events`, LIN-833). */
export const eventsHref = (filter: BillingEventFilter) => stripeEventsHref(filter)

// ---- Billing's own page: a line per part, under Operations and Setup ----

/** One part of Billing as a line: what it is, its state, and the page its button opens. */
export type HubLine = {
  id: 'bills' | 'review' | 'events' | 'rules'
  title: string
  summary: string
  /** `undefined`: a part with no state of its own (Prices and rules). */
  state: LineState | undefined
  href: string
  /** The button's word. */
  action: string
}
export type HubGroup = { id: 'operations' | 'setup'; label: string; lines: HubLine[] }

/** Bills that owe money (past due or stopped) need a look; the line then says how many of each. */
function billsLine(s: AdminBillingSummary): HubLine {
  const { t } = i18n()
  const owing = s.bills.past_due + s.bills.suspended
  const total = Object.values(s.bills).reduce((sum, n) => sum + n, 0)
  return {
    id: 'bills',
    title: t('admin.bills.tab.bills'),
    summary: owing
      ? t('admin.bills.summary.owingLine', { pastDue: s.bills.past_due, suspended: s.bills.suspended })
      : t('admin.bills.hub.bills'),
    state: owing
      ? { text: t('admin.bills.summary.owing', { count: owing }), on: false, warning: true }
      : { text: t('admin.bills.summary.billCount', { count: total }), on: total > 0, value: true },
    href: owing ? billsHref(s.bills.past_due ? 'past_due' : 'suspended') : billsHref('current'),
    action: t('admin.bills.hub.open'),
  }
}

/** Bills held for review need the admin's decision; new trials of the last 7 days are the list's second part. */
function reviewLine(s: AdminBillingSummary): HubLine {
  const { t } = i18n()
  return {
    id: 'review',
    title: t('admin.bills.tab.review'),
    summary: s.newTrials ? t('admin.bills.summary.newTrials', { count: s.newTrials }) : t('admin.bills.hub.review'),
    state: s.held
      ? { text: t('admin.bills.summary.held', { count: s.held }), on: false, warning: true }
      : { text: t('admin.bills.summary.nothingHeld'), on: true, value: true },
    href: '#admin/billing/review',
    action: t('admin.bills.hub.open'),
  }
}

/** Stripe events that failed need the admin; unhandled ones a look. */
function eventsLine(s: AdminBillingSummary): HubLine {
  const { t } = i18n()
  const stuck = s.events.failed + s.events.unhandled
  return {
    id: 'events',
    title: t('admin.bills.tab.events'),
    summary: s.events.waiting
      ? t('admin.bills.summary.eventsWaiting', { count: s.events.waiting })
      : t('admin.bills.hub.events'),
    state: stuck
      ? {
          text: t('admin.bills.summary.eventsStuck', { count: stuck }),
          on: false,
          danger: s.events.failed > 0,
          warning: true,
        }
      : { text: t('admin.bills.summary.eventsOk'), on: true, value: true },
    href: eventsHref(s.events.failed ? 'failed' : s.events.unhandled ? 'unhandled' : 'all'),
    action: t('admin.bills.hub.open'),
  }
}

/** Billing's own page: the day's work (Money), then how billing is set up (Setup). */
export function hubGroups(s: AdminBillingSummary): HubGroup[] {
  const { t } = i18n()
  return [
    { id: 'operations', label: t('admin.bills.hub.operations'), lines: [billsLine(s), reviewLine(s), eventsLine(s)] },
    // Setup's switches (billing through Stripe, Stripe Tax) are lines of their own on the page (Billing.tsx BillingHome);
    // Stripe's keys are under Providers › Billing, self-serve sign-up under Sign-up & access.
    {
      id: 'setup',
      label: t('admin.bills.hub.setup'),
      lines: [
        {
          id: 'rules',
          title: t('admin.bills.tab.rules'),
          summary: t('admin.bills.hub.rules'),
          state: undefined,
          href: '#admin/billing/rules',
          action: t('admin.features.change'),
        },
      ],
    },
  ]
}

/**
 * How long ago (or until) a moment, in the page's language: "now", "5 minutes ago", "yesterday", "3 days ago". The
 * unit is the largest that fits; the exact time goes in the tooltip.
 */
export function ago(iso: string, now = Date.now()): string {
  const seconds = (Date.parse(iso) - now) / 1000
  const size = Math.abs(seconds)
  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    size < 45
      ? [0, 'second']
      : size < 3600
        ? [seconds / 60, 'minute']
        : size < 86_400
          ? [seconds / 3600, 'hour']
          : size < 30 * 86_400
            ? [seconds / 86_400, 'day']
            : size < 365 * 86_400
              ? [seconds / (30 * 86_400), 'month']
              : [seconds / (365 * 86_400), 'year']
  return fmt().relative(Math.round(value), unit, { numeric: 'auto' })
}

/** The exact moment, for the tooltip of `ago` ("Nov 17, 2026, 8:12 AM"). */
export const exactTime = (iso: string) =>
  fmt().dateTime(new Date(iso), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// ---- The sign-up rules editor ----

/** The whole-number sign-up rules, in the order the editor shows them. */
export const SIGNUP_COUNT_FIELDS = Object.keys(SIGNUP_RULE_RANGES) as SignupCountRule[]

/** The sign-up editor's state: the numbers as typed, the bot check, blocked domains (one a line), the risk levels. */
export type SignupForm = {
  counts: Record<SignupCountRule, string>
  turnstile: boolean
  blockedDomains: string
  reviewRiskLevels: string[]
}

export function signupForm(rules: SignupRules): SignupForm {
  return {
    counts: Object.fromEntries(SIGNUP_COUNT_FIELDS.map(f => [f, String(rules[f])])) as Record<SignupCountRule, string>,
    turnstile: rules.turnstile,
    blockedDomains: rules.blockedDomains.join('\n'),
    reviewRiskLevels: [...rules.reviewRiskLevels],
  }
}

/** The blocked domains typed one a line (or separated by commas or spaces), trimmed, lower case, without repeats. */
export const domainList = (text: string) => [
  ...new Set(
    text
      .split(/[\s,]+/)
      .map(d => d.trim().toLowerCase())
      .filter(Boolean),
  ),
]

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i])

/**
 * The change to send (`signup.setRules`): every field, null for one at its default (so it follows a later change of
 * the default). `problems`: the number fields that are not a whole number in their range (the server checks again).
 */
export function signupFromForm(
  form: SignupForm,
  defaults: SignupRules,
): { rules: Record<string, unknown>; problems: [] } | { problems: string[] } {
  const rules: Record<string, unknown> = {}
  const problems: string[] = []
  for (const field of SIGNUP_COUNT_FIELDS) {
    const [min, max] = SIGNUP_RULE_RANGES[field]
    // An empty field takes the default (its placeholder).
    const text = form.counts[field].trim() || String(defaults[field])
    const value = Number(text)
    if (!/^\d+$/.test(text) || value < min || value > max) problems.push(field)
    else rules[field] = value === defaults[field] ? null : value
  }
  rules.turnstile = form.turnstile === defaults.turnstile ? null : form.turnstile
  const domains = domainList(form.blockedDomains)
  rules.blockedDomains = sameList(domains, defaults.blockedDomains) ? null : domains
  rules.reviewRiskLevels = sameList(form.reviewRiskLevels, defaults.reviewRiskLevels) ? null : form.reviewRiskLevels
  return problems.length ? { problems } : { rules, problems: [] }
}

/** The sign-up limits in the editor's groups, in its order: every count rule in exactly one (tested). */
export const SIGNUP_GROUPS = [
  {
    id: 'codes',
    fields: ['codesPerAddressHour', 'codesPerAddressDay', 'signupsPerIpHour', 'signupsPerIpDay', 'codesPerInstallHour'],
  },
  {
    id: 'trial',
    fields: ['pendingDays', 'trialWorkspacesCloud', 'trialWorkspacesPartner', 'trialNumbersPerWorkspace'],
  },
] as const satisfies readonly { id: string; fields: readonly SignupCountRule[] }[]

/** How many fields of the sign-up form differ from the limits in effect. */
export function signupChanges(form: SignupForm, saved: SignupForm): number {
  return (
    SIGNUP_COUNT_FIELDS.filter(f => form.counts[f].trim() !== saved.counts[f]).length +
    (form.turnstile !== saved.turnstile ? 1 : 0) +
    (sameList(domainList(form.blockedDomains), domainList(saved.blockedDomains)) ? 0 : 1) +
    (sameList(form.reviewRiskLevels, saved.reviewRiskLevels) ? 0 : 1)
  )
}

/** Whether the form differs from the rules in effect: what Save would change. */
export function signupDirty(form: SignupForm, saved: SignupForm): boolean {
  return (
    SIGNUP_COUNT_FIELDS.some(f => form.counts[f].trim() !== saved.counts[f]) ||
    form.turnstile !== saved.turnstile ||
    !sameList(domainList(form.blockedDomains), domainList(saved.blockedDomains)) ||
    !sameList(form.reviewRiskLevels, saved.reviewRiskLevels)
  )
}
