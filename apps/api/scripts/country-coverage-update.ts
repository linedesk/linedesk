// Rebuilds packages/actions/src/country-coverage.data.ts from the carrier's (Telnyx's) country coverage, number
// requirements and list prices (the tiers: the comment at the top of packages/actions/src/country-coverage.ts).
//   pnpm country-coverage:update [--dry-run]       (needs TELNYX_API_KEY; a read-only key is enough)
// The weekly workflow .github/workflows/country-coverage.yml runs it and opens a PR into master-dev when the data changed.
//
// The building itself: apps/api/src/country-coverage-build.ts (the install refreshes the same data every night).
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {
  buildCoverage,
  changes,
  currentRows,
  pricingFromCostCodes,
  renderDataFile,
  shrinkProblem,
  summary,
  telnyxGet,
} from '../src/country-coverage-build.ts'

export * from '../src/country-coverage-build.ts'

const DATA = new URL('../../../packages/actions/src/country-coverage.data.ts', import.meta.url)

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const key = process.env.TELNYX_API_KEY?.trim()
  if (!key) throw new Error('TELNYX_API_KEY is not set')
  const before = currentRows()
  const get = telnyxGet(key)
  const after = await buildCoverage(get, pricingFromCostCodes(await get('pricing/cost_codes?currency=USD')))
  const text = summary(before, after)
  console.log(text)
  if (process.env.COUNTRY_COVERAGE_SUMMARY) writeFileSync(process.env.COUNTRY_COVERAGE_SUMMARY, `${text}\n`)
  const problem = shrinkProblem(before, after)
  if (problem) throw new Error(`Not written: ${problem}. Check the carrier's answers before trusting them.`)
  if (dryRun) return console.log('Dry run: nothing written.')
  if (!changes(before, after).length) return console.log('Nothing to write.')
  writeFileSync(DATA, renderDataFile(after, new Date().toISOString().slice(0, 10)))
  console.log(`Wrote ${DATA.pathname}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`country-coverage-update: ${(error as Error).message}`)
    process.exit(1)
  })
}
