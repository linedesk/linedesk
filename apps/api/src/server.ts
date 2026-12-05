import { serve } from '@hono/node-server'
import type { Server } from 'node:http'
import { initErrorReporting } from './error-reporting.ts'
import { agentPublicEntryProblem, agentTokenProblem } from '@linedesk/actions'
import { authSecretProblem } from './auth-secret.ts'
import { db } from './db.ts'
import { configureKeepAlive } from './keep-alive.ts'
import { emailProviderInUse, loadInstanceEnv, watchInstanceEnv } from './instance-env.ts'

// Sentry, when SENTRY_DSN is set (error-reporting.ts). Before the rest of the startup; the static imports above run first.
initErrorReporting('api')

// docker/api-entrypoint.sh checks the sign-in secret too; a start without it must not run with a weak one (tests set
// their own).
const authSecretRefused =
  process.env.NODE_ENV !== 'test' &&
  authSecretProblem(process.env, { production: process.env.NODE_ENV === 'production' })
if (authSecretRefused) {
  console.error(authSecretRefused)
  process.exit(1)
}

// Sign-in providers and SMTP stored in the admin area, before the modules that read them load (instance-env.ts).
await loadInstanceEnv(db).catch(error => console.error('could not load the sign-in and email settings:', error))
watchInstanceEnv(db)
// The product name and logo an admin set (branding.ts), before the first email or page.
const { refreshBranding, watchBranding } = await import('./branding.ts')
await refreshBranding(db).catch(error => console.error('could not load the branding:', error))
watchBranding(db)
// A fresh install: the setup code for the first admin goes to the log (setup.ts).
await (await import('./setup.ts'))
  .issueSetupCode(db)
  .catch(error => console.error('could not make a setup code:', error))
const { passkeysOffWarning, secondFactorOffWarning } = await import('./admin-second-factor.ts')
// Instance admins without a passkey: Server admin needs one, so each gets an enrolment code in the log (admin-passkey-codes.ts).
await (await import('./admin-passkey-codes.ts'))
  .printMissingAdminEnrolments()
  .catch(error => console.error('could not issue passkey enrolment codes:', error))
// The billing ledger's triggers (ledger-guards.ts): billing refuses to run without them.
await (await import('./ledger-guards.ts'))
  .checkLedgerGuards(db)
  .catch(error => console.error('could not check the ledger guards:', error))
// White-label partners' own addresses (request-host.ts, S5): loaded now and every 30 s.
const { watchHosts } = await import('./request-host.ts')
watchHosts()
// The carrier's countries and prices as the nightly refresh stored them (country-coverage-refresh.ts): now and every 10 min.
;(await import('./country-coverage-refresh.ts')).watchCountryCoverage()
const { app } = await import('./app.ts')
// Every email's result goes into the provider failure record (provider-failures.ts).
const { watchEmailFailures } = await import('./provider-failures.ts')
watchEmailFailures(emailProviderInUse)
const { startJobs, stopJobs } = await import('./jobs.ts')
const { startOrphanRecordingSweep } = await import('./orphan-recordings.ts')
const { startStaleCallSweep } = await import('./stale-calls.ts')

// A short or placeholder agent token could be guessed: refuse to start (docker/api-entrypoint.sh turns the placeholders off first).
const agentToken = process.env.AGENT_API_TOKEN
const agentTokenRefused =
  agentToken && agentTokenProblem(agentToken, { production: process.env.NODE_ENV === 'production' })
if (agentTokenRefused) {
  console.error(agentTokenRefused)
  process.exit(1)
}

// AGENT_PUBLIC_ENTRY=on (the agent over the public site, docs/self-hosting.md) only with a strong agent token.
const publicEntryRefused = agentPublicEntryProblem(process.env)
if (publicEntryRefused) {
  console.error(publicEntryRefused)
  process.exit(1)
}
if (process.env.AGENT_PUBLIC_ENTRY === 'on')
  console.warn(
    'AGENT_PUBLIC_ENTRY is on: the voice agent token is accepted on the public site (HTTPS only). Keep AGENT_API_TOKEN secret; anyone with it can read the provider keys.',
  )

const port = Number(process.env.PORT ?? 3000)
// Unset: every interface. The all-in-one image (docker/app-entrypoint.sh) sets 127.0.0.1, so only its Caddy reaches the API.
const hostname = process.env.API_LISTEN_HOST || undefined
const offWarning = secondFactorOffWarning() ?? passkeysOffWarning()
if (offWarning) console.warn(offWarning)
const signUpWarning = (await import('./auth-methods.ts')).signUpSettingRemovedWarning()
if (signUpWarning) console.warn(signUpWarning)
const workspaceLimitWarning = (await import('./workspace-creation.ts')).workspaceLimitRemovedWarning()
if (workspaceLimitWarning) console.warn(workspaceLimitWarning)
// Live calls whose agent went away are ended after a while (stale-calls.ts).
startStaleCallSweep(db)
// Recording files the agent never reported are linked to their calls (orphan-recordings.ts).
startOrphanRecordingSweep(db)

const server = serve({ fetch: app.fetch, port, ...(hostname ? { hostname } : {}) }, () =>
  console.log(`api on http://${hostname ?? 'localhost'}:${port}`),
) as Server
// Idle connections stay open longer than the proxy keeps them, so it never sends a request on one the API just closed
// (keep-alive.ts).
const { stopKeepingAlive } = configureKeepAlive(server)

// Jobs failing to start must not take the API down: reads keep working and the start is tried again (after 5 s, then
// up to a minute apart). Until it runs, an action that must queue a job fails and is tried again (jobs.ts queueForSend).
let stopping = false
async function startJobsUntilRunning() {
  for (let attempt = 0; !stopping; attempt++) {
    try {
      await startJobs()
      if (attempt) console.log(`jobs started on try ${attempt + 1}`)
      return
    } catch (error) {
      console.error('ALERT jobs could not start, trying again:', error)
      await new Promise(resolve => setTimeout(resolve, Math.min(60_000, 5000 * 2 ** attempt)).unref())
    }
  }
}
void startJobsUntilRunning()
// Read sync without Electric: the index each poll reads by, built concurrently in the background (poll-sync.ts).
{
  const { ensurePollIndexes, pollDbPool, readSyncMode } = await import('./poll-sync.ts')
  if (readSyncMode() === 'poll')
    void ensurePollIndexes(pollDbPool()).catch(error =>
      console.error(`read sync (poll): could not build the poll indexes (polls work, but read more): ${error}`),
    )
}
// Linedesk's Telnyx voice profiles get the allowed countries and the spend limits again (outbound-policy.ts), so an
// update brings older profiles to them. In the background, never blocking the start: it retries with backoff, logs
// ALERT lines and records unconfirmed profiles for Server admin › Features; it never throws.
void (await import('./outbound-policy.ts')).syncTelnyxProfiles()
// LiveKit's inbound trunk takes calls to exactly the connected numbers: written now and every few minutes, so a
// write after a number change that failed is put right (inbound-trunk.ts). Logs and never throws.
void (await import('./inbound-trunk.ts')).startInboundTrunkSync()

// Stop on SIGTERM/SIGINT (as PID 1 in a container Node would ignore them): finish open requests,
// but don't wait for long-lived sync streams. Their connections close after their response, so the proxy sends the
// next request to the new container.
function shutdown() {
  stopping = true
  void stopJobs().catch(() => {})
  server.close(() => process.exit(0))
  stopKeepingAlive()
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
