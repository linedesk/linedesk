import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { categoryEnv, providerNames, providers } from '@linedesk/actions'
import { configDefaults, defineConfig } from 'vitest/config'
import { isReachable, runDatabaseUrl, testDatabaseBaseUrl } from './test/test-database.ts'

const envFile = new URL('../../.env', import.meta.url)
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}

/** Where this run's databases go. Without Postgres: null on a developer machine, an error in CI. */
async function testDatabaseBase(): Promise<string | null> {
  const base = testDatabaseBaseUrl({ ...fileEnv, ...process.env })
  if (base && (await isReachable(base))) return base
  const problem = base ? `no Postgres at ${new URL(base).host}` : 'DATABASE_URL is not set'
  if (process.env.CI) throw new Error(`The API tests need Postgres: ${problem}`)
  console.warn(
    `\nSkipping the API integration tests and the unit tests that load the database: ${problem} (run \`scripts/setup.sh\`, then \`pnpm db:up\`).\n`,
  )
  return null
}

const apiRoot = dirname(fileURLToPath(import.meta.url))
const dbModule = join(apiRoot, 'src/db.ts')
// Imports that load a module when this one runs: static (not `import type`), side-effect and dynamic ones.
const relativeImports = [
  /^\s*(?:import|export)\s+(?!type\s)[\w$*{},\s]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/gm,
  /^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm,
  /\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
]
const mockedModules = /\bvi\.mock\(\s*['"](\.{1,2}\/[^'"]+)['"]/g
const paths = (file: string, source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].map(([, path = '']) => resolve(dirname(file), path))

/** Whether a module loads src/db.ts, which throws without DATABASE_URL (relative imports, followed through). */
function loadsDatabase(file: string, seen: Set<string>): boolean {
  if (seen.has(file)) return false
  if (file === dbModule) return true
  if (!existsSync(file)) return false
  seen.add(file)
  const source = readFileSync(file, 'utf8')
  return relativeImports.some(pattern => paths(file, source, pattern).some(path => loadsDatabase(path, seen)))
}

/**
 * The unit tests under src/ that still need Postgres: something they import, and do not mock, opens the database, and
 * the test does not set a DATABASE_URL of its own for a module that never queries.
 */
const srcTestsNeedingDatabase = () =>
  readdirSync(join(apiRoot, 'src'), { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith('.test.ts'))
    .map(file => join(apiRoot, 'src', file))
    .filter(file => {
      const source = readFileSync(file, 'utf8')
      return (
        !/process\.env\.DATABASE_URL\s*(\|\|)?=/.test(source) &&
        loadsDatabase(file, new Set(paths(file, source, mockedModules)))
      )
    })
    .map(file => relative(apiRoot, file))

/**
 * Files that change what is global to an install (provider keys, instance settings, instance admins, stored provider
 * test results) or count across workspaces (the admin overview). Each gets a database of its own, so tests in other
 * files, which run at the same time, never see their keys or their counts move under them, and none clears another's.
 */
const INSTANCE_WIDE_FILES = [
  // Stores the carrier data (an instance setting) that every country price reads.
  'test/country-coverage-refresh.test.ts',
  // The numbers-with-documents switch (instance_settings).
  'test/number-requests.test.ts',
  'test/admin.test.ts',
  // Counts sign-ups across workspaces and makes an instance admin (the funnel).
  'test/admin-funnel.test.ts',
  // Sets the founder email's sender (an instance setting) and sends to every workspace that signed up.
  'test/founder-email.test.ts',
  // Reads every agent setup count of the install and makes an instance admin.
  'test/agent-setup-counts.test.ts',
  'test/billing-schema.test.ts',
  'test/after-call-transcript.test.ts',
  // Stripe keys and the billing switch (provider_settings, instance_settings).
  'test/billing-settings.test.ts',
  // The once-a-day setup alert of the recharge job (instance_settings).
  'test/billing-recharge.test.ts',
  // Stripe keys and the billing switch, the Checkout setup alert to the instance admins.
  'test/billing-checkout.test.ts',
  // The billing switch and the renewal reminder setting (instance_settings).
  'test/billing-periods.test.ts',
  // The billing switch (dunning, bill ownership, port-out).
  'test/billing-lifecycle.test.ts',
  'test/authenticator.test.ts',
  'test/admin-subjects.test.ts',
  'test/workspace-delete-own.test.ts',
  // Makes server admins (workspace.delete) and mocks the billing provider.
  'test/workspace-delete-plan.test.ts',
  'test/setup-checklist.test.ts',
  // In-call SMS: the install's daily cap counts the texts of every workspace (text_messages).
  'test/texts.test.ts',
  'test/provider-failures.test.ts',
  // A refused Slack client secret is recorded as the Slack provider failing (provider_failures).
  'test/app-slack.test.ts',
  // A refused Jobber client secret is recorded as the Jobber provider failing (provider_failures).
  'test/app-jobber.test.ts',
  // Stores the Jobber client secret that signs the webhook (provider_settings).
  'test/app-jobber-webhook.test.ts',
  // Stores the Slack signing secret that signs the Events API requests (provider_settings).
  'test/app-slack-events.test.ts',
  'test/setup-mcp.test.ts',
  'test/setup-mcp-workspace.test.ts',
  // Makes a server admin, who creates the white-label partners (partner setup links).
  'test/setup-mcp-partner.test.ts',
  'test/workspace-limit-retired.test.ts',
  // Partner addresses (the host check on for the install), the S5.2 review's exploit tests.
  'test/host-sessions-review.test.ts',
  // Makes server admins and switches the passkey check (personal keys carry Server admin).
  'test/personal-keys.test.ts',
  // Makes a server admin (an OAuth key never has Server admin).
  'test/mcp-oauth.test.ts',
  // Makes a server admin (Server admin › Users shows the terms accepted last).
  'test/terms-update.test.ts',
  // Every action and key read route for each role, a server admin among them (LIN-339).
  'test/every-action.test.ts',
  // Makes an instance admin and switches billing on (instance_settings).
  'test/partner-brand.test.ts',
  'test/workspace-create-cli.test.ts',
  'test/install-setup.test.ts',
  'test/provider-health-check.test.ts',
  'test/first-admin.test.ts',
  'test/team-member-edit.test.ts',
  'test/admin-passkey-recovery.test.ts',
  'test/outbound.test.ts',
  // Turns German numbers on and off (instance_settings) and makes server admins.
  'test/number-buy.test.ts',
  // Reads every workspace's numbers and empties phone_numbers (LiveKit's inbound trunk list, inbound-trunk.ts).
  'test/inbound-trunk.test.ts',
  // Switches calendar tools on and off for the install (instance_settings).
  'test/calendar-connections.test.ts',
  'test/calendar-tools.test.ts',
  // The sync reads the upcoming bookings of every workspace, and the file empties bookings.
  'test/booking-sync.test.ts',
  // Counts public demo tokens and live demo calls across the install (demo-call.ts).
  'test/demo-call.test.ts',
  // Makes a server admin.
  'test/demo-workspace.test.ts',
  // Stripe keys and the billing switch; counts and prunes the install's Stripe events (stripe-webhook.ts).
  'test/stripe-webhook.test.ts',
  // Sets up the three stages through the environment; switches billing on (usage levels).
  'test/usage-levels.test.ts',
  // Sets up the three stages through the environment; switches billing on (the call gate, PR 4).
  'test/call-billing.test.ts',
  // Server admin › Billing: instance admins, the billing rules and self-serve settings, Stripe keys (PR 13).
  'test/billing-admin.test.ts',
  // The billing switch (Settings › Billing, PR 9).
  'test/billing-page.test.ts',
  // Opens self-serve sign-up and sets its rules and the Turnstile keys (instance_settings, provider_settings).
  'test/self-serve.test.ts',
  // Re-encrypts every stored secret of the install (rolled back, but it reads them all).
  'test/rotate-secrets-key.test.ts',
  // Makes server admins and switches billing on (white-label partners, LIN-452).
  'test/partners.test.ts',
  // The daily purges look at every workspace: deleted calls and canceled bills of other files must not be there.
  'test/data-purge.test.ts',
  // Writes white-label partner addresses: from the first one on, every request's host is checked (request-host.ts).
  'test/request-host.test.ts',
  // Sessions bound to partner addresses (host-sessions.ts): writes partner addresses too.
  'test/host-sessions.test.ts',
  // Makes a server admin, rotates every stored secret (rolled back) and reads white-label partner keys (S7).
  'test/partner-keys.test.ts',
  // Makes a server admin and sets SENDER_DOMAINS and EMAIL_FROM in process.env (S6).
  'test/partner-sender.test.ts',
  // Writes white-label partner addresses (S5 PR 5.3, brand and links by address): turns the host check on for good.
  'test/partner-host-brand.test.ts',
  // Makes a server admin, stores Cloudflare for SaaS settings and sets PARTNER_DOMAINS in process.env (S5).
  'test/partner-domain.test.ts',
  // Makes a server admin, stores a provider key and the install reference (setup reports, LIN-210).
  'test/setup-feedback.test.ts',
  // Stores a workspace's own Shopify app, sets the install's Shopify switch and makes an instance admin (LIN-719).
  'test/shopify-setup.test.ts',
  // Stores the install's Shopify app keys and its App Store listing, and makes an instance admin.
  'test/shopify-embedded.test.ts',
  // Reads every workspace's numbers and writes the install's inbound trunks (a workspace's own phone system, LIN-815).
  'test/sip-trunk.test.ts',
]

// The API tests run against a real Postgres, in databases of their own (never the dev database): one
// per instance-wide file, one for everything else. global-setup.ts creates and drops each.
export default defineConfig(async () => {
  const base = await testDatabaseBase()
  const withDatabase = (name: string, files: { include?: string[]; exclude?: string[] }) => ({
    extends: true as const,
    test: { name, ...files, env: { DATABASE_URL: base ? runDatabaseUrl(base) : '' } },
  })
  return {
    test: {
      // On a developer machine Postgres shares a small Docker VM (2 CPUs by default in Colima): more files at once
      // only queue up there and time out, and the run takes as long. CI's Postgres has room for the default.
      maxWorkers: process.env.CI ? undefined : 2,
      // The tests that start many calls at once can still pass 5 s there while other packages' tests run beside them.
      testTimeout: process.env.CI ? undefined : 15_000,
      globalSetup: './test/global-setup.ts',
      projects: base
        ? [
            withDatabase('api', { exclude: [...configDefaults.exclude, ...INSTANCE_WIDE_FILES] }),
            ...INSTANCE_WIDE_FILES.map(file =>
              withDatabase(`instance:${file.replace(/^test\/|\.test\.ts$/g, '')}`, { include: [file] }),
            ),
          ]
        : [
            {
              extends: true as const,
              test: { name: 'api', exclude: [...configDefaults.exclude, 'test/**', ...srcTestsNeedingDatabase()] },
            },
          ],
      env: {
        BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret',
        BETTER_AUTH_URL: 'http://localhost:5173',
        WEB_ORIGIN: 'http://localhost:5173',
        AGENT_API_TOKEN: 'test-agent-token-test-agent-token-0000',
        ELECTRIC_URL: 'http://electric.test',
        ELECTRIC_SECRET: 'test-electric-secret',
        // Tests must never reach a carrier, whatever .env selects.
        TELEPHONY_PROVIDER: 'dev',
        // Email sign-in by code is on, as on a real server; tests read the codes from a spy on the sender.
        EMAIL_TO_LOG: 'true',
        SMTP_URL: '',
        // A fresh key per run: provider keys are only ever stored in the run's own database.
        SECRETS_KEY: randomBytes(32).toString('base64'),
        // No admins or provider keys from the developer's .env.
        INSTANCE_ADMIN_EMAILS: '',
        // Admin tests sign in with passwords; the passkey rule for admins has its own tests that turn it on.
        ADMIN_SECOND_FACTOR: 'off',
        // Webhook tests turn private addresses on for their local receiver themselves.
        WEBHOOK_ALLOW_PRIVATE_URLS: 'false',
        // The registry's variables (packages/actions/src/admin.ts) and LiveKit's.
        ...Object.fromEntries(
          [
            ...providerNames.flatMap(name => Object.values(providers[name].fields).map(field => field.env)),
            ...Object.values(categoryEnv),
            ...['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
          ].map(name => [name, '']),
        ),
      },
    },
  }
})
