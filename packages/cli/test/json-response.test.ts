import { afterEach, expect, it, vi } from 'vitest'
import { main } from '../src/index.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it.each([
  [200, '<html>Maintenance</html>', 1, '', 'expected JSON'],
  [200, 'null', 0, 'null', ''],
  [204, null, 0, 'null', ''],
  [503, '<html>Maintenance</html>', 1, '', '503'],
  [403, '{"error":"access denied"}', 1, '', 'access denied'],
] as const)('handles HTTP %i with body %s', async (status, body, code, output, diagnostic) => {
  vi.stubEnv('LINEDESK_URL', 'https://example.org')
  vi.stubEnv('LINEDESK_API_KEY', 'ldp_test')
  vi.stubGlobal('fetch', async () => new Response(body, { status }))
  const out = vi.fn()
  const err = vi.fn()
  expect(await main(['whoami'], { out, err })).toBe(code)
  if (code === 0) {
    expect(out).toHaveBeenCalledWith(output)
    expect(err).not.toHaveBeenCalled()
  } else {
    expect(out).not.toHaveBeenCalled()
    expect(err).toHaveBeenCalledWith(expect.stringContaining(diagnostic))
  }
})
