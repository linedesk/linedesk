// Settings › Billing: what the bill owner reads and changes about their bill in the app.
// Cancel, resume and "Buy minutes" are billing-checkout.ts; the status and its dates are `billing.state`. Only the owner
// of the bill (the handlers check it is the bill's owner, not only the workspace's), signed in to the app: never an API
// key, a personal key, a setup link or an impersonation, for the overview (its invoice links) as for the writes.
import {
  EXTRA_CALLS_STEP,
  type PlanPrices,
  RECHARGE_CAP_SELF_SERVE_MAX_CENTS,
  RECHARGE_LIMITS,
} from '@linedesk/db/types'
import { z } from 'zod'
import { billTarget } from './billing-checkout.ts'
import { defineAction } from './define.ts'

/** Recharge attempts a bill may have in 24 hours when the owner presses Retry. */
export const RECHARGE_RETRIES_PER_DAY = 3

export const billingOverview = defineAction({
  name: 'billing.overview',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "The workspace's bill as its owner sees it under Settings › Billing: the plan, the balance, auto-recharge and the monthly cap, this period's usage per workspace and level, a failed recharge, and the latest invoices. Only the bill owner, signed in to the app as themselves (never an impersonation, an API key, a personal key or a setup link); `bill` is null for anyone else and while billing is off.",
  input: z.object(billTarget),
  permission: 'billing:manage',
  readOnly: true,
})

/** One usage level's part of a workspace's period: billed seconds and what they cost (micro-dollars, positive). */
export type BillingUsageLevel = { seconds: number; micros: number }
/** A workspace on the bill and its usage in the current period. `name` null: the workspace was deleted. */
export type BillingUsageRow = {
  workspaceId: string
  name: string | null
  /** The included allowance used, in Standard seconds, and the allowance per workspace and period. */
  allowanceUsedSeconds: number
  allowanceSeconds: number
  levels: Partial<Record<'standard' | 'premium' | 'ultra' | 'own_keys', BillingUsageLevel>>
}
/**
 * An invoice of the bill (plan fees and recharges), with Stripe's own page for it (it has the PDF). The link is a
 * bearer link: never answered to an impersonation, an API key, a personal key or a setup link.
 */
export type BillingInvoiceRow = {
  id: string
  kind: 'subscription' | 'recharge' | 'topup'
  number: string | null
  status: 'draft' | 'open' | 'paid' | 'uncollectible' | 'void'
  /** What the invoice came to, tax included, and the tax in it (0 where none applied). */
  totalCents: number
  taxCents: number
  createdAt: string
  url: string | null
}
/** `data` of `billing.overview`. `billingOn`: billing through Stripe is in effect on this server. */
export type BillingOverviewData = { billingOn: boolean; bill: BillingOverviewBill | null }
export type BillingOverviewBill = {
  status: 'pending_payment' | 'trialing' | 'active' | 'past_due' | 'suspended' | 'canceled' | 'comped'
  interval: 'month' | 'year'
  /**
   * `cloud`, a business's bill of its workspaces; `partner`, a white-label partner's bill: the partner base fee plus
   * its client workspaces.
   */
  kind: 'cloud' | 'partner'
  /** The plan's price per interval, before tax: per workspace on a Cloud bill, the partner base fee on a partner bill. */
  seatCents: number
  /** A partner bill: the price of each client workspace per interval, before tax; null on a Cloud bill. */
  clientSeatCents: number | null
  workspaces: number
  /**
   * The zone the page shows every date of the bill in (LIN-785): its oldest workspace's, as its emails do. Absent from
   * an older server.
   */
  timeZone?: string
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  /**
   * "End trial now" (`billing.endTrial`): what the first period costs, charged at once when the bill's owner ends the
   * free trial (plus tax where it applies); null when this person cannot (not the owner, no trial, canceled for its end).
   */
  endTrialCents?: number | null
  /**
   * While a Linedesk Cloud bill is in its trial: the other interval the owner can switch to (`billing.setInterval`),
   * with its price per workspace per that interval before tax; null otherwise (a partner bill, a paid plan). Absent
   * from an older server.
   */
  intervalSwitch?: { interval: 'month' | 'year'; seatCents: number } | null
  /** The balance (it can be below zero) and what is free of running calls' reservations, in micro-dollars. */
  balanceMicros: number
  availableMicros: number
  /**
   * Where new calls stop: the available balance at which they are refused (−the trial grace in the trial, else
   * −the buffer; callGate), in micro-dollars, at most 0.
   */
  callsStopAtMicros: number
  autoRecharge: { on: boolean; thresholdCents: number; amountCents: number }
  /** The monthly recharge cap: its base, the cap in effect, what recharges used this month, the most the owner sets. */
  cap: { baseCents: number; effectiveCents: number; usedThisMonthCents: number; ownerMaxBaseCents: number }
  /**
   * The last automatic recharge failed: when, Stripe's code, and whether the owner has to confirm the payment on the
   * invoice's page (3D Secure) instead of trying the card again. `retriesLeft`: Retry presses left in 24 hours.
   */
  rechargeFailure: { at: string; code: string | null; needsAction: boolean; retriesLeft: number } | null
  /**
   * A recharge charged to the card and not paid yet (its amount, before tax): the balance goes up once it is paid.
   * Null when none is pending.
   */
  rechargePending: { amountCents: number } | null
  /**
   * The bill is held for review (Radar flagged the card): no number can be bought until an instance admin approves
   * it.
   */
  heldForReview: boolean
  /**
   * The first number of each workspace is included up to this carrier price a month, in cents (the install's rules);
   * every other number costs its carrier price, 1:1, from the balance. Null on a comped bill (numbers are free).
   */
  includedNumberMaxCents: number | null
  /** The install's prices for the plan card (ui/PlanCard.tsx); `includedNumberMaxCents` null on a comped bill. */
  prices: PlanPrices
  /** Buy minutes and the Stripe portal are open (a Stripe customer, in the trial or paid). */
  canBuyMinutes: boolean
  hasPortal: boolean
  /**
   * The install computes tax (Stripe Tax on, `BillingRules.automaticTax`): plan prices, recharges and minutes bought
   * are before tax, and tax is added where it applies. The balance always gets the amount before tax.
   */
  taxed: boolean
  /**
   * Tax is on, but the last recharge was charged without it: Stripe has no address for the customer (security review
   * of #1105, M-1). The page asks the owner to add one in the Stripe portal.
   */
  taxAddressMissing: boolean
  period: { startsAt: string; endsAt: string; kind: 'trial' | 'month' } | null
  /** The plan ended (`canceled`): when (`canceled_at`, the moment the numbers and data dates count from). */
  endedAt?: string | null
  /**
   * The plan ended and can start again here (`billing.startAgain`): the price per interval Checkout will charge for
   * each workspace, before tax (the install's price today). Null otherwise (a plan that runs, a partner bill, an open
   * dispute or an admin's pause).
   */
  startAgain?: { seatCents: number } | null
  /** Why a plan that ended cannot start again here: an open invoice of the old plan, or a hold only support lifts. */
  startAgainBlocked?: 'unpaid' | 'held' | null
  calls: BillingCalls
  usage: BillingUsageRow[]
  invoices: BillingInvoiceRow[]
}

export const billingWorkspaceUsage = defineAction({
  name: 'billing.workspaceUsage',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "This workspace's call usage in the bill's current period, read-only, for the workspace's owners and admins (workspace admins see usage only): the included minutes used and the paid minutes per level with their cost. Never other workspaces of the bill, the balance, the plan or invoices. `usage` is null while billing is off or the workspace is not on a bill.",
  input: z.object({}),
  permission: 'settings:write',
  readOnly: true,
})
/** `data` of `billing.workspaceUsage`. */
export type BillingWorkspaceUsageData = {
  usage: {
    period: { startsAt: string; endsAt: string; kind: 'trial' | 'month' } | null
    row: BillingUsageRow | null
    /**
     * Minutes only, no amounts (every `micros` is 0): the workspace is on a white-label partner's bill, and its partner
     * sets what it charges the client (docs/white-label.md).
     */
    minutesOnly: boolean
    /** The bill's zone, which the period's dates are shown in (LIN-785). Absent from an older server. */
    timeZone?: string
  } | null
}

/**
 * Calls at the same time (LIN-450): each workspace has `includedPerWorkspace` included, and its owner buys more in
 * steps of `step`, up to `maxExtra` extra per workspace, at `extraCallCents` a month per extra call (a yearly plan pays
 * 12 times it a year). `canAdd`: more can be bought now (a paid plan, not the trial or an unpaid one); fewer can be
 * set whenever the plan runs.
 */
/** The days `busyCallers` (Settings › Billing, Server admin › Billing) looks back on. */
export const BUSY_WINDOW_DAYS = 30

export type BillingCalls = {
  includedPerWorkspace: number
  extraCallCents: number
  step: number
  maxExtra: number
  canAdd: boolean
  /**
   * The extra calls over all the bill's workspaces already paid for this billing period: going back up to it is not
   * charged again (lowering is never refunded).
   */
  paidExtra: number
  /** `busyCallers`: the callers who heard a busy line in the last `BUSY_WINDOW_DAYS` days (all calls at once in use). */
  workspaces: { workspaceId: string; name: string; extraCalls: number; limit: number; busyCallers: number }[]
}

/** Auto-recharge as the owner sets it: the amount lifts the balance clear of the threshold. */
const autoRechargeInput = z
  .object({
    ...billTarget,
    on: z.boolean(),
    thresholdCents: z.number().int().min(RECHARGE_LIMITS.thresholdCents.min).max(RECHARGE_LIMITS.thresholdCents.max),
    amountCents: z.number().int().min(RECHARGE_LIMITS.amountCents.min).max(RECHARGE_LIMITS.amountCents.max),
  })
  .refine(v => v.amountCents >= v.thresholdCents + 500, {
    message: 'the amount must be at least $5 more than the threshold',
    path: ['amountCents'],
  })

export const billingSetAutoRecharge = defineAction({
  name: 'billing.setAutoRecharge',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Turn auto-recharge on or off and set when it charges the saved card (the balance falls below the threshold, $5 to $100) and how much ($20 to $500, at least $5 above the threshold). Only the bill owner.',
  input: autoRechargeInput,
  permission: 'billing:manage',
})
/** `data` of `billing.setAutoRecharge`: what is stored now, and whether a recharge was started by the change. */
export type AutoRechargeData = { on: boolean; thresholdCents: number; amountCents: number; recharging: boolean }

export const billingSetRechargeCap = defineAction({
  name: 'billing.setRechargeCap',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set the base of the bill's monthly recharge cap (each further workspace adds $25). Raising it needs the owner to confirm it is them (a recent sign-in, the passkey when they have one), and the cap in effect stays at most $1,000; above that an instance admin raises it. Only the bill owner.",
  input: z.object({
    baseCents: z.number().int().min(RECHARGE_LIMITS.amountCents.min).max(RECHARGE_CAP_SELF_SERVE_MAX_CENTS),
    ...billTarget,
  }),
  permission: 'billing:manage',
})
/** `data` of `billing.setRechargeCap`. */
export type RechargeCapData = { baseCents: number; effectiveCents: number; recharging: boolean }

export const billingSetExtraCalls = defineAction({
  name: 'billing.setExtraCalls',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set how many extra calls at the same time a workspace on the bill has, on top of the included ones: a multiple of 5, up to the install's most per workspace. Billed on the plan's subscription: more is charged at once (prorated), fewer takes effect at once with no refund. More needs a paid plan (not the trial); what the owner confirmed is recorded with the terms in effect. Only the bill owner.",
  input: z.object({
    workspaceId: z.string().min(1),
    extraCalls: z.number().int().min(0).max(1000).multipleOf(EXTRA_CALLS_STEP),
    /** Where the owner confirmed it, kept with the consent record: Settings › Billing (default) or the busy-line banner. */
    from: z.enum(['settings', 'busy_line']).optional(),
    ...billTarget,
  }),
  permission: 'billing:manage',
})
/** `data` of `billing.setExtraCalls`: what is stored now, and the workspace's calls at once with it. */
export type ExtraCallsData = { workspaceId: string; extraCalls: number; limit: number }

export const billingSetInterval = defineAction({
  name: 'billing.setInterval',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Switch the plan between monthly and yearly payment while the free trial runs: nothing is charged now, the trial keeps its end, and the first charge at the trial's end is at the new interval. A Linedesk Cloud bill only, in its trial only. For whoever manages the bill.",
  input: z.object({ interval: z.enum(['month', 'year']), ...billTarget }),
  permission: 'billing:manage',
})
/** `data` of `billing.setInterval`: the interval now, and the trial's end (the first charge, at that interval). */
export type IntervalData = { interval: 'month' | 'year'; trialEndsAt: string | null }

export const billingOpenPortal = defineAction({
  name: 'billing.openPortal',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Open the bill's Stripe customer portal: the card, the billing address and tax id, and every invoice and receipt. Answers the portal link, valid for a short time. Only the bill owner.",
  input: z.object(billTarget),
  permission: 'billing:manage',
  // The portal link signs the owner in to their Stripe customer: in the answer only, never in the command log.
  secretResult: ['url'],
})
/** `data` of `billing.openPortal`. */
export type PortalData = { url: string }

export const billingRetryRecharge = defineAction({
  name: 'billing.retryRecharge',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Try a failed automatic recharge again (at most 3 attempts in 24 hours). When the bank wants the payment confirmed, answers the invoice page to confirm it on instead. Only the bill owner.',
  input: z.object(billTarget),
  permission: 'billing:manage',
  secretResult: ['url'],
})
/**
 * `data` of `billing.retryRecharge`. `retrying`: a new attempt is being charged; `confirm`: open `url` to confirm the
 * payment there; `not_needed`: the balance is above the threshold, nothing to charge; `cap_reached`: the monthly cap
 * leaves less than $20.
 */
export type RetryRechargeData = { kind: 'retrying' | 'not_needed' | 'cap_reached' } | { kind: 'confirm'; url: string }
