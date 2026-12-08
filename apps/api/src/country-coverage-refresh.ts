// The nightly refresh of the carrier data (Janik, 2026-12-04: prices follow the carrier every night, not only with a
// release). Reads Telnyx's coverage, requirements, stock and price list with the install's own Telnyx key
// (country-coverage-build.ts, the same code as the generator script), checks the result against what is in use, and
// never puts a change in use by itself (Janik, 2026-12-04: prices customers pay must not change overnight without
// anyone noticing). A change is kept as a proposal (`country_coverage.pending`) and the instance admins get an email
// with every changed country, biggest moves first; an admin approves or discards it in Server admin › Sign-up &
// access › Countries (countryPrices.decide). Only an approved proposal becomes `country_coverage`, which every API
// process loads at start and every few minutes (watchCountryCoverage) into the coverage module (setLiveCoverage):
// the sign-up, the phone step, billing and the public GET /v1/countries read it. Without a row the file generated
// into the code counts.
//
// Only what a business pays counts as a change (coverageCharges: the monthly price and inbound surcharge of every
// number type it can order; Janik, 2026-12-08): a night that finds only other differences (stock, requirements, the
// carrier's upfront price, which type is the country's own at the same prices) puts the new data in use by itself.
// A proposal is replaced when the next night reads other prices, and dropped when the carrier goes back to the prices
// in use. A discarded proposal is remembered by its prices' fingerprint, so the same prices are not proposed (or
// emailed) again; different prices are. When the carrier's answers fail, or the result shrinks much (shrinkProblem: a broken
// answer is far likelier than the carrier leaving a fifth of its countries), nothing is proposed and the admins get
// an email.
import {
  changedChargeTypes,
  type CountryCoverageRow,
  COVERAGE_NUMBER_TYPES,
  coverageCharges,
  COVERAGE_TIERS,
  coverageReadAt,
  INBOUND_INCLUDED_MILLICENTS_PER_MIN,
  setLiveCoverage,
} from '@linedesk/actions'
import { type Db, instance_settings, type Tx } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { alertInstanceAdmins } from './admin-alerts.ts'
import {
  buildCoverage,
  currentRows,
  type Get,
  pricingFromCostCodes,
  shrinkProblem,
  summary,
  telnyxGet,
} from './country-coverage-build.ts'
import { db } from './db.ts'
import type { EmailSender } from './email.ts'
import { countryPricesFailedAlert, countryPricesProposedAlert } from './emails/country-prices.ts'
import { resolveProvider } from './provider-settings.ts'

export const COUNTRY_COVERAGE_KEY = 'country_coverage'
export const PENDING_KEY = 'country_coverage.pending'
const DISCARDED_KEY = 'country_coverage.discarded'
/** How often an API process reads the stored row again (the refresh itself runs once a night). */
const RELOAD_MS = 10 * 60_000

const cents = z.number().int().nonnegative().nullable()
const rowSchema = z.discriminatedUnion('tier', [
  z.object({ tier: z.literal('foreign') }),
  z.object({
    tier: z.enum(COVERAGE_TIERS.filter(t => t !== 'foreign') as ['instant', 'documents', 'held']),
    numberType: z.enum(COVERAGE_NUMBER_TYPES),
    monthlyCents: cents,
    upfrontCents: cents,
    requirements: z.number().int().nonnegative(),
    inStockAtRead: z.boolean(),
    inboundMilliCentsPerMin: cents,
    others: z
      .array(
        z.object({
          numberType: z.enum(COVERAGE_NUMBER_TYPES),
          tier: z.enum(['instant', 'documents']),
          monthlyCents: z.number().int().nonnegative(),
          inboundMilliCentsPerMin: z.number().int().nonnegative(),
          inStockAtRead: z.boolean(),
        }),
      )
      .optional(),
  }),
])
const storedSchema = z.object({
  readAt: z.string().min(10),
  rows: z.record(z.string().regex(/^[A-Z]{2}$/), rowSchema),
})
export type StoredCoverage = z.infer<typeof storedSchema>

const readSetting = async (tx: Tx | Db, key: string) =>
  (await tx.select({ value: instance_settings.value }).from(instance_settings).where(eq(instance_settings.key, key)))[0]
    ?.value

async function writeSetting(tx: Tx | Db, key: string, value: string, by: string) {
  const at = new Date().toISOString()
  await tx
    .insert(instance_settings)
    .values({ key, value, updated_at: at, updated_by: by })
    .onConflictDoUpdate({ target: instance_settings.key, set: { value, updated_at: at, updated_by: by } })
}

const dropSetting = (tx: Tx | Db, key: string) => tx.delete(instance_settings).where(eq(instance_settings.key, key))

/** The approved data in use, or null when there is none or it does not parse (then the generated file counts). */
export async function readStoredCoverage(tx: Tx | Db = db, key = COUNTRY_COVERAGE_KEY): Promise<StoredCoverage | null> {
  const value = await readSetting(tx, key)
  if (!value) return null
  try {
    return storedSchema.parse(JSON.parse(value))
  } catch (error) {
    console.error(`ALERT stored country coverage (${key}) does not parse: ${(error as Error).message}`)
    return null
  }
}

/** Reads the stored data and puts it in use (none: the generated file). Never throws. */
export async function loadCountryCoverage(tx: Tx | Db = db): Promise<void> {
  try {
    const stored = await readStoredCoverage(tx)
    setLiveCoverage((stored?.rows as Record<string, CountryCoverageRow> | undefined) ?? null, stored?.readAt)
  } catch (error) {
    console.error('could not load the country coverage:', error)
  }
}

/** Loads the stored data now and every RELOAD_MS (API start, server.ts). */
export function watchCountryCoverage() {
  void loadCountryCoverage()
  setInterval(() => void loadCountryCoverage(), RELOAD_MS).unref()
}

export type RefreshResult =
  | { outcome: 'proposed'; changed: number; readAt: string }
  | { outcome: 'updated'; readAt: string }
  | { outcome: 'unchanged' }
  | { outcome: 'skipped'; reason: string }

/** A stable fingerprint of what businesses pay in `rows` (code and type order), to know prices seen before. */
export const fingerprintOf = (rows: Record<string, CountryCoverageRow>) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        Object.keys(rows)
          .sort()
          .map(code => {
            const charges = coverageCharges(rows[code])
            return [code, COVERAGE_NUMBER_TYPES.map(type => charges[type] ?? null)]
          }),
      ),
    )
    .digest('hex')

/** Whether any country's row differs at all (prices or only information). */
const rowsDiffer = (a: Record<string, CountryCoverageRow>, b: Record<string, CountryCoverageRow>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].some(
    code => JSON.stringify(a[code] ?? null) !== JSON.stringify(b[code] ?? null),
  )

/** One changed country of a proposal: the row in use and the proposed one (null: not in that data). */
export type CoverageChange = { country: string; before: CountryCoverageRow | null; after: CountryCoverageRow | null }

/** How much a change moves what a business pays, for the order (biggest first): sold ↔ not sold counts most. */
export function changeWeight(change: CoverageChange): number {
  const before = coverageCharges(change.before)
  const after = coverageCharges(change.after)
  const rel = (x: number, y: number) => Math.abs(y - x) / Math.max(x, 1)
  let weight = 0
  for (const type of changedChargeTypes(change.before, change.after)) {
    const a = before[type]
    const b = after[type]
    weight +=
      !a || !b
        ? 1000
        : rel(a.monthlyCents, b.monthlyCents) * 100 + Math.abs(b.surchargeMilliCents - a.surchargeMilliCents) / 10
  }
  return weight
}

/** The countries where what a business pays differs, biggest moves first, then in code order. */
export function coverageChanges(
  before: Record<string, CountryCoverageRow>,
  after: Record<string, CountryCoverageRow>,
): CoverageChange[] {
  const codes = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
  return codes
    .filter(code => changedChargeTypes(before[code], after[code]).length > 0)
    .map(code => ({ country: code, before: before[code] ?? null, after: after[code] ?? null }))
    .sort((x, y) => changeWeight(y) - changeWeight(x))
}

/** The proposal waiting for an admin, with its changes against the data in use; null when there is none. */
export async function pendingProposal(tx: Tx | Db = db) {
  const pending = await readStoredCoverage(tx, PENDING_KEY)
  if (!pending) return null
  const rows = pending.rows as Record<string, CountryCoverageRow>
  const changes = coverageChanges(currentRows(), rows)
  // Prices that no longer differ (approved meanwhile, or a proposal made before only prices counted): nothing to decide.
  return changes.length ? { readAt: pending.readAt, rows, changes } : null
}

/**
 * Reads the carrier data and proposes it when it differs from the data in use. `get`: tests pass a fake carrier;
 * without one, the install's Telnyx key is used (none set: skipped, the install sells no Telnyx numbers). Throws
 * when the carrier's answers fail or the result looks broken (the job then alerts; nothing is proposed).
 */
export async function refreshCountryCoverage(
  options: { get?: Get; now?: Date; sender?: EmailSender } = {},
): Promise<RefreshResult> {
  let get = options.get
  if (!get) {
    const key = (await resolveProvider(db, 'telnyx')).api_key?.value?.trim()
    if (!key) return { outcome: 'skipped', reason: 'no Telnyx key on this install' }
    get = telnyxGet(key)
  }
  const before = currentRows()
  const after = await buildCoverage(get, pricingFromCostCodes(await get('pricing/cost_codes?currency=USD')))
  const problem = shrinkProblem(before, after)
  if (problem) throw new CoverageRefreshRefused(problem, summary(before, after))
  const found = coverageChanges(before, after)
  const readAt = (options.now ?? new Date()).toISOString()
  if (!found.length) {
    // The prices in use hold (the carrier is back at them, or only stock, requirements and such moved): an open
    // proposal is moot, and new information goes into use without an admin.
    await dropSetting(db, PENDING_KEY)
    if (!rowsDiffer(before, after)) return { outcome: 'unchanged' }
    await storeCountryCoverage(after, readAt)
    console.log('country coverage: same prices, new carrier details put in use')
    return { outcome: 'updated', readAt }
  }
  const fingerprint = fingerprintOf(after)
  if ((await readSetting(db, DISCARDED_KEY)) === fingerprint) return { outcome: 'unchanged' }
  const pending = await readStoredCoverage(db, PENDING_KEY)
  if (pending && fingerprintOf(pending.rows as Record<string, CountryCoverageRow>) === fingerprint) {
    // The same prices as the open proposal: keep its readAt (the one an admin may be looking at), no new email.
    await writeSetting(
      db,
      PENDING_KEY,
      JSON.stringify({ readAt: pending.readAt, rows: after } satisfies StoredCoverage),
      BY,
    )
    return { outcome: 'unchanged' }
  }
  await writeSetting(db, PENDING_KEY, JSON.stringify({ readAt, rows: after } satisfies StoredCoverage), BY)
  console.log(`country coverage: proposed, ${found.length} ${found.length === 1 ? 'country' : 'countries'} changed`)
  await alertInstanceAdmins(
    countryPricesProposedAlert(found, readAt, INBOUND_INCLUDED_MILLICENTS_PER_MIN),
    options.sender,
  ).catch(error => console.error('could not email the country price proposal:', error))
  return { outcome: 'proposed', changed: found.length, readAt }
}

const BY = 'country-coverage-refresh'

/** Stores `rows` as the approved data and puts them in use in this process (other processes: within RELOAD_MS). */
export async function storeCountryCoverage(rows: Record<string, CountryCoverageRow>, readAt: string, tx: Tx | Db = db) {
  await writeSetting(tx, COUNTRY_COVERAGE_KEY, JSON.stringify({ readAt, rows } satisfies StoredCoverage), BY)
  setLiveCoverage(rows, readAt)
}

/**
 * An admin's decision on the proposal read at `readAt` (the one they looked at: a newer one is refused, so nobody
 * approves prices they did not see). Approve: the proposal becomes the data in use. Discard: it is dropped and its
 * data is not proposed again.
 */
export async function decideProposal(tx: Tx, readAt: string, approve: boolean, actorId: string): Promise<boolean> {
  const pending = await readStoredCoverage(tx, PENDING_KEY)
  if (!pending || pending.readAt !== readAt) return false
  const rows = pending.rows as Record<string, CountryCoverageRow>
  if (approve) {
    await writeSetting(tx, COUNTRY_COVERAGE_KEY, JSON.stringify(pending), actorId)
    setLiveCoverage(rows, pending.readAt)
  } else {
    await writeSetting(tx, DISCARDED_KEY, fingerprintOf(rows), actorId)
  }
  await dropSetting(tx, PENDING_KEY)
  return true
}

/** The result shrank too much against the data in use: nothing proposed. */
export class CoverageRefreshRefused extends Error {
  readonly report: string
  constructor(problem: string, report: string) {
    super(`country coverage not proposed: ${problem}`)
    this.name = 'CoverageRefreshRefused'
    this.report = report
  }
}

/** The job's body: a failure proposes nothing, logs an ALERT line and emails the instance admins. */
export async function runCountryCoverageRefresh(): Promise<RefreshResult | { outcome: 'failed'; reason: string }> {
  try {
    return await refreshCountryCoverage()
  } catch (error) {
    const reason = (error as Error).message
    console.error(`ALERT ${reason}`)
    await alertInstanceAdmins(countryPricesFailedAlert(reason, coverageReadAt())).catch(alertError =>
      console.error('could not email the country coverage alert:', alertError),
    )
    return { outcome: 'failed', reason }
  }
}
