// What a signed-in request costs the database (#404): who is calling is read on every request, and `/v1/me` on every
// load of the app, so neither may grow back to a query per provider, setting or account field.
import { workspace_settings } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { db, pool } from '../src/db.ts'
import { activeProvider, setUpProviders } from '../src/provider-settings.ts'
import { createWorkspace, request } from './helpers.ts'

afterEach(() => vi.restoreAllMocks())

/** How many statements `work` sends through the pool (transactions, on a client of their own, do not count). */
async function queriesOf(work: () => Promise<unknown>) {
  const query = vi.spyOn(pool, 'query')
  await work()
  const count = query.mock.calls.length
  query.mockRestore()
  return count
}

async function onboarded(name: string) {
  const ws = await createWorkspace(name)
  await db.update(workspace_settings).set({ onboarding_step: 'done' }).where(eq(workspace_settings.workspace_id, ws.id))
  return ws
}

describe('queries of a request', () => {
  test('/v1/me stays within its budget', async () => {
    const { owner } = await onboarded('Query Budget Plumbing')
    let status = 0
    const count = await queriesOf(async () => {
      status = (await request(owner, 'GET', '/v1/me')).status
    })
    expect(status).toBe(200)
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThanOrEqual(26)
  })

  test('finding the provider of a category takes the same few queries however many there are', async () => {
    // None is set up in these environments: every provider of the category is looked at.
    expect(await queriesOf(() => activeProvider(db, 'llm', {}))).toBe(3)
    expect(await queriesOf(() => setUpProviders(db, 'tts', {}))).toBe(2)
  })
})
