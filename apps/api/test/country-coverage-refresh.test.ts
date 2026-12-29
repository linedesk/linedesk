// The nightly refresh of the carrier data (country-coverage-refresh.ts): stored rows are read back and put in use,
// a broken carrier answer stores nothing, and GET /v1/countries shows the prices in use.
import { coverageOf, numberMonthlyCents, setLiveCoverage } from '@linedesk/actions'
import { instance_settings } from '@linedesk/db'
import { like } from 'drizzle-orm'
import { afterEach, describe, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { currentRows } from '../src/country-coverage-build.ts'
import { countryPricesProposedAlert } from '../src/emails/country-prices.ts'
import {
  COUNTRY_COVERAGE_KEY,
  CoverageRefreshRefused,
  coverageChanges,
  decideProposal,
  PENDING_KEY,
  pendingProposal,
  loadCountryCoverage,
  readStoredCoverage,
  refreshCountryCoverage,
  storeCountryCoverage,
} from '../src/country-coverage-refresh.ts'
import { db } from '../src/db.ts'

const clear = async () => {
  await db.delete(instance_settings).where(like(instance_settings.key, `${COUNTRY_COVERAGE_KEY}%`))
  setLiveCoverage(null)
}
afterEach(clear)

/** The built-in rows with the US number at $1.50 a month. */
const dearerUs = () => {
  const rows = currentRows()
  const us = rows.US
  if (!us || us.tier === 'foreign') throw new Error('the built-in data sells US numbers')
  return { ...rows, US: { ...us, monthlyCents: 150 } }
}

describe('country coverage refresh', () => {
  test('stored rows are used after a reload, also in a process that did not store them', async () => {
    const builtIn = numberMonthlyCents('US')
    await storeCountryCoverage(dearerUs(), '2026-12-05T03:43:00.000Z')
    expect(numberMonthlyCents('US')).toBe(150)
    setLiveCoverage(null)
    expect(numberMonthlyCents('US')).toBe(builtIn)
    await loadCountryCoverage()
    expect(numberMonthlyCents('US')).toBe(150)
    expect((await readStoredCoverage())?.readAt).toBe('2026-12-05T03:43:00.000Z')
  })

  test('a row that does not parse is ignored: the built-in data stays', async () => {
    await db.insert(instance_settings).values({ key: COUNTRY_COVERAGE_KEY, value: '{"readAt":"x","rows":{"US":{}}}' })
    expect(await readStoredCoverage()).toBeNull()
    await loadCountryCoverage()
    expect(coverageOf('US').tier).toBe('instant')
  })

  test('a carrier answer with almost no countries stores nothing', async () => {
    const get = async (path: string) => {
      if (path.startsWith('pricing/cost_codes')) return { cost_codes: {} }
      if (path === 'country_coverage') return { data: {} }
      throw new Error(`unexpected ${path}`)
    }
    await expect(refreshCountryCoverage({ get })).rejects.toBeInstanceOf(CoverageRefreshRefused)
    expect(await readStoredCoverage()).toBeNull()
  })

  test('a proposal changes nothing until an admin approves the one they saw', async () => {
    const builtIn = numberMonthlyCents('US')
    const readAt = '2026-12-05T03:43:00.000Z'
    await db.insert(instance_settings).values({ key: PENDING_KEY, value: JSON.stringify({ readAt, rows: dearerUs() }) })
    expect(numberMonthlyCents('US')).toBe(builtIn)
    const proposal = await pendingProposal()
    expect(proposal?.changes.map(c => c.country)).toEqual(['US'])
    expect(await db.transaction(tx => decideProposal(tx, '2026-12-06T03:43:00.000Z', true, 'admin'))).toBe(false)
    expect(numberMonthlyCents('US')).toBe(builtIn)
    expect(await db.transaction(tx => decideProposal(tx, readAt, true, 'admin'))).toBe(true)
    expect(numberMonthlyCents('US')).toBe(150)
    expect(await pendingProposal()).toBeNull()
    expect((await readStoredCoverage())?.readAt).toBe(readAt)
  })

  test('a discarded proposal keeps the prices in use', async () => {
    const builtIn = numberMonthlyCents('US')
    const readAt = '2026-12-05T03:43:00.000Z'
    await db.insert(instance_settings).values({ key: PENDING_KEY, value: JSON.stringify({ readAt, rows: dearerUs() }) })
    expect(await db.transaction(tx => decideProposal(tx, readAt, false, 'admin'))).toBe(true)
    expect(numberMonthlyCents('US')).toBe(builtIn)
    expect(await pendingProposal()).toBeNull()
    expect(await readStoredCoverage()).toBeNull()
  })

  test('only price changes wait for an admin: stock and requirements go into use by themselves', async () => {
    const builtIn = currentRows()
    const us = builtIn.US
    if (!us || us.tier === 'foreign') throw new Error('the built-in data sells US numbers')
    const details = { ...builtIn, US: { ...us, inStockAtRead: !us.inStockAtRead, requirements: us.requirements + 1 } }
    expect(coverageChanges(builtIn, details)).toEqual([])
    const readAt = '2026-12-05T03:43:00.000Z'
    // A proposal with no price change (made before only prices counted) is nothing to decide.
    await db.insert(instance_settings).values({ key: PENDING_KEY, value: JSON.stringify({ readAt, rows: details }) })
    expect(await pendingProposal()).toBeNull()
  })

  test('a changed price of another number type of the country counts', () => {
    const rows = currentRows()
    const code = Object.keys(rows).find(c => {
      const r = rows[c]
      return (
        r && r.tier !== 'foreign' && r.monthlyCents !== null && r.inboundMilliCentsPerMin !== null && r.others?.length
      )
    })
    const row = code ? rows[code] : undefined
    if (!code || !row || row.tier === 'foreign' || !row.others?.length) throw new Error('the built-in data has others')
    const [first, ...rest] = row.others
    const dearer = {
      ...rows,
      [code]: { ...row, others: [{ ...first!, monthlyCents: first!.monthlyCents + 100 }, ...rest] },
    }
    expect(coverageChanges(rows, dearer).map(c => c.country)).toEqual([code])
  })

  test('the email lists the changed countries with the prices before and after', () => {
    const changes = coverageChanges(currentRows(), dearerUs())
    const alert = countryPricesProposedAlert(changes, '2026-12-05T03:43:00.000Z', 1000)('en')
    expect(alert.subject).toBe('Carrier prices changed in 1 country: approve?')
    const list = alert.blocks.find(b => b.kind === 'list')
    expect(list?.kind === 'list' && list.items[0]).toMatch(
      /^United States: local \$[\d.]+, no surcharge → local \$1\.50, no surcharge$/,
    )
  })

  test('GET /v1/countries: public, from any origin, at the prices in use', async () => {
    await storeCountryCoverage(dearerUs(), '2026-12-05T03:43:00.000Z')
    const res = await app.request('/v1/countries')
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const body = (await res.json()) as {
      readAt: string
      includedNumberMaxCents: number
      countries: { country: string; monthlyCents: number | null; tier: string; signup: string }[]
    }
    expect(body.readAt).toBe('2026-12-05T03:43:00.000Z')
    expect(body.includedNumberMaxCents).toBeGreaterThan(0)
    expect(body.countries.find(c => c.country === 'US')).toMatchObject({ monthlyCents: 150, tier: 'instant' })
    expect(body.countries.some(c => c.country === 'RU')).toBe(false)
  })
})
