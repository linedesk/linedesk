// Background jobs with pg-boss, in the API process: its tables live in the `pgboss` schema of the
// same database, so self-hosting needs nothing extra. Several API replicas share the work.
// JOBS_ENABLED=false: this process only queues jobs and runs none (another replica does them).
// JOBS_LISTEN_NOTIFY=false: workers poll instead of LISTEN/NOTIFY (for PgBouncer transaction pooling).
import { runCountryCoverageRefresh } from './country-coverage-refresh.ts'
import { checkPartnerKeys } from './partner-keys.ts'
import { checkSenderDomains } from './partner-sender.ts'
import { checkOneDomain, checkPartnerDomains, recheckPartnerDomains } from './partner-domain.ts'
import { reviewPartnerBrand } from './partner-brand-review.ts'
import type { RecordingStoreName } from '@linedesk/actions'
import { BillingSetupError } from '@linedesk/billing'
import { calls, type Tx } from '@linedesk/db'
import { lt, sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import { enableQueueNotify, listensNotify, queueNotifyOptions } from './job-notify.ts'
import { notifyAssigned } from './assign-notifications.ts'
import { sendBookingConfirmation } from './booking-confirmation.ts'
import { notifyCallFinished } from './call-notifications.ts'
import { db } from './db.ts'
import { emailSender, emailsKeyedByJob } from './email.ts'
import { type WorkspaceDeletedEmail, workspaceDeletedEmail } from './emails/templates.ts'
import { runForwardingCheck } from './forwarding-check.ts'
import { evaluateCall, evaluationModel } from './evaluations.ts'
import { runMailAnalysis } from './mail-analysis.ts'
import { transcribeCallAgain, transcriberInEffect, transcribesAfterCalls } from './after-call-transcript.ts'
import { releaseHeldNews } from './call-news.ts'
import { notifyCallPush, type PushKind, pushSender } from './push.ts'
import { deleteCallRecording, deleteExpiredRecordings } from './recording-retention.ts'
import { clearOldDemoCalls, demoTranscriptDays, stripOldDemoIpHashes } from './demo-rooms.ts'
import { pruneOldCommands } from './command-log.ts'
import { pruneExpiredVerifications } from './verifications.ts'
import { pruneOldAdminDevices } from './admin-devices.ts'
import {
  healthCheckCron,
  healthCheckHours,
  PROVIDER_HEALTH_CHECK,
  runProviderHealthCheck,
} from './provider-health-check.ts'
import { syncDerivedDays, workspacesWithDerivedDays } from './public-holidays.ts'
import { recordingStoreCache } from './recording-store.ts'
import { runSeatSync, type SeatSyncJob, seatSyncFailed } from './partner-billing.ts'
import { sendUsageLimitAlert, type UsageLimitAlert } from './usage-limit.ts'
import { deleteClonedVoice } from './voices.ts'
import { sendDueSetupEmails } from './setup-emails.ts'
import { sendDueFounderEmails } from './founder-email.ts'
import { runSetupFeedbackJob } from './setup-feedback.ts'
import { sendSpendingAlert, type SpendingAlert } from './spending-cap.ts'
import { attemptAnyDelivery } from './integrations.ts'
import { APP_PUSH_ATTEMPTS, attemptAppPush, sweepAppPushes } from './app-pushes.ts'
import { clearOldPayloads, WEBHOOK_ATTEMPTS } from './webhooks.ts'
import { localeForEmail } from './email-locale.ts'
import { alertInstanceAdmins } from './admin-alerts.ts'
import { ledgerCheckAlert, stuckRechargesAlert } from './emails/alerts.ts'
import { checkLedger } from './ledger.ts'
import {
  type BillingAlertJob,
  chargeRecharge,
  rechargeGaveUp,
  sendBillingAlert,
  stuckRecharges,
} from './billing-recharge.ts'
import { createReconcileQueue, runReconcileJob } from './billing-reconcile.ts'
import { createNumberRequestNoticeQueue, runNumberRequestNoticeJobs } from './number-request-notices.ts'
import { createStripeEventQueues, runStripeEventJobs } from './stripe-events.ts'
import { createBillingPeriodQueues, runBillingPeriodJobs } from './billing-periods.ts'
import { createBillingLifecycleQueues, runBillingLifecycleJobs } from './billing-lifecycle.ts'
import { type EmailBrand, withEmailBrand } from './email-brand.ts'
import { pruneSyncDeletes } from './poll-sync.ts'

type Env = Record<string, string | undefined>

/**
 * Delayed jobs and failed-job retries are inserted with a future `start_after`, and pg-boss sends no notify for them:
 * a notify-enabled worker only finds them on its next poll (30 s by default). Latency-sensitive queues poll every
 * 5 s instead; the rest keep the 30 s backstop. `JOBS_LISTEN_NOTIFY=false` turns both off (2 s polling everywhere).
 */
const NOTIFY_POLL_SECONDS = 5
const POLL_SOON = { notifyPollingIntervalSeconds: NOTIFY_POLL_SECONDS } as const

export const RECORDING_CLEANUP = 'recordings.cleanup'
/** Every day at 03:17 UTC: quiet hours for US businesses. */
const RECORDING_CLEANUP_CRON = '17 3 * * *'
/** Drops the old rows of `sync_deletes` (read sync without Electric, poll-sync.ts), daily. */
export const SYNC_DELETES_PRUNE = 'sync.pruneDeletes'
const SYNC_DELETES_PRUNE_CRON = '41 3 * * *'
/**
 * Deletes one call's recording right after the call, for a workspace that keeps none. Retried with backoff
 * for about a day; the daily cleanup catches anything left after that.
 */
export const RECORDING_DELETE = 'recording.delete'
/** Deletes one recording file by store and key, for calls whose rows are gone already (a deleted workspace). Retried for about a day. */
export const RECORDING_FILE_DELETE = 'recording.deleteFile'
/** Emails about one finished call. Retried a few times when no email could go out at all. */
export const CALL_NOTIFY = 'call.notify'
/** Push notifications about one call (push.ts): flagged urgent, message taken, or ended. */
export const CALL_PUSH = 'call.push'
/** Email and push to a member a teammate assigned a call to (assign-notifications.ts). */
export const CALL_ASSIGNED = 'call.assigned'
/** Seconds before the assignee hears of it: an undo or a quick reassignment in between sends nothing. */
const ASSIGNED_DELAY_SECONDS = 10
/** The confirmation email to a caller who booked. */
export const BOOKING_CONFIRM = 'booking.confirm'
/** How the assistant handled a finished call, judged by the language model (evaluations.ts). */
export const CALL_EVALUATE = 'call.evaluate'
export const MAIL_ANALYZE = 'mail.analyze'
/** After-call transcription of a call whose recording was saved (after-call-transcript.ts). */
export const CALL_TRANSCRIBE = 'call.transcribe'
/** A finished call whose news still waits for its corrected transcript gets it sent now (call-news.ts). */
export const CALL_RELEASE = 'call.release'
/** Every 5 minutes: holds older than 5 minutes past their end (call-news.ts) are released. */
const NUMBER_REQUEST_REFRESH = 'numberRequest.refresh'
// The carrier has no webhook for requirement groups: open checks and orders are read again every 15 minutes.
const NUMBER_REQUEST_REFRESH_CRON = '*/15 * * * *'
const HELD_NEWS_SWEEP = 'call.held-news-sweep'
const HELD_NEWS_SWEEP_CRON = '*/5 * * * *'
/** Every 5 minutes: white-label partners' sender domains that are due are checked at the email provider (S6). */
const SENDER_DOMAIN_CHECK = 'partner.sender-check'
const SENDER_DOMAIN_CHECK_CRON = '*/5 * * * *'
/**
 * White-label partners' own addresses (S5, partner-domain.ts): every 5 minutes the new ones that are due (our TXT, then
 * Cloudflare and the probe), and one right after an address is added (`domainId`, one per address).
 */
export const PARTNER_DOMAIN_CHECK = 'partner.domainCheck'
/** The language model's check of a partner's brand change (partner-brand-review.ts): one per revision. */
export const PARTNER_BRAND_REVIEW = 'partner.brandReview'
const PARTNER_DOMAIN_CHECK_CRON = '*/5 * * * *'
/** Daily: live and failed addresses checked again; those failed (or of a suspended partner) for 30 days removed. */
const PARTNER_DOMAIN_RECHECK = 'partner.domainRecheck'
const PARTNER_DOMAIN_RECHECK_CRON = '41 4 * * *'
/** One webhook or integration delivery (webhooks.ts, integrations.ts). Retried with backoff: 1, 2, 4 … 32 minutes, about an hour in all. */
export const WEBHOOK_DELIVER = 'webhook.deliver'
/** Webhook deliveries one API process sends at the same time. */
export const WEBHOOK_WORKERS = 5
/** Every day: webhook payloads older than 30 days are cleared (webhooks.ts). */
export const WEBHOOK_CLEANUP = 'webhooks.cleanup'
/** One finished call into a connected app such as HubSpot (app-pushes.ts, docs/crm-sync.md). */
export const APP_PUSH = 'app.push'
/** Pushes at once: each waits on the app's API (up to 10 s a request). */
const APP_PUSH_WORKERS = 3
/** A push whose connection is busy with another one waits this long, without counting a try. */
const APP_PUSH_BUSY_DELAY_SEC = 15
/** Pushes whose claim died or whose job gave up are queued again; after a day they are given up (app-pushes.ts). */
const APP_PUSH_SWEEP = 'app.push-sweep'
const APP_PUSH_SWEEP_CRON = '*/15 * * * *'
/** Deletes a cloned voice at its provider once no assistant uses it (voices.ts). Retried for a day. */
export const VOICE_DELETE = 'voice.delete'
const WEBHOOK_CLEANUP_CRON = '37 3 * * *'
/** Daily: command log inputs and results older than 90 days keep only ids (command-log.ts). */
export const COMMAND_PRUNE = 'commands.prune'
const COMMAND_PRUNE_CRON = '47 3 * * *'
/** Nightly: the ledger guards and the billing sums (ledger.ts checkLedger); instance admins hear about what is wrong. */
export const LEDGER_CHECK = 'billing.ledgerCheck'
const LEDGER_CHECK_CRON = '57 3 * * *'
/**
 * Charges one auto-recharge attempt (billing-recharge.ts), queued in the transaction that decided it. Retried with
 * backoff for about an hour; every try sends the same Stripe idempotency keys, so a retry never charges twice.
 */
export const BILLING_RECHARGE = 'billing.recharge'
/** How often the recharge job is retried; after the last one the attempt gives up (billing-recharge.ts rechargeGaveUp). */
const BILLING_RECHARGE_RETRIES = 6
/** Hourly: recharge attempts that crossed 2 hours pending in the last hour are named to the instance admins. */
export const STUCK_RECHARGE_CHECK = 'billing.stuckRecharges'
const STUCK_RECHARGE_CHECK_CRON = '27 * * * *'
/** One billing email: to the bill owner (a failed recharge, the cap, a low balance), or a capped call to the admins. */
export const BILLING_ALERT = 'billing.alert'
/** Daily: calls and contacts deleted more than 30 days ago are erased with their recordings (data-purge.ts, A7). */
export const DATA_PURGE_DELETED = 'data.purgeDeleted'
const DATA_PURGE_DELETED_CRON = '27 3 * * *'
/** Daily: workspaces of a bill canceled 90 or more days ago are deleted (data-purge.ts, A8). */
export const DATA_PURGE_CANCELED = 'data.purgeCanceled'
const DATA_PURGE_CANCELED_CRON = '17 4 * * *'
/** Daily: sign-ups that never finished Checkout, after `pendingDays` (self-serve.ts). */
export const SIGNUP_SWEEP = 'signup.sweep'
const SIGNUP_SWEEP_CRON = '7 4 * * *'
/** Daily: the public holidays and yearly days of the next twelve months move one day on (public-holidays.ts). */
export const HOLIDAY_SYNC = 'holidays.sync'
const HOLIDAY_SYNC_CRON = '17 2 * * *'
/** Nightly: the carrier's countries, number types and prices are read again (country-coverage-refresh.ts). */
export const COUNTRY_COVERAGE_REFRESH = 'countryCoverage.refresh'
const COUNTRY_COVERAGE_REFRESH_CRON = '43 3 * * *'
/** One forwarding check (forwarding-check.ts): dials, waits up to a minute, never retried (each try is a real call). */
export const FORWARDING_CHECK = 'forwarding.check'
/** Checks one API process runs at the same time; each mostly waits on the phone ringing. */
const FORWARDING_CHECK_WORKERS = 5
/** The next try of an outbound call nobody answered (call.dial `retry`, outbound-retry.ts). */
export const OUTBOUND_RETRY = 'outbound.retry'
/** What an OUTBOUND_RETRY job carries: the chain, the try it makes, and the workspace (dropped with it). */
export type RetryJob = { chainId: string; attempt: number; workspaceId: string }

/** Hourly: public demo calls older than DEMO_TRANSCRIPT_DAYS lose their transcript and summary, demo tokens older than a day their visitor hash (demo-rooms.ts). */
export const DEMO_CALL_CLEANUP = 'demoCalls.cleanup'
// Every hour: a demo token's visitor hash is kept DEMO_IP_HASH_HOURS, so at most an hour longer.
const DEMO_CALL_CLEANUP_CRON = '27 * * * *'

/** The email to owners and instance admins when a workspace reaches 80 % or 100 % of its spending cap. */
export const SPENDING_CAP_ALERT = 'spending.capAlert'
/** The email to a partner's team when a client workspace reaches 80 % or 100 % of its monthly usage limit. */
export const USAGE_LIMIT_ALERT = 'usage.limitAlert'
/** A partner bill's seats set in Stripe after a client joined or left (partner-billing.ts seatsFollow). */
export const PARTNER_SEAT_SYNC = 'partner.seatSync'
/** Tries after the first: about 30 s, 1, 2, 4 and 8 minutes later (backoff), then the admins are emailed. */
export const PARTNER_SEAT_SYNC_RETRIES = 5
/** A try that runs longer counts as failed (pg-boss expiry); runSeatSync's own deadlines end it well before. */
export const PARTNER_SEAT_SYNC_EXPIRE_SECONDS = 300
/**
 * The dead-letter queue of PARTNER_SEAT_SYNC: a seat sync that ended failed for any reason (its last try expired, the
 * worker stopped) lands here, and the instance admins are emailed (security review of #1115, L-2).
 */
export const PARTNER_SEAT_SYNC_FAILED = 'partner.seatSyncFailed'
/** Every 15 minutes: the setup emails due to new workspaces (setup-emails.ts), when the install sends them. */
/** The email to a member that their workspace was deleted by its owner (workspace.deleteOwn). */
export const WORKSPACE_DELETED_EMAIL = 'workspace.deletedEmail'
export const SETUP_EMAILS = 'setup.emails'
const SETUP_EMAILS_CRON = '*/15 * * * *'
/** Hourly: setup reports to the Linedesk team that were kept (endpoint down or missing) are sent again, for 7 days; ones older than 90 days are deleted. */
export const SETUP_FEEDBACK_RETRY = 'setupFeedback.retry'
const SETUP_FEEDBACK_RETRY_CRON = '41 * * * *'

let boss: PgBoss | null = null
/** This process is meant to have a queue: `startJobs` was called (the API server). Tests and scripts never call it. */
let expected = false
/** The start that is under way, so a job queued in the first seconds waits for it instead of failing. */
let starting: Promise<unknown> | null = null

/** The running queue, or null when jobs are not started (tests). */
export const jobQueue = () => boss

/** Thrown where a job must be queued and this server's queue is not running: the action fails (500) and is tried again. */
export class JobQueueDown extends Error {
  constructor() {
    super('the job queue is not running: nothing was saved, try again')
    this.name = 'JobQueueDown'
  }
}

/**
 * The queue to send a job to. Null only where no queue is meant to run (tests, scripts): nothing is queued there.
 * On a server it waits for a start under way and throws JobQueueDown when the queue did not start or has stopped, so
 * the caller's transaction rolls back and no job (a confirmation, a notification, a recharge) is lost without a trace.
 */
export async function queueForSend(): Promise<PgBoss | null> {
  if (boss) return boss
  if (!expected) return null
  if (starting) await starting.catch(() => {})
  if (boss) return boss
  throw new JobQueueDown()
}

async function runJobs(instance: PgBoss, env: Env) {
  await instance.work<{ provider: string; voiceId: string }>(VOICE_DELETE, async ([job]) => {
    if (job) await deleteClonedVoice(job.data.provider, job.data.voiceId)
  })
  await instance.schedule(SYNC_DELETES_PRUNE, SYNC_DELETES_PRUNE_CRON)
  await instance.work(SYNC_DELETES_PRUNE, async () => {
    const pruned = await pruneSyncDeletes(db)
    if (pruned) console.log(`read sync: ${pruned} old deletes pruned`)
    return { pruned }
  })
  await instance.schedule(RECORDING_CLEANUP, RECORDING_CLEANUP_CRON)
  await instance.work(RECORDING_CLEANUP, async () => {
    const result = await deleteExpiredRecordings(db, recordingStoreCache(db, env))
    if (result.deleted || result.failed)
      console.log(`recordings cleanup: ${result.deleted} deleted, ${result.failed} failed`)
    return result
  })
  await instance.work<{ callId: string }>(RECORDING_DELETE, async ([job]) => ({
    deleted: await deleteCallRecording(db, recordingStoreCache(db, env), job!.data.callId),
  }))
  await instance.work<RecordingFile>(RECORDING_FILE_DELETE, async ([job]) => {
    await (await recordingStoreCache(db, env)(job!.data.store)).delete(job!.data.key)
  })
  await instance.work<{ callId: string }>(CALL_NOTIFY, POLL_SOON, async ([job]) => {
    const result = await notifyCallFinished(db, emailSender, job!.data.callId)
    // Nothing went out (mail server down?): fail, so pg-boss tries again later.
    if (result.failed && !result.sent) throw new Error(`no call email could be sent (${result.failed} failed)`)
    return result
  })
  await instance.work<{ callId: string; kind: PushKind }>(CALL_PUSH, POLL_SOON, async ([job]) => {
    const result = await notifyCallPush(db, pushSender(), job!.data.callId, job!.data.kind)
    // Nothing went out (push services unreachable?): fail, so pg-boss tries again shortly.
    if (result.failed && !result.sent) throw new Error(`no push could be sent (${result.failed} failed)`)
    return result
  })
  await instance.work<{ eventId: string }>(CALL_ASSIGNED, POLL_SOON, async ([job]) => {
    const result = await notifyAssigned(db, emailSender, pushSender(), job!.data.eventId)
    if (result.email === 'failed' && !result.push?.sent)
      throw new Error('the assignment notification could not be sent')
    return result
  })
  await instance.work<SpendingAlert>(SPENDING_CAP_ALERT, async ([job]) => {
    // With the install's brand, also for a white-label partner's client: its readers are the partner's owner, who pays
    // for the client, and the instance admins, never the client's people; its links are the install's (white-label.md)
    // and the owner may be sent to the install's support address, so brand and links agree.
    const result = await withEmailBrand(null, () => sendSpendingAlert(db, emailSender, job!.data))
    if (result.failed && !result.sent) throw new Error(`no spending cap email could be sent (${result.failed} failed)`)
    return result
  })
  await instance.work<UsageLimitAlert>(USAGE_LIMIT_ALERT, async ([job]) => {
    const result = await sendUsageLimitAlert(db, emailSender, job!.data)
    if (result.failed && !result.sent) throw new Error(`no usage limit email could be sent (${result.failed} failed)`)
    return result
  })
  await instance.work<SeatSyncJob>(PARTNER_SEAT_SYNC, async ([job]) =>
    runSeatSync(job!.data, { last: job!.retryCount >= PARTNER_SEAT_SYNC_RETRIES }),
  )
  await instance.work<SeatSyncJob>(PARTNER_SEAT_SYNC_FAILED, async ([job]) => seatSyncFailed(job!.data))
  await instance.work<WorkspaceDeletedJob>(WORKSPACE_DELETED_EMAIL, async ([job]) => {
    const { to, brand, ...content } = job!.data
    // The account may be gone with the workspace: then English.
    const locale = await localeForEmail(db, to)
    await withEmailBrand(brand ?? null, () =>
      emailSender.send({ to, ...workspaceDeletedEmail(content, undefined, locale) }),
    )
  })
  await instance.work<{ bookingId: string }>(BOOKING_CONFIRM, POLL_SOON, async ([job]) =>
    sendBookingConfirmation(db, emailSender, job!.data.bookingId),
  )
  // No language model set up: nothing to do, and no retry. A failed request (provider down) is retried.
  await instance.work<{ callId: string }>(CALL_EVALUATE, async ([job]) =>
    evaluateCall(db, job!.data.callId, await evaluationModel(db)),
  )
  // The support mail analysis (mail-analysis.ts): never retried, it records its own failure on its row.
  await instance.work<{ analysisId: string }>(MAIL_ANALYZE, async ([job]) => runMailAnalysis(job!.data.analysisId))
  // A failure (model or bucket down) is logged and tried again; after the last try the live transcript stays. No
  // transaction around it: the model takes seconds; the lines are written in one short transaction at the end.
  await instance.work<{ callId: string }>(CALL_TRANSCRIBE, async ([job]) => {
    const callId = job!.data.callId
    try {
      return await transcribeCallAgain(db, callId, await transcriberInEffect(db, env), recordingStoreCache(db, env))
    } catch (e) {
      console.warn(`after-call transcription of call ${callId} failed: ${e instanceof Error ? e.message : String(e)}`)
      throw e
    }
  })
  // The agent never brought the summary of the corrected transcript (call.finalize): the news goes with the one it has.
  const releaseCall = async (callId: string) => {
    // A recording reported meanwhile is still transcribed again, in the same transaction, unless call.correctTranscript
    // already started on it (it queues its own retry when it fails).
    const released = await db.transaction(async tx => {
      const call = await releaseHeldNews(tx, callId)
      if (call?.recording_key && !call.transcript_requested_at && (await transcribesAfterCalls(tx)))
        await queueCallTranscript(tx, callId)
      return call
    })
    if (released)
      console.warn(
        `call ${callId}: no summary of the corrected transcript came in time, its news went with the live one`,
      )
    return { released: !!released }
  }
  await instance.work<{ callId: string }>(CALL_RELEASE, POLL_SOON, async ([job]) => releaseCall(job!.data.callId))
  await instance.schedule(NUMBER_REQUEST_REFRESH, NUMBER_REQUEST_REFRESH_CRON)
  await instance.work(NUMBER_REQUEST_REFRESH, async () => (await import('./number-requests.ts')).refreshOpenRequests())
  await runNumberRequestNoticeJobs(instance, emailSender)
  // Last resort: a hold whose CALL_RELEASE job never ran or gave up is released here, so no call's news is lost.
  await instance.schedule(HELD_NEWS_SWEEP, HELD_NEWS_SWEEP_CRON)
  await instance.work(HELD_NEWS_SWEEP, async () => {
    const held = await db
      .select({ id: calls.id })
      .from(calls)
      .where(lt(calls.awaiting_transcript_until, sql`now() - interval '5 minutes'`))
      .limit(100)
    let released = 0
    for (const { id } of held) {
      const result = await releaseCall(id).catch(e => {
        console.error(`held news sweep: call ${id} could not be released:`, e)
        return { released: false }
      })
      if (result.released) released++
    }
    return { released }
  })
  // The next try of an outbound call that did not reach the person (outbound-retry.ts). Loaded when it runs, like the
  // sign-up sweep: outbound-call.ts pulls in the handler context. Never retried: a try may have rung already.
  await instance.work<RetryJob>(OUTBOUND_RETRY, POLL_SOON, async ([job]) => {
    const { runOutboundRetry } = await import('./outbound-retry.ts')
    const { startDial } = await import('./outbound-call.ts')
    return {
      run: await runOutboundRetry(job!.data, {
        dial: (workspaceId, input, room) => startDial(workspaceId, input, room),
      }),
    }
  })
  await instance.work<{ checkId: string }>(
    FORWARDING_CHECK,
    { localConcurrency: FORWARDING_CHECK_WORKERS, ...POLL_SOON },
    async ([job]) => ({
      status: await runForwardingCheck(job!.data.checkId),
    }),
  )
  // The free key check of every provider that is set up (provider-health-check.ts); off with PROVIDER_HEALTH_CHECK_HOURS=0.
  const healthHours = healthCheckHours(env)
  if (healthHours) await instance.schedule(PROVIDER_HEALTH_CHECK, healthCheckCron(healthHours))
  else await instance.unschedule(PROVIDER_HEALTH_CHECK)
  await instance.work(PROVIDER_HEALTH_CHECK, async () => {
    const result = await runProviderHealthCheck(db, { env })
    if (result.failing.length) console.log(`provider health check: failing ${result.failing.join(', ')}`)
    // White-label partners' own keys too (S7): a failing one that works again goes back to ok. Never throws.
    await checkPartnerKeys(db)
    return result
  })
  await instance.schedule(SENDER_DOMAIN_CHECK, SENDER_DOMAIN_CHECK_CRON)
  await instance.work(SENDER_DOMAIN_CHECK, async () => checkSenderDomains(db))
  await instance.schedule(PARTNER_DOMAIN_CHECK, PARTNER_DOMAIN_CHECK_CRON)
  await instance.work<{ domainId?: string }>(PARTNER_DOMAIN_CHECK, async ([job]) => {
    if (job?.data?.domainId) await checkOneDomain(job.data.domainId)
    else await checkPartnerDomains()
  })
  // Never retried: a check that fails leaves the change to an instance admin (it records that and emails them).
  await instance.work<{ partnerId: string; revision: number }>(PARTNER_BRAND_REVIEW, async ([job]) =>
    reviewPartnerBrand(job!.data.partnerId, job!.data.revision),
  )
  await instance.schedule(PARTNER_DOMAIN_RECHECK, PARTNER_DOMAIN_RECHECK_CRON)
  await instance.work(PARTNER_DOMAIN_RECHECK, async () => recheckPartnerDomains())
  await instance.schedule(SETUP_EMAILS, SETUP_EMAILS_CRON)
  // The same job sends the personal email from a founder (founder-email.ts), on its own switch.
  await instance.work(SETUP_EMAILS, async () => ({
    setup: await sendDueSetupEmails(db, emailSender),
    founder: await sendDueFounderEmails(db, emailSender),
  }))
  await instance.schedule(SETUP_FEEDBACK_RETRY, SETUP_FEEDBACK_RETRY_CRON)
  // The same hourly job deletes setup reports past their 90 days (pruneOldSetupReports).
  await instance.work(SETUP_FEEDBACK_RETRY, () => runSetupFeedbackJob())
  await instance.schedule(COMMAND_PRUNE, COMMAND_PRUNE_CRON)
  // Daily: the command log's old inputs, expired codes and passkey challenges (verifications.ts), and admin browsers
  // not seen for longer than their cookie lives (admin-devices.ts).
  await instance.work(COMMAND_PRUNE, async () => ({
    pruned: await pruneOldCommands(db),
    expiredVerifications: await pruneExpiredVerifications(db),
    oldAdminDevices: await pruneOldAdminDevices(db),
  }))
  await instance.schedule(LEDGER_CHECK, LEDGER_CHECK_CRON)
  await instance.work(LEDGER_CHECK, async () => runLedgerCheck())
  await instance.work<{ rechargeId: string }>(BILLING_RECHARGE, async ([job]) => {
    try {
      return await chargeRecharge(db, job!.data.rechargeId)
    } catch (error) {
      // A setup error (our keys or account, not the card) gives up as an admin alert (recheck of #864, L2).
      if (job!.retryCount >= BILLING_RECHARGE_RETRIES)
        await rechargeGaveUp(db, job!.data.rechargeId, {
          setupError: error instanceof BillingSetupError ? error : undefined,
        }).catch(e => console.error(`billing: recharge ${job!.data.rechargeId} could not be given up:`, e))
      throw error
    }
  })
  await instance.schedule(STUCK_RECHARGE_CHECK, STUCK_RECHARGE_CHECK_CRON)
  await instance.work(STUCK_RECHARGE_CHECK, async () => runStuckRechargeCheck())
  await instance.work<BillingAlertJob>(BILLING_ALERT, async ([job]) => sendBillingAlert(db, emailSender, job!.data))
  await instance.schedule(DATA_PURGE_DELETED, DATA_PURGE_DELETED_CRON)
  await instance.work(DATA_PURGE_DELETED, async () => {
    const { purgeDeleted, purgeDryRun, runPurge } = await import('./data-purge.ts')
    return runPurge(
      DATA_PURGE_DELETED,
      () => purgeDeleted(db, recordingStoreCache(db, env), { dryRun: purgeDryRun(env) }),
      r =>
        `${r.calls.length} calls, ${r.contacts.length} contacts, ${r.recordings} recordings, ${r.failed.length} failed`,
    )
  })
  await instance.schedule(DATA_PURGE_CANCELED, DATA_PURGE_CANCELED_CRON)
  // Loaded when it runs, like the sign-up sweep: it deletes through workspace-delete.ts.
  await instance.work(DATA_PURGE_CANCELED, async () => {
    const { purgeCanceled, purgeDryRun, runPurge } = await import('./data-purge.ts')
    return runPurge(
      DATA_PURGE_CANCELED,
      () => purgeCanceled(db, { dryRun: purgeDryRun(env) }),
      r => `billing ${r.billing}, ${r.workspaces.length} workspaces, ${r.accounts} accounts, ${r.failed.length} failed`,
    )
  })
  await instance.schedule(SIGNUP_SWEEP, SIGNUP_SWEEP_CRON)
  // Loaded when it runs: signup-handlers.ts pulls in the handler registry, which must not load while jobs.ts does.
  await instance.work(SIGNUP_SWEEP, async () => (await import('./signup-handlers.ts')).sweepSignUps(db))
  // Stripe's webhook events and the nightly reconciliation with Stripe (stripe-events.ts, billing-reconcile.ts).
  await runStripeEventJobs(instance)
  await runReconcileJob(instance)
  // Periods, extra numbers and renewal reminders (billing-periods.ts).
  await runBillingPeriodJobs(instance, emailSender)
  await runBillingLifecycleJobs(instance)
  await instance.schedule(COUNTRY_COVERAGE_REFRESH, COUNTRY_COVERAGE_REFRESH_CRON)
  // A few hundred paced requests to the carrier (about five minutes); a failure keeps the last data and alerts.
  await instance.work(COUNTRY_COVERAGE_REFRESH, async () => runCountryCoverageRefresh())
  await instance.schedule(HOLIDAY_SYNC, HOLIDAY_SYNC_CRON)
  await instance.work(HOLIDAY_SYNC, async () => {
    // One transaction per workspace, so a long run holds no locks for long.
    const ids = await workspacesWithDerivedDays(db)
    for (const id of ids) await db.transaction(tx => syncDerivedDays(tx, id))
    return { workspaces: ids.length }
  })
  await instance.schedule(DEMO_CALL_CLEANUP, DEMO_CALL_CLEANUP_CRON)
  await instance.work(DEMO_CALL_CLEANUP, async () => {
    const { cleared, ipHashes } = await db.transaction(async tx => ({
      cleared: await clearOldDemoCalls(tx, demoTranscriptDays(env)),
      ipHashes: await stripOldDemoIpHashes(tx),
    }))
    if (cleared.length) console.log(`demo calls cleanup: ${cleared.length} cleared`)
    return { cleared: cleared.length, ipHashes }
  })
  await instance.schedule(WEBHOOK_CLEANUP, WEBHOOK_CLEANUP_CRON)
  await instance.work(WEBHOOK_CLEANUP, async () => ({ cleared: await clearOldPayloads(db) }))
  // Several at once, so a few slow endpoints (each up to the 10 s timeout) do not hold up everyone's deliveries.
  await instance.work<{ deliveryId: string }>(
    WEBHOOK_DELIVER,
    { localConcurrency: WEBHOOK_WORKERS, ...POLL_SOON },
    async ([job]) => {
    const outcome = await attemptAnyDelivery(db, job!.data.deliveryId, env)
    if (outcome === 'retry') throw new Error(`webhook delivery ${job!.data.deliveryId} failed; retrying`)
    return { outcome }
  })
  // No transaction around it: the push claims itself and saves each step in short ones (app-pushes.ts).
  await instance.work<{ pushId: string }>(APP_PUSH, { localConcurrency: APP_PUSH_WORKERS, ...POLL_SOON }, async ([job]) => {
    const { pushId } = job!.data
    let waitSec: number | undefined
    const outcome = await attemptAppPush(pushId, undefined, undefined, sec => (waitSec = sec))
    // The app said how long to wait (Retry-After): the next try then, not after the queue's backoff. The tries are
    // counted on the push itself (APP_PUSH_ATTEMPTS), so this job ends and a new one carries on.
    if (outcome === 'retry' && waitSec) {
      await instance.send(APP_PUSH, { pushId }, { startAfter: waitSec })
      return { outcome, waitSec }
    }
    if (outcome === 'retry') throw new Error(`app push ${pushId} failed; retrying`)
    if (outcome === 'busy') await instance.send(APP_PUSH, { pushId }, { startAfter: APP_PUSH_BUSY_DELAY_SEC })
    return { outcome }
  })
  await instance.schedule(APP_PUSH_SWEEP, APP_PUSH_SWEEP_CRON)
  await instance.work(APP_PUSH_SWEEP, async () =>
    sweepAppPushes(async pushId => void (await instance.send(APP_PUSH, { pushId }))),
  )
}

/**
 * The nightly billing check. It is never retried (the next night is the retry), so a run that throws alerts the
 * instance admins itself instead of failing unheard (security review of #857, L4).
 */
export async function runLedgerCheck({
  alert = alertInstanceAdmins,
  check = checkLedger,
}: {
  alert?: typeof alertInstanceAdmins
  check?: typeof checkLedger
} = {}) {
  try {
    const found = await db.transaction(tx => check(tx))
    if (!found) return { bills: false }
    const problems = found.guardsMissing.length + found.differences.length
    if (problems) {
      console.error(`billing check: ${problems} problems (${JSON.stringify(found)})`)
      await alert(ledgerCheckAlert(found))
    }
    // Every recharge still pending after 2 hours, each night until it is settled (review of #864, M1).
    const stuck = await stuckRecharges(db, new Date().toISOString())
    if (stuck.length) await alert(stuckRechargesAlert(stuck))
    return { bills: true, problems, stuck: stuck.length }
  } catch (error) {
    console.error('billing check failed:', error)
    await alert(ledgerCheckAlert({ guardsMissing: [], differences: [], failed: true }))
    return { bills: true, failed: true }
  }
}

/**
 * The hourly check (review of #864, M1): recharge attempts that crossed 2 hours pending in the last hour are emailed
 * to the instance admins, so a stuck bill is noticed the same day; the nightly check names every one still pending.
 */
export async function runStuckRechargeCheck({
  alert = alertInstanceAdmins,
  now = new Date(),
}: {
  alert?: typeof alertInstanceAdmins
  now?: Date
} = {}) {
  const stuck = await stuckRecharges(db, now.toISOString(), new Date(now.getTime() - 60 * 60_000).toISOString())
  if (stuck.length) {
    console.error(`billing: ${stuck.length} recharge attempt(s) pending for more than 2 hours`)
    await alert(stuckRechargesAlert(stuck), undefined, { wait: true })
  }
  return { stuck: stuck.length }
}

/** Starts the queue; from the call on, this process must have one (queueForSend). */
export function startJobs(env: Env = process.env): Promise<PgBoss> {
  expected = true
  const instance = newQueue(env)
  // A start that failed halfway leaves nothing running: the next try makes its own instance.
  const start = startQueue(instance, env).catch(async error => {
    await instance.stop({ graceful: false }).catch(() => {})
    throw error
  })
  starting = start
  return start.finally(() => {
    if (starting === start) starting = null
  })
}

const worksHere = (env: Env) => env.JOBS_ENABLED !== 'false'

function newQueue(env: Env): PgBoss {
  const workHere = worksHere(env)
  const instance = new PgBoss({
    connectionString: env.DATABASE_URL!,
    schema: 'pgboss',
    // Workers wake on insert instead of polling every queue every 2 s (see job-notify.ts).
    ...queueNotifyOptions(env, workHere),
    ...(workHere ? {} : { supervise: false, schedule: false }),
  })
  instance.on('error', error => console.error('jobs:', error))
  return instance
}

async function startQueue(instance: PgBoss, env: Env): Promise<PgBoss> {
  const workHere = worksHere(env)
  await instance.start()
  await instance.createQueue(RECORDING_CLEANUP)
  await instance.createQueue(SYNC_DELETES_PRUNE)
  await instance.createQueue(RECORDING_DELETE, { retryLimit: 12, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(RECORDING_FILE_DELETE, { retryLimit: 12, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(CALL_NOTIFY, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  // Few, quick retries: a push about a call is news only for a while.
  await instance.createQueue(CALL_PUSH, { retryLimit: 2, retryDelay: 30, retryBackoff: true })
  await instance.createQueue(CALL_ASSIGNED, { retryLimit: 2, retryDelay: 30, retryBackoff: true })
  await instance.createQueue(SPENDING_CAP_ALERT, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(USAGE_LIMIT_ALERT, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  await createSeatSyncQueues(instance)
  await instance.createQueue(WORKSPACE_DELETED_EMAIL, { retryLimit: 6, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(BOOKING_CONFIRM, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(CALL_EVALUATE, { retryLimit: 2, retryDelay: 120, retryBackoff: true })
  await instance.createQueue(MAIL_ANALYZE, { retryLimit: 0, expireInSeconds: 1800 })
  await instance.createQueue(CALL_TRANSCRIBE, {
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 600,
  })
  await instance.createQueue(CALL_RELEASE, { retryLimit: 4, retryDelay: 30, retryBackoff: true })
  await instance.createQueue(FORWARDING_CHECK, { retryLimit: 0, expireInSeconds: 180 })
  await instance.createQueue(OUTBOUND_RETRY, { retryLimit: 0, expireInSeconds: 120 })
  await instance.createQueue(WEBHOOK_CLEANUP)
  await instance.createQueue(DEMO_CALL_CLEANUP)
  // One run at a time, never retried: the next hour's run is the retry.
  await instance.createQueue(SETUP_FEEDBACK_RETRY, { retryLimit: 0, expireInSeconds: 900 })
  await instance.createQueue(COMMAND_PRUNE)
  await instance.createQueue(HOLIDAY_SYNC)
  // One run a night, never retried (the next night is the retry); the paced reads take minutes, not an hour.
  await instance.createQueue(COUNTRY_COVERAGE_REFRESH, { retryLimit: 0, expireInSeconds: 3600 })
  await instance.createQueue(LEDGER_CHECK, { retryLimit: 0, expireInSeconds: 600 })
  await instance.createQueue(STUCK_RECHARGE_CHECK, { retryLimit: 0, expireInSeconds: 300 })
  await instance.createQueue(BILLING_RECHARGE, {
    retryLimit: BILLING_RECHARGE_RETRIES,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 120,
  })
  await instance.createQueue(BILLING_ALERT, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  // One run at a time, never retried: the next day's run is the retry.
  await instance.createQueue(SIGNUP_SWEEP, { retryLimit: 0, expireInSeconds: 1800 })
  await instance.createQueue(DATA_PURGE_DELETED, { retryLimit: 0, expireInSeconds: 1800 })
  await instance.createQueue(DATA_PURGE_CANCELED, { retryLimit: 0, expireInSeconds: 1800 })
  await createStripeEventQueues(instance)
  await createReconcileQueue(instance)
  await createBillingPeriodQueues(instance)
  await createBillingLifecycleQueues(instance)
  await instance.createQueue(SETUP_EMAILS)
  await instance.createQueue(HELD_NEWS_SWEEP)
  await instance.createQueue(NUMBER_REQUEST_REFRESH)
  await createNumberRequestNoticeQueue(instance)
  await instance.createQueue(SENDER_DOMAIN_CHECK)
  // Never retried: the next scheduled run is the retry.
  await instance.createQueue(PARTNER_DOMAIN_CHECK, { retryLimit: 0, expireInSeconds: 600 })
  await instance.createQueue(PARTNER_BRAND_REVIEW, { retryLimit: 0, expireInSeconds: 300 })
  await instance.createQueue(PARTNER_DOMAIN_RECHECK, { retryLimit: 0, expireInSeconds: 1800 })
  // One run at a time, never retried: the next scheduled run is the retry.
  await instance.createQueue(PROVIDER_HEALTH_CHECK, { retryLimit: 0, expireInSeconds: 600 })
  await instance.createQueue(VOICE_DELETE, { retryLimit: 24, retryDelay: 3600 })
  await instance.createQueue(WEBHOOK_DELIVER, { retryLimit: WEBHOOK_ATTEMPTS - 1, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(APP_PUSH, { retryLimit: APP_PUSH_ATTEMPTS - 1, retryDelay: 60, retryBackoff: true })
  await instance.createQueue(APP_PUSH_SWEEP)
  // Existing installs already have queue rows, and createQueue keeps their notify flag: update them all.
  if (listensNotify(env)) await enableQueueNotify(instance)
  if (workHere) await runJobs(emailsKeyedByJob(instance), env)
  boss = instance
  return instance
}

/** Stops the queue. A job queued after this fails its action (JobQueueDown): the client sends it again to the next server. */
export async function stopJobs() {
  const running = boss
  boss = null
  await running?.stop({ graceful: true, timeout: 2000 })
}

/** For tests: a queue to send to without starting workers; null: no queue is meant to run again. */
export const setJobQueue = (queue: PgBoss | null) => {
  boss = queue
  expected = false
  starting = null
}

/** For tests: this process is meant to have a queue, as after `startJobs` (`starting`: a start still under way). */
export const expectJobQueue = (start: Promise<unknown> | null = null) => {
  expected = true
  starting = start
}

/**
 * Queues the emails for a finished call in the same transaction as the call: the job exists only
 * if the call was saved, and is sent after it is visible. Without a queue (tests) nothing is sent.
 */
export async function queueCallNotification(tx: Tx, callId: string) {
  await (await queueForSend())?.send(CALL_NOTIFY, { callId }, { db: fromDrizzle(tx, sql) })
}

/** A recording file in its store (calls.recording_store, calls.recording_key). */
export type RecordingFile = { store: RecordingStoreName | null; key: string }

/** Queues the deletion of recording files in the caller's transaction: they go once it commits, retried until the store takes it. */
export async function queueRecordingFileDeletions(tx: Tx, files: RecordingFile[]) {
  if (files.length)
    await (await queueForSend())?.insert(
      RECORDING_FILE_DELETE,
      files.map(data => ({ data })),
      { db: fromDrizzle(tx, sql) },
    )
}

/** Queues the deletion of a call's recording in the caller's transaction (a workspace that keeps none). */
export async function queueRecordingDeletion(tx: Tx, callId: string) {
  await (await queueForSend())?.send(RECORDING_DELETE, { callId }, { db: fromDrizzle(tx, sql), singletonKey: callId })
}

/** Queues the pushes about a call in the caller's transaction. Without a queue (tests) nothing is sent. */
export async function queueCallPush(tx: Tx, callId: string, kind: PushKind) {
  await (await queueForSend())?.send(CALL_PUSH, { callId, kind }, { db: fromDrizzle(tx, sql) })
}

/** Queues the assignee's notification in call.assign's transaction; sent after ASSIGNED_DELAY_SECONDS if it still stands. */
export async function queueAssignNotification(tx: Tx, eventId: string) {
  await (await queueForSend())?.send(
    CALL_ASSIGNED,
    { eventId },
    { db: fromDrizzle(tx, sql), startAfter: ASSIGNED_DELAY_SECONDS },
  )
}

/** Queues the charge of a recharge attempt in the transaction that decided it: it runs only if that commits. */
export async function queueRecharge(tx: Tx, rechargeId: string) {
  // Queued once per attempt; a second run of the same attempt only meets Stripe's idempotency keys.
  await (await queueForSend())?.send(BILLING_RECHARGE, { rechargeId }, { db: fromDrizzle(tx, sql) })
}

/** Queues a billing email in the transaction that made its occasion (a `billing_alerts` row, a posted entry). */
export async function queueBillingAlert(tx: Tx, alert: BillingAlertJob, options: { startAfterSeconds?: number } = {}) {
  await (await queueForSend())?.send(BILLING_ALERT, alert, {
    db: fromDrizzle(tx, sql),
    ...(options.startAfterSeconds ? { startAfter: options.startAfterSeconds } : {}),
  })
}

/** Queues a spending-cap email in the caller's transaction. Without a queue (tests) nothing is sent. */
export async function queueSpendingCapAlert(tx: Tx, alert: SpendingAlert) {
  await (await queueForSend())?.send(SPENDING_CAP_ALERT, alert, { db: fromDrizzle(tx, sql) })
}

/**
 * The seat sync queue and its dead-letter queue (security review of #1115, L-2). `retries` only for tests (backoff
 * over minutes otherwise).
 */
export async function createSeatSyncQueues(instance: PgBoss, retries = PARTNER_SEAT_SYNC_RETRIES) {
  await instance.createQueue(PARTNER_SEAT_SYNC_FAILED, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  const seatSync = {
    retryLimit: retries,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: PARTNER_SEAT_SYNC_EXPIRE_SECONDS,
    deadLetter: PARTNER_SEAT_SYNC_FAILED,
  }
  await instance.createQueue(PARTNER_SEAT_SYNC, seatSync)
  // An install that made the queue before it had a dead-letter queue gets it too (createQueue keeps what exists).
  await instance.updateQueue(PARTNER_SEAT_SYNC, seatSync)
}

/**
 * Queues a partner bill's seat sync in the caller's transaction (partner-billing.ts seatsFollow). False without a
 * queue (tests, scripts): the caller runs it after the commit then.
 */
export async function queueSeatSync(tx: Tx, job: SeatSyncJob): Promise<boolean> {
  const queue = await queueForSend()
  if (!queue) return false
  await queue.send(PARTNER_SEAT_SYNC, job, { db: fromDrizzle(tx, sql) })
  return true
}

/**
 * Queues the first check of a partner address in the caller's transaction (partner-domain.ts add), one per address.
 * Without a queue (tests) nothing runs; the scheduled check finds it.
 */
export async function queueDomainCheck(tx: Tx, domainId: string) {
  await (await queueForSend())?.send(
    PARTNER_DOMAIN_CHECK,
    { domainId },
    { db: fromDrizzle(tx, sql), singletonKey: domainId },
  )
}

/** Queues the language model's check of a brand revision in partnerBrand.set's transaction. Without a queue (tests) none. */
export async function queuePartnerBrandReview(tx: Tx, partnerId: string, revision: number) {
  await (await queueForSend())?.send(
    PARTNER_BRAND_REVIEW,
    { partnerId, revision },
    { db: fromDrizzle(tx, sql), singletonKey: `${partnerId}:${revision}` },
  )
}

/** Queues a usage-limit email in the caller's transaction. Without a queue (tests) nothing is sent. */
export async function queueUsageLimitAlert(tx: Tx, alert: UsageLimitAlert) {
  await (await queueForSend())?.send(USAGE_LIMIT_ALERT, alert, { db: fromDrizzle(tx, sql) })
}

/** Queues the caller's confirmation email in the booking's transaction. Without a queue (tests) nothing is sent. */
export async function queueBookingConfirmation(tx: Tx, bookingId: string) {
  await (await queueForSend())?.send(BOOKING_CONFIRM, { bookingId }, { db: fromDrizzle(tx, sql) })
}

/** Queues the evaluation of a finished call, in the caller's transaction (like the notification). */
export async function queueCallEvaluation(tx: Tx, callId: string) {
  await (await queueForSend())?.send(
    CALL_EVALUATE,
    { callId },
    { db: fromDrizzle(tx, sql), singletonKey: callId, singletonSeconds: 60 },
  )
}

/** Queues a support mail analysis in mail.analyze's transaction. Without a queue (tests) nothing runs. */
export async function queueMailAnalysis(tx: Tx, analysisId: string) {
  await (await queueForSend())?.send(
    MAIL_ANALYZE,
    { analysisId },
    { db: fromDrizzle(tx, sql), singletonKey: analysisId },
  )
}

/** Queues the after-call transcription of a call in call.setRecording's transaction: it runs once the recording is reported. */
export async function queueCallTranscript(tx: Tx, callId: string) {
  await (await queueForSend())?.send(
    CALL_TRANSCRIBE,
    { callId },
    { db: fromDrizzle(tx, sql), singletonKey: callId, singletonSeconds: 60 },
  )
}

/** Queues the release of a held call's news `afterSec` later, in call.finish's transaction (call-news.ts). */
export async function queueCallRelease(tx: Tx, callId: string, afterSec: number) {
  await (await queueForSend())?.send(
    CALL_RELEASE,
    { callId },
    { db: fromDrizzle(tx, sql), singletonKey: callId, startAfter: afterSec },
  )
}

/** Queues one webhook delivery in the transaction that caused it, `afterSec` later. Without a queue (tests) it stays pending. */
export async function queueWebhookDelivery(tx: Tx, deliveryId: string, afterSec = 0) {
  await (await queueForSend())?.send(
    WEBHOOK_DELIVER,
    { deliveryId },
    { db: fromDrizzle(tx, sql), ...(afterSec ? { startAfter: afterSec } : {}) },
  )
}

/** Queues one push of a finished call to a connected app, in the transaction that finished the call. */
export async function queueAppPush(tx: Tx, pushId: string, afterSec = 0) {
  await (await queueForSend())?.send(
    APP_PUSH,
    { pushId },
    { db: fromDrizzle(tx, sql), ...(afterSec ? { startAfter: afterSec } : {}) },
  )
}

/** Queues the deletion of a cloned voice at its provider, in the transaction that stopped using it. */
export async function queueVoiceDeletion(tx: Tx, provider: string, voiceId: string) {
  await (await queueForSend())?.send(VOICE_DELETE, { provider, voiceId }, { db: fromDrizzle(tx, sql) })
}

/** Queues a forwarding check in the transaction that started it: it dials only once the check is committed. */
export async function queueForwardingCheck(tx: Tx, checkId: string) {
  await (await queueForSend())?.send(FORWARDING_CHECK, { checkId }, { db: fromDrizzle(tx, sql) })
}

/**
 * One member's "your workspace was deleted" email: the address and what it says (already email-safe), and the brand
 * of the workspace's emails, read before the workspace went (a white-label partner's, partner-brand.ts).
 */
export type WorkspaceDeletedJob = WorkspaceDeletedEmail & { to: string; brand?: EmailBrand | null }

/**
 * Queues the emails about a deleted workspace in the delete's transaction: they go only if it commits, and outlive
 * the workspace (their data names no workspace, so dropping its queued jobs leaves them). Without a queue (tests)
 * nothing is sent.
 */
export async function queueWorkspaceDeletedEmails(
  tx: Tx,
  emails: WorkspaceDeletedJob[],
  brand: EmailBrand | null = null,
) {
  if (emails.length)
    await (await queueForSend())?.insert(
      WORKSPACE_DELETED_EMAIL,
      emails.map(data => ({ data: { ...data, brand } })),
      { db: fromDrizzle(tx, sql) },
    )
}
