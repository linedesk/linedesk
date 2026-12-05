// The carrier's countries and prices as the server has them now (GET /v1/countries/coverage, refreshed every night on
// the server), put into the shared coverage module, so the sign-up and phone step show the prices the server charges,
// not those of the release this app was built with. Until it answers (or when it fails) the built-in data counts.
import { type CountryCoverageRow, setLiveCoverage } from '@linedesk/actions'

export async function loadLiveCoverage(doFetch: typeof fetch = fetch): Promise<void> {
  try {
    const res = await doFetch('/v1/countries/coverage')
    if (!res.ok) return
    const body = (await res.json()) as { readAt?: unknown; rows?: unknown }
    if (!body.rows || typeof body.rows !== 'object' || typeof body.readAt !== 'string') return
    setLiveCoverage(body.rows as Record<string, CountryCoverageRow>, body.readAt)
  } catch {
    // Offline or an older server: the built-in data stays.
  }
}
