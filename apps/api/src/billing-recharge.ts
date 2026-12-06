// Charging an auto-recharge and the bill owner's billing emails. The recharge
// decision (ledger.ts) only makes a pending `billing_recharges` row; this job, queued in the same transaction, makes
// the Stripe invoice through the billing provider and charges the saved card. It never credits the balance: that
// happens when `invoice.paid` arrives and the invoice is fetched again (the webhook, PR 5).
//
// No transaction stays open while Stripe is asked. The result is written under the bill's lock order (balance row,
// then the recharge row), and only onto an attempt that is still pending, so a webhook that settled it meanwhile wins.
import { BUSY_WINDOW_DAYS } from '@linedesk/actions'
import type { BillingProvider, BillingSetupError, RechargeCharge } from '@linedesk/billing'
import {
  assistants,
  billing_accounts,
  billing_alerts,
  billing_balances,
  billing_recharges,
  type Db,
  EXTRA_CALLS_STEP,
  instance_settings,
  organization,
  partners,
  planPrice,
  minutesPromptFor,
  RECHARGE_LIMITS,
  type RECHARGE_TAX,
  rechargeCapCents,
  rechargesIn,
  type Tx,
  user,
  workspaceCallLimit,
} from '@linedesk/db'
import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { alertInstanceAdmins, plainSnippet } from './admin-alerts.ts'
import { billingRules, invoiceTax, rechargeLine, reminderDaysFor, topUpLine } from './billing-rules.ts'
import { brandName } from './branding.ts'
import { billingProvider } from './billing-settings.ts'
import { DEFAULT_TIME_ZONE, timeZoneOf } from './bookings.ts'
import type { EmailSender } from './email.ts'
import { localeForEmail } from './email-locale.ts'
import {
  billingUnusableAlert,
  cappedCallAlert,
  partnerSignUpAlert,
  signupCapAlert,
  signupKeptAlert,
} from './emails/alerts.ts'
import { billingOwnerEmail } from './emails/billing.ts'
import { rechargeSetupAlert } from './emails/billing-alerts.ts'
import { queueBillingAlert } from './jobs.ts'
import { lockBalance, paidNumberCentsOnBill, trialSecondsUsed } from './ledger.ts'
import { requireLedgerGuards } from './ledger-guards.ts'
import { canAddCallsStep } from './extra-calls.ts'
import { signupRules } from './self-serve.ts'

type RechargeTax = (typeof RECHARGE_TAX)[number]

/** Stripe idempotency keys last 24 hours: an attempt older than this looks for its invoice before making one. */
const IDEMPOTENCY_KEY_MS = 23 * 60 * 60_000

/** Bill statuses in which the owner buys minutes (billing-checkout.ts `BUYS_MINUTES`; not imported: a handler module). */
const BUYS_MINUTES = ['trialing', 'active', 'past_due'] as const

/** What the recharge job did with one attempt. */
export type RechargeRun =
  | { outcome: 'not_pending' }
  | { outcome: 'canceled'; reason: 'billing_off' | 'no_customer' | 'bill_inactive' }
  | { outcome: RechargeCharge['status']; invoiceId: string | null }

/**
 * Charges one pending recharge attempt. `provider` replaces the provider in effect (tests). Billing off, no Stripe
 * customer, or a bill no longer charged automatically: the attempt is canceled (it then counts in no cap and a later
 * decision may try again). A network failure throws, so pg-boss tries again with the same idempotency keys.
 */
export async function chargeRecharge(
  db: Db,
  rechargeId: string,
  options: { provider?: BillingProvider; now?: () => string; description?: string } = {},
): Promise<RechargeRun> {
  const now = options.now ?? (() => new Date().toISOString())
  const found = await db.transaction(async tx => {
    await requireLedgerGuards(tx)
    const [attempt] = await tx.select().from(billing_recharges).where(eq(billing_recharges.id, rechargeId))
    if (attempt?.status !== 'pending') return null
    const [bill] = await tx.select().from(billing_accounts).where(eq(billing_accounts.id, attempt.billing_account_id))
    return { attempt, bill: bill!, provider: options.provider ?? (await billingProvider(tx)) }
  })
  if (!found) return { outcome: 'not_pending' }
  const { attempt, bill, provider } = found
  const reason =
    provider.name === 'none'
      ? 'billing_off'
      : !bill.stripe_customer_id
        ? 'no_customer'
        : // "Buy minutes" with the saved card (`manual`): the owner's purchase, also in the trial, whatever auto-recharge is.
          attempt.manual
          ? (BUYS_MINUTES as readonly string[]).includes(bill.status)
            ? null
            : 'bill_inactive'
          : !rechargesIn(bill.status, bill.trial_recharge_at !== null) || !bill.auto_recharge
            ? 'bill_inactive'
            : null
  if (reason) {
    await settle(db, rechargeId, { status: 'canceled', failure_code: reason }, now())
    console.error(`billing: recharge ${rechargeId} of bill ${bill.id} canceled before charging (${reason})`)
    return { outcome: 'canceled', reason }
  }
  const invoiceId =
    attempt.stripe_invoice_id ??
    (Date.parse(now()) - Date.parse(attempt.created_at) > IDEMPOTENCY_KEY_MS
      ? await provider.findRechargeInvoice(rechargeId)
      : null)
  const charge = await provider.chargeRecharge({
    customerId: bill.stripe_customer_id!,
    amountCents: attempt.amount_cents,
    rechargeId,
    description: attempt.manual ? topUpLine(brandName()) : rechargeLine(brandName()),
    invoiceId,
    // Bought in the app just now: charged on-session, so 3D Secure fails at once and the app offers Checkout.
    ...(attempt.manual ? { onSession: true } : {}),
    // Checkout saved the card on the subscription: the adapter makes it the customer's default when there is none (B1).
    subscriptionId: bill.stripe_subscription_id,
    // Stripe Tax as decided for this attempt: tax is added on top; the balance gets the pre-tax amount only.
    tax: { ...invoiceTax(await billingRules(db)), automatic: (await attemptTax(db, provider, attempt, bill)) === 'on' },
    // The invoice's id is kept on the attempt as soon as it exists, before its item, finalize or pay can be refused:
    // a give-up after a refusal then stops that invoice instead of leaving it for Stripe to charge (review #1110, R-1).
    onInvoice: id => settle(db, rechargeId, { stripe_invoice_id: id }, now()),
  })
  if (charge.status !== 'failed') {
    await settle(db, rechargeId, { stripe_invoice_id: charge.invoiceId }, now())
    return { outcome: charge.status, invoiceId: charge.invoiceId }
  }
  if (!charge.invoiceId)
    console.error(`billing: recharge ${rechargeId}: Stripe refused its invoice (${charge.failureCode})`)
  await rechargeFailed(db, provider, rechargeId, charge.invoiceId, charge.failureCode, now())
  return { outcome: 'failed', invoiceId: charge.invoiceId }
}

/**
 * How this attempt is taxed (`billing_recharges.tax`), decided at its first try and kept for every retry (security
 * review of #1105, L-1): the same invoice request each time, whatever the switch says by then. With the switch on, a
 * customer Stripe cannot tax (no billing address) is charged without tax (`no_address`) rather than refused: turning tax
 * on never stops a bill's calls (M-1). The billing page asks the owner for the address.
 */
async function attemptTax(
  db: Db,
  provider: BillingProvider,
  attempt: typeof billing_recharges.$inferSelect,
  bill: typeof billing_accounts.$inferSelect,
): Promise<RechargeTax> {
  if (attempt.tax) return attempt.tax
  const decided: RechargeTax = !(await billingRules(db)).automaticTax
    ? 'off'
    : (await provider.customerTaxReady(bill.stripe_customer_id!))
      ? 'on'
      : 'no_address'
  // Only while still undecided: a concurrent run of the same attempt (pg-boss retries one job at a time) keeps its own.
  const [row] = await db
    .update(billing_recharges)
    .set({ tax: sql`coalesce(${billing_recharges.tax}, ${decided})` })
    .where(eq(billing_recharges.id, attempt.id))
    .returning({ tax: billing_recharges.tax })
  if (row?.tax === 'no_address')
    console.warn(`billing: recharge ${attempt.id} of bill ${bill.id} charged without tax: the customer has no address`)
  return row?.tax ?? decided
}

/**
 * A recharge attempt whose charge was refused (also for the `invoice.payment_failed` webhook):
 * first its invoice's automatic collection is turned off, so it is never charged later behind the owner's back; a
 * decline also voids it (the attempt is `canceled`); `authentication_required` keeps it open for the owner to confirm
 * on the invoice's page (`failed`, still counted in the cap). Then, once: the bill waits for a new card or the owner's
 * Retry (`recharge_failed_at`), and the owner is emailed (a `billing_alerts` row per invoice).
 */
export async function rechargeFailed(
  db: Db,
  provider: BillingProvider,
  rechargeId: string,
  invoiceId: string | null,
  failureCode: string,
  now: string,
) {
  const invoiceSet = invoiceId ? { stripe_invoice_id: invoiceId } : {}
  const [attempt] = await db.select().from(billing_recharges).where(eq(billing_recharges.id, rechargeId))
  // "Buy minutes" with the saved card: the owner is in the app and goes on to Checkout. The invoice is voided, the
  // attempt canceled; no waiting for a new card, no email, nothing that would stop auto-recharge.
  if (attempt?.manual) {
    if (invoiceId && (await provider.stopRechargeInvoice(invoiceId, { void: true })) === 'paid')
      return creditPaidInvoice(db, rechargeId, invoiceId)
    await settle(db, rechargeId, { status: 'canceled', failure_code: failureCode, ...invoiceSet }, now)
    return
  }
  const needsOwner = failureCode === 'authentication_required' && !!invoiceId
  // Paid meanwhile (Stripe's own collection got there before the give-up, its invoice.paid not processed yet):
  // credited now, never canceled, and no failed-recharge email (security review of #1110, V-1).
  if (invoiceId && (await provider.stopRechargeInvoice(invoiceId, { void: !needsOwner })) === 'paid')
    return creditPaidInvoice(db, rechargeId, invoiceId)
  // Without an invoice (Stripe refused it at create, L-3) the alert is keyed by the attempt: one email per attempt.
  const ref = invoiceId ?? rechargeId
  await settle(
    db,
    rechargeId,
    { status: needsOwner ? 'failed' : 'canceled', failure_code: failureCode, ...invoiceSet },
    now,
    async (tx, billId) => {
      await tx
        .update(billing_accounts)
        .set({ recharge_failed_at: now, updated_at: now })
        .where(eq(billing_accounts.id, billId))
      const added = await tx
        .insert(billing_alerts)
        .values({ billing_account_id: billId, kind: 'recharge_failed', ref })
        .onConflictDoNothing()
        .returning()
      if (added.length)
        await queueBillingAlert(tx, { kind: 'recharge_failed', bill: billId, ref, rechargeId, needsOwner })
    },
  )
}

/**
 * The recharge job's last retry failed too (jobs.ts): the attempt is not left pending for good. Its invoice, if one was
 * made, gets the failed-recharge rules (collection off, voided, the owner emailed); without one the attempt is
 * canceled, so a later decision may try again (security review of #864, L3). A failure here leaves it pending, and the
 * stuck-recharge alert (stuckRecharges) names it to the instance admins.
 */
export async function rechargeGaveUp(
  db: Db,
  rechargeId: string,
  options: { provider?: BillingProvider; now?: () => string; setupError?: BillingSetupError } = {},
) {
  const now = options.now ?? (() => new Date().toISOString())
  const [attempt] = await db.select().from(billing_recharges).where(eq(billing_recharges.id, rechargeId))
  if (attempt?.status !== 'pending') return
  const provider = options.provider ?? (await db.transaction(tx => billingProvider(tx)))
  if (options.setupError) return setupGaveUp(db, provider, attempt, options.setupError.code, now())
  const invoiceId =
    attempt.stripe_invoice_id ?? (provider.name === 'none' ? null : await provider.findRechargeInvoice(rechargeId))
  if (invoiceId) await rechargeFailed(db, provider, rechargeId, invoiceId, 'stripe_error', now())
  else await settle(db, rechargeId, { status: 'canceled', failure_code: 'stripe_error' }, now())
  console.error(`billing: recharge ${rechargeId} gave up after the job's last retry`)
}

/**
 * A give-up found the attempt's invoice already paid in Stripe (its automatic collection paid it, the `invoice.paid`
 * webhook not processed yet): it is settled like that webhook (`billing.settleInvoice`, the same checks and the same
 * ledger source key), so the attempt is credited exactly once whichever comes first, and nothing is canceled or
 * emailed as failed (security review of #1110, V-1). Not credited (a check failed): the attempt stays as the settle
 * left it and the admins get its not-credited alert. A refusal to run is thrown: the attempt stays pending and the
 * stuck-recharge alert names it.
 */
async function creditPaidInvoice(db: Db, rechargeId: string, invoiceId: string) {
  const [row] = await db
    .select({ customer: billing_accounts.stripe_customer_id })
    .from(billing_recharges)
    .innerJoin(billing_accounts, eq(billing_accounts.id, billing_recharges.billing_account_id))
    .where(eq(billing_recharges.id, rechargeId))
  // Loaded when it runs: stripe-events.ts imports this file.
  const { runAsBillingSystem } = await import('./stripe-events.ts')
  const settled = await runAsBillingSystem('billing.settleInvoice', { invoiceId, customerId: row?.customer ?? null })
  if (!settled.body.ok) throw new Error(`billing: paid invoice ${invoiceId} of recharge ${rechargeId} not settled`)
  console.warn(`billing: recharge ${rechargeId}: invoice ${invoiceId} was paid before the give-up; settled as paid`)
}

/** How often the setup alert goes out per install and error code (recheck of #865, L-B). */
export const RECHARGE_SETUP_ALERT_MS = 24 * 60 * 60_000
/** The instance setting that remembers when the setup alert for a code last went out. */
export const rechargeSetupAlertKey = (code: string) => `billing.rechargeSetupAlerted:${code}`

/**
 * The last try failed on our own setup (recheck of #864, L2: a 401, 403 or 404 from Stripe, or an account-side 400):
 * not the owner's card, so no `recharge_failed_at` and no owner email. The attempt is canceled (a later decision may try
 * again once the setup is fixed), its invoice (stored, else looked up) is voided or deleted when that still works, and
 * the instance admins are emailed: once per install and error code in 24 hours, not once per bill (a broken key fails
 * every bill's recharge the same way). An invoice found paid is credited instead (V-1).
 */
async function setupGaveUp(
  db: Db,
  provider: BillingProvider,
  attempt: typeof billing_recharges.$inferSelect,
  code: string,
  now: string,
) {
  // The attempt's invoice, also one Stripe has but the attempt does not name yet (refused before its id was stored):
  // voided, or deleted as a draft, so Stripe never charges it later behind a canceled attempt while a new attempt
  // charges again (security review of #1110, R-1). Not found or not stoppable: logged; the stuck and not-credited
  // alerts still name it.
  let invoiceId = attempt.stripe_invoice_id
  if (provider.name !== 'none') {
    if (!invoiceId)
      invoiceId = await provider.findRechargeInvoice(attempt.id).catch(e => {
        console.error(`billing: the invoice of recharge ${attempt.id} could not be looked up:`, e)
        return null
      })
    if (invoiceId) {
      const stopped = await provider.stopRechargeInvoice(invoiceId, { void: true }).catch(e => {
        console.error(`billing: invoice ${invoiceId} could not be stopped:`, e)
        return null
      })
      // Paid meanwhile: credited, not canceled, and nothing failed for the admins to hear of (V-1).
      if (stopped === 'paid') return creditPaidInvoice(db, attempt.id, invoiceId)
    }
  }
  await settle(db, attempt.id, { status: 'canceled', failure_code: code }, now, async (tx, billId) => {
    const before = new Date(Date.parse(now) - RECHARGE_SETUP_ALERT_MS).toISOString()
    const due = await tx
      .insert(instance_settings)
      .values({ key: rechargeSetupAlertKey(code), value: now, updated_at: now })
      .onConflictDoUpdate({
        target: instance_settings.key,
        set: { value: now, updated_at: now },
        setWhere: lt(instance_settings.updated_at, before),
      })
      .returning({ key: instance_settings.key })
    if (due.length) await queueBillingAlert(tx, { kind: 'recharge_setup', bill: billId, rechargeId: attempt.id, code })
  })
  console.error(`billing: recharge ${attempt.id} gave up on a Stripe setup error (${code})`)
}

/** How long a recharge attempt may stay pending before the instance admins hear of it (review of #864, M1). */
export const STUCK_RECHARGE_MS = 2 * 60 * 60_000

/**
 * Recharge attempts pending for longer than STUCK_RECHARGE_MS (`since`: only those that crossed it after then, so the
 * hourly check names each once; the nightly one names all of them again).
 */
export async function stuckRecharges(db: Db | Tx, now: string, since?: string) {
  const before = new Date(Date.parse(now) - STUCK_RECHARGE_MS).toISOString()
  const rows = await db
    .select({
      recharge: billing_recharges.id,
      bill: billing_recharges.billing_account_id,
      since: billing_recharges.created_at,
    })
    .from(billing_recharges)
    .where(
      and(
        eq(billing_recharges.status, 'pending'),
        lt(billing_recharges.created_at, before),
        ...(since
          ? [gte(billing_recharges.created_at, new Date(Date.parse(since) - STUCK_RECHARGE_MS).toISOString())]
          : []),
      ),
    )
    .orderBy(billing_recharges.created_at)
  return rows
}

type Settlement = Partial<Pick<typeof billing_recharges.$inferInsert, 'status' | 'failure_code' | 'stripe_invoice_id'>>

/** Writes onto the attempt while it is still pending, under the bill's lock order; then `also` in the same transaction. */
async function settle(
  db: Db,
  rechargeId: string,
  values: Settlement,
  now: string,
  also?: (tx: Tx, billId: string) => Promise<void>,
) {
  await db.transaction(async tx => {
    const [row] = await tx.select().from(billing_recharges).where(eq(billing_recharges.id, rechargeId))
    if (!row) return
    await lockBalance(tx, row.billing_account_id)
    const resolved = values.status && values.status !== 'pending' ? { resolved_at: now } : {}
    const [updated] = await tx
      .update(billing_recharges)
      .set({ ...values, ...resolved })
      .where(and(eq(billing_recharges.id, rechargeId), eq(billing_recharges.status, 'pending')))
      .returning()
    if (updated && also) await also(tx, row.billing_account_id)
  })
}

/** One billing email (jobs.ts BILLING_ALERT): to the bill owner, or the capped-call alert to the instance admins. */
export type BillingAlertJob =
  | { kind: 'capped_call'; bill: string; call: string; reported: number; billed: number }
  | { kind: 'billing_unusable'; reason: 'guards' | 'keys' }
  | { kind: 'recharge_cap_reached' | 'low_balance'; bill: string; ref: string }
  | { kind: 'recharge_failed'; bill: string; ref: string; rechargeId: string; needsOwner: boolean }
  | { kind: 'recharge_setup'; bill: string; rechargeId: string; code: string }
  | { kind: 'signup_cap'; hour: string; cap: number }
  /** A partner signed up on its own (signup-handlers.ts partnerSignUp) and waits for a server admin's approval. */
  | { kind: 'partner_signup'; partner: string }
  /**
   * The sign-up sweep kept a bill that waits for Checkout (signup-handlers.ts). Without `reason`: a subscription is
   * linked or the Checkout confirmed in our database (N2); `in_stripe`: Stripe has a running subscription or a
   * completed Checkout for its customer that our database does not show yet (V-1); `stripe_error`: Stripe could not be
   * asked, so the bill waits for the next run.
   */
  | {
      kind: 'signup_kept'
      bill: string
      subscription: string | null
      reason?: 'in_stripe' | 'stripe_error'
      customer?: string
      session?: string | null
    }
  /**
   * A trial reminder (`ref`: the trial's end; `daysBefore`: how many days before it), and
   * the trial's confirmation when it starts (`ref`: the trial's end).
   */
  | { kind: 'trial_will_end'; bill: string; ref: string; daysBefore: number }
  | { kind: 'trial_started'; bill: string; ref: string }
  /** "One step left" to a sign-up that has not started its trial (billing-checkout.ts sendActivationNudges). */
  | { kind: 'activation_nudge'; bill: string; ref: string }
  /**
   * The trial prompt (call-billing.ts trialMinutesAlert): most of the trial's minutes
   * used, or used up with calls on the trial grace. `ref`: the trial's period.
   */
  | { kind: 'trial_minutes_low' | 'trial_minutes_used'; bill: string; ref: string }
  /** A caller heard a busy line (call-billing.ts busyLineAlert). `ref`: the workspace and its day. */
  | { kind: 'busy_line'; bill: string; ref: string }

/**
 * A new partner from self-serve sign-up, to every instance admin: the facts as they are when it is sent. A partner
 * that is gone (the sign-up sweep) or no longer waits for approval (approved meanwhile) gets no email.
 */
async function sendPartnerSignUpAlert(db: Db, sender: EmailSender, partnerId: string) {
  const [row] = await db
    .select({
      name: partners.name,
      status: partners.status,
      ownerEmail: user.email,
      interval: billing_accounts.interval,
    })
    .from(partners)
    .leftJoin(user, eq(user.id, partners.created_by))
    .leftJoin(billing_accounts, eq(billing_accounts.id, partners.billing_account_id))
    .where(eq(partners.id, partnerId))
  if (row?.status !== 'pending') return { sent: 'nobody' as const }
  const alert = partnerSignUpAlert({
    partner: plainSnippet(row.name, 80),
    ownerEmail: row.ownerEmail,
    interval: row.interval,
  })
  await alertInstanceAdmins(alert, sender, { wait: true })
  return { sent: 'admins' as const }
}

/**
 * Sends one billing email. The facts are read when it is sent (the cap, the balance, the amount); an owner without an
 * address, or a bill that is gone, gets nothing. Throws when the email could not go out, so the job tries again.
 */
export async function sendBillingAlert(
  db: Db,
  sender: EmailSender,
  job: BillingAlertJob,
  options: { provider?: BillingProvider } = {},
) {
  if (job.kind === 'partner_signup') return sendPartnerSignUpAlert(db, sender, job.partner)
  // Awaited, so the job's retries help when an email does not go out (review of #864, N2).
  if (
    job.kind === 'capped_call' ||
    job.kind === 'billing_unusable' ||
    job.kind === 'recharge_setup' ||
    job.kind === 'signup_cap' ||
    job.kind === 'signup_kept'
  ) {
    const alert =
      job.kind === 'capped_call'
        ? cappedCallAlert(job)
        : job.kind === 'recharge_setup'
          ? rechargeSetupAlert({ bill: job.bill, recharge: job.rechargeId, code: job.code })
          : job.kind === 'signup_cap'
            ? signupCapAlert(job.cap)
            : job.kind === 'signup_kept'
              ? signupKeptAlert(job)
              : billingUnusableAlert(job.reason)
    await alertInstanceAdmins(alert, sender, { wait: true })
    return { sent: 'admins' as const }
  }
  const [bill] = await db
    .select({
      bill: billing_accounts,
      balance: billing_balances.balance_micros,
      reserved: billing_balances.reserved_micros,
      email: user.email,
    })
    .from(billing_accounts)
    .leftJoin(billing_balances, eq(billing_balances.billing_account_id, billing_accounts.id))
    .leftJoin(user, eq(user.id, billing_accounts.owner_user_id))
    .where(eq(billing_accounts.id, job.bill))
  if (!bill?.email) return { sent: 'nobody' as const }
  if (job.kind === 'activation_nudge') return sendActivationNudge(db, sender, bill.bill, bill.email)
  if (job.kind === 'trial_minutes_low' || job.kind === 'trial_minutes_used')
    return sendTrialMinutes(db, sender, job, bill.bill, bill.email, options.provider)
  if (job.kind === 'busy_line') return sendBusyLine(db, sender, job.ref, bill.bill, bill.email)
  const rules = await billingRules(db)
  const base = { bufferMicros: rules.balanceBufferMicros }
  let content: Parameters<typeof billingOwnerEmail>[0]
  if (job.kind === 'recharge_failed') {
    const [attempt] = await db.select().from(billing_recharges).where(eq(billing_recharges.id, job.rechargeId))
    const invoiceUrl = job.needsOwner ? await invoicePage(db, job.ref, options.provider) : null
    content = { ...base, kind: 'recharge_failed', amountCents: attempt?.amount_cents ?? 0, invoiceUrl }
  } else if (job.kind === 'recharge_cap_reached') {
    // The cap as the decision computed it (with the paid numbers), and what this month's recharges came to: the cap
    // is "reached" when what is left under it is below the minimum recharge, not only when it is used up (billing
    // review of 16.11., B7: "recharged up to its cap of $50" after $40).
    const workspaces = await workspacesOf(db, job.bill)
    const numberCents = await db.transaction(tx => paidNumberCentsOnBill(tx, job.bill))
    content = {
      ...base,
      kind: 'recharge_cap_reached',
      capCents:
        rechargeCapCents(bill.bill.recharge_cap_base_cents, workspaces, rules) + numberCents,
      rechargedCents: await rechargedInMonth(db, job.bill, job.ref),
      minimumCents: RECHARGE_LIMITS.amountCents.min,
    }
  } else if (job.kind === 'trial_will_end' || job.kind === 'trial_started') {
    // The plan's charge at the end of the trial: what the subscription charges, else a seat per workspace at the
    // bill's interval (before tax).
    const workspaces = await workspacesOf(db, job.bill)
    const price = planPrice(bill.bill.interval === 'year' ? 'ws_yearly' : 'ws_monthly', rules)!
    const charged = await subscriptionCents(db, bill.bill.stripe_subscription_id, options.provider)
    const workspaceId = await oldestWorkspace(db, job.bill)
    const trial = {
      ...base,
      planCents: charged ?? price.cents * Math.max(1, workspaces),
      interval: bill.bill.interval,
      trialEnd: job.ref,
      workspaceId,
      timeZone: await emailZone(db, workspaceId),
    }
    content =
      job.kind === 'trial_will_end'
        ? { ...trial, kind: 'trial_will_end', daysBefore: job.daysBefore }
        : { ...trial, kind: 'trial_started', reminderDays: reminderDaysFor(rules) }
  } else {
    // What calls can still use (the balance less what running calls hold): the figure the alert fired on (N3).
    content = { ...base, kind: 'low_balance', balanceMicros: (bill.balance ?? 0) - (bill.reserved ?? 0) }
  }
  const locale = await localeForEmail(db, bill.email)
  await sender.send({ to: bill.email, ...billingOwnerEmail(content, undefined, locale) })
  return { sent: 'owner' as const }
}

/** The zone an owner email writes its dates in: its workspace's, else the install's default (no workspace left). */
const emailZone = (db: Db, workspaceId: string | null) =>
  workspaceId ? timeZoneOf(db, workspaceId) : Promise.resolve(DEFAULT_TIME_ZONE)

/**
 * The "one step left" email, read when it is sent: nothing for a sign-up that started its trial meanwhile (or was
 * swept), whose owner is disabled, or whose workspace is gone or disabled.
 */
async function sendActivationNudge(
  db: Db,
  sender: EmailSender,
  bill: typeof billing_accounts.$inferSelect,
  email: string,
) {
  if (bill.status !== 'pending_payment' || bill.kind !== 'cloud') return { sent: 'nobody' as const }
  const [owner] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, bill.owner_user_id), isNull(user.disabledAt)))
  const [workspace] = await db
    .select({ id: organization.id, name: organization.name, createdAt: organization.createdAt })
    .from(organization)
    .where(and(eq(organization.billingAccountId, bill.id), isNull(organization.disabledAt)))
    .orderBy(asc(organization.createdAt))
    .limit(1)
  if (!owner || !workspace) return { sent: 'nobody' as const }
  // A workspace older than its bill (it left its partner, or an instance admin required Checkout for it) is never swept
  // (sweepBill): the email would name a delete date that never comes.
  if (workspace.createdAt.getTime() < Date.parse(bill.created_at)) return { sent: 'nobody' as const }
  const [assistant] = await db
    .select({ name: assistants.name })
    .from(assistants)
    .where(eq(assistants.workspace_id, workspace.id))
    .orderBy(asc(assistants.created_at))
    .limit(1)
  const rules = await billingRules(db)
  const { pendingDays } = await signupRules(db)
  const locale = await localeForEmail(db, email)
  const content = billingOwnerEmail(
    {
      kind: 'activation_nudge',
      bufferMicros: rules.balanceBufferMicros,
      workspaceId: workspace.id,
      workspace: workspace.name,
      assistant: assistant?.name ?? null,
      trialDays: bill.trial_refused ? null : rules.trialDays,
      deleteOn: new Date(Date.parse(bill.created_at) + pendingDays * 86_400_000).toISOString(),
      timeZone: await timeZoneOf(db, workspace.id),
    },
    undefined,
    locale,
  )
  await sender.send({ to: email, ...content })
  return { sent: 'owner' as const }
}

/**
 * The minutes prompt's email, read when it is sent: nothing once the owner pressed "Keep calls answered" or turned
 * auto-recharge on, or the bill is neither in its trial nor on a paid plan (`minutesPromptFor`). Names the minutes
 * used, the purchase and the saved card it would charge (brand and last four, read from the billing provider; "your
 * saved card" when it cannot be read), the automatic top-up below the threshold, and in the trial until when the plan
 * stays free.
 */
async function sendTrialMinutes(
  db: Db,
  sender: EmailSender,
  job: { kind: 'trial_minutes_low' | 'trial_minutes_used'; ref: string },
  bill: typeof billing_accounts.$inferSelect,
  email: string,
  override?: BillingProvider,
) {
  const prompt = minutesPromptFor(bill)
  if (!prompt) return { sent: 'nobody' as const }
  const rules = await billingRules(db)
  const used = await trialSecondsUsed(db, bill.id, job.ref)
  const locale = await localeForEmail(db, email)
  const workspaceId = await oldestWorkspace(db, bill.id)
  const content = billingOwnerEmail(
    {
      kind: job.kind,
      bufferMicros: rules.balanceBufferMicros,
      usedMinutes: Math.min(Math.floor(used / 60), Math.floor(rules.includedStandardSeconds / 60)),
      includedMinutes: Math.floor(rules.includedStandardSeconds / 60),
      amountCents: bill.recharge_amount_cents,
      thresholdCents: bill.recharge_threshold_cents,
      card: await savedCard(db, bill, override),
      paid: prompt === 'plan',
      freeUntil: prompt === 'trial' ? bill.trial_ends_at : null,
      standardMicrosPerMinute: rules.levels.standard.microsPerMinute,
      workspaceId,
      timeZone: await emailZone(db, workspaceId),
    },
    undefined,
    locale,
  )
  await sender.send({ to: email, ...content })
  return { sent: 'owner' as const }
}

/**
 * The busy-line notice (LIN-450), read when it is sent: the workspace's name and how many calls it answers at the same
 * time, and what the owner can do about it: add more in Settings › Billing (a paid plan below the most a workspace may
 * have), once the plan is paid (the trial), or nothing (an instance admin set the bill's cap, the most is reached, the
 * plan ends). Nothing for a workspace that left the bill or is gone or disabled, nor a bill that is canceled.
 */
async function sendBusyLine(
  db: Db,
  sender: EmailSender,
  ref: string,
  bill: typeof billing_accounts.$inferSelect,
  email: string,
) {
  const at = parseBusyLineRef(ref)
  if (!at || bill.status === 'canceled') return { sent: 'nobody' as const }
  const [workspace] = await db
    .select({ name: organization.name, extraCalls: organization.extraCalls })
    .from(organization)
    .where(
      and(
        eq(organization.id, at.workspaceId),
        eq(organization.billingAccountId, bill.id),
        isNull(organization.disabledAt),
      ),
    )
  if (!workspace) return { sent: 'nobody' as const }
  const [alert] = await db
    .select({ count: billing_alerts.count })
    .from(billing_alerts)
    .where(
      and(
        eq(billing_alerts.billing_account_id, bill.id),
        eq(billing_alerts.kind, 'busy_line'),
        eq(billing_alerts.ref, ref),
      ),
    )
  const rules = await billingRules(db)
  const own = workspaceCallLimit(workspace.extraCalls, rules)
  const trial = bill.status === 'trialing'
  const limit = bill.concurrent_calls_cap ?? (trial ? Math.min(own, rules.trialConcurrentCalls) : own)
  const canAdd = canAddCallsStep(bill, workspace.extraCalls, rules)
  const locale = await localeForEmail(db, email)
  const content = billingOwnerEmail(
    {
      kind: 'busy_line',
      bufferMicros: rules.balanceBufferMicros,
      workspaceId: at.workspaceId,
      workspace: workspace.name,
      day: at.day,
      callers: alert?.count ?? 1,
      limit,
      next: canAdd ? 'add' : trial && bill.concurrent_calls_cap == null ? 'after_trial' : 'none',
      stepCents: EXTRA_CALLS_STEP * rules.extraCallCents,
      step: EXTRA_CALLS_STEP,
      partnerBill: bill.kind === 'partner',
    },
    undefined,
    locale,
  )
  await sender.send({ to: email, ...content })
  return { sent: 'owner' as const }
}

/** The card a recharge of the bill charges (brand and last four), or null when it cannot be read. */
export async function savedCard(
  db: Db | Tx,
  bill: Pick<typeof billing_accounts.$inferSelect, 'id' | 'stripe_customer_id' | 'stripe_subscription_id'>,
  override?: BillingProvider,
) {
  if (!bill.stripe_customer_id) return null
  try {
    const provider = override ?? (await billingProvider(db as Tx))
    const card = await provider.rechargeCard(bill.stripe_customer_id, bill.stripe_subscription_id)
    return card ? { id: card.id, brand: card.brand ?? null, last4: card.last4 ?? null } : null
  } catch (error) {
    console.error(`billing: the saved card of bill ${bill.id} could not be read:`, error)
    return null
  }
}

/**
 * What the subscription charges next, before tax: its items' own prices, which may be older than the install's
 * prices now (a changed price applies to new Checkouts only). Null when it cannot be read.
 */
export async function subscriptionCents(db: Db, subscriptionId: string | null, override?: BillingProvider) {
  if (!subscriptionId) return null
  try {
    const provider = override ?? (await db.transaction(tx => billingProvider(tx)))
    const sub = await provider.subscription(subscriptionId)
    if (!sub?.items.length || sub.items.some(i => i.unitAmountCents == null)) return null
    return sub.items.reduce((sum, i) => sum + (i.unitAmountCents ?? 0) * i.quantity, 0)
  } catch (error) {
    console.error(`billing: subscription ${subscriptionId} could not be read for the trial's end:`, error)
    return null
  }
}

/**
 * The page where the owner confirms a payment that needs them: fetched from the billing provider when the email goes
 * out (a bearer link, never stored); null when it cannot be read, and the email then points to Settings › Billing.
 */
async function invoicePage(db: Db, invoiceId: string, override?: BillingProvider) {
  try {
    const provider = override ?? (await db.transaction(tx => billingProvider(tx)))
    return await provider.rechargeInvoicePage(invoiceId)
  } catch (error) {
    console.error(`billing: the page of invoice ${invoiceId} could not be read:`, error)
    return null
  }
}

/**
 * What the recharge cap counts for a UTC month (`YYYY-MM`, the alert's ref): pending, failed-but-payable and paid
 * attempts made in it.
 */
async function rechargedInMonth(db: Db, billId: string, month: string) {
  const start = new Date(`${month}-01T00:00:00.000Z`)
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  const rows = await db
    .select({ amount: billing_recharges.amount_cents })
    .from(billing_recharges)
    .where(
      and(
        eq(billing_recharges.billing_account_id, billId),
        inArray(billing_recharges.status, ['pending', 'failed', 'paid']),
        eq(billing_recharges.manual, false),
        gte(billing_recharges.created_at, start.toISOString()),
        lt(billing_recharges.created_at, end.toISOString()),
      ),
    )
  return rows.reduce((sum, r) => sum + r.amount, 0)
}

/** The bill's oldest workspace (the button of the trial email opens its Settings › Billing), or null. */
async function oldestWorkspace(db: Db, billId: string) {
  const [row] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.billingAccountId, billId))
    .orderBy(asc(organization.createdAt))
    .limit(1)
  return row?.id ?? null
}

async function workspacesOf(db: Db, billId: string) {
  const rows = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.billingAccountId, billId))
  return rows.length
}

/** A busy-line notice's `ref`: the workspace and its day (YYYY-MM-DD). */
export const busyLineRef = (workspaceId: string, day: string) => `${workspaceId}:${day}`

/** The workspace and day of a busy-line notice's `ref`, or null for one that is not. */
export function parseBusyLineRef(ref: string): { workspaceId: string; day: string } | null {
  const match = /^(.+):(\d{4}-\d{2}-\d{2})$/.exec(ref)
  return match ? { workspaceId: match[1]!, day: match[2]! } : null
}

/**
 * Per workspace of the bills: how many callers heard a busy line in the last `BUSY_WINDOW_DAYS` days (the busy-line
 * notices' counts, call-billing.ts busyLineAlert). Settings › Billing and Server admin › Billing.
 */
export async function busyCallersByWorkspace(
  tx: Db | Tx,
  billIds: readonly string[],
  now: string,
): Promise<Map<string, number>> {
  const callers = new Map<string, number>()
  if (!billIds.length) return callers
  const rows = await tx
    .select({ ref: billing_alerts.ref, count: billing_alerts.count })
    .from(billing_alerts)
    .where(
      and(
        inArray(billing_alerts.billing_account_id, [...billIds]),
        eq(billing_alerts.kind, 'busy_line'),
        gte(billing_alerts.created_at, new Date(Date.parse(now) - BUSY_WINDOW_DAYS * 86_400_000).toISOString()),
      ),
    )
  for (const row of rows) {
    const at = parseBusyLineRef(row.ref)
    if (at) callers.set(at.workspaceId, (callers.get(at.workspaceId) ?? 0) + row.count)
  }
  return callers
}
