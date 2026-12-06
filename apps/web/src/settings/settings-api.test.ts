import { afterEach, describe, expect, test, vi } from 'vitest'
import { readAction } from './settings-api.ts'

type ReadError = Error & { status?: number; code?: string }

async function catchReadError(promise: Promise<unknown>): Promise<ReadError> {
  try {
    await promise
  } catch (err) {
    return err as ReadError
  }
  throw new Error('Expected readAction to reject')
}

describe('readAction', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('returns data when the action succeeds', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { total: 12 } }), { status: 200 })),
    )
    await expect(readAction<{ total: number }>('insights.get', { period: '7d' })).resolves.toEqual({ total: 12 })
  })

  test('throws the server error text with status and code when the server provides one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: false, error: 'Insights unavailable', code: 'RATE_LIMITED' }), {
            status: 429,
          }),
      ),
    )
    const err = await catchReadError(readAction('insights.get'))
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('Insights unavailable')
    expect(err.status).toBe(429)
    expect(err.code).toBe('RATE_LIMITED')
  })

  test('throws neutral load text with status when the server returns no error text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Bad Gateway', { status: 502 })),
    )
    const err = await catchReadError(readAction('insights.get'))
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("Can't reach the server. Check your connection and try again.")
    expect(err.message).not.toContain('settings')
    expect(err.status).toBe(502)
    expect(err.code).toBeUndefined()
  })

  test('throws neutral load text without status on network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
    const err = await catchReadError(readAction('onboarding.goLiveChecklist'))
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("Can't reach the server. Check your connection and try again.")
    expect(err.message).not.toContain('settings')
    expect(err.status).toBeUndefined()
    expect(err.code).toBeUndefined()
  })
})
