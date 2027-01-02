import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

const origin = 'https://127.0.0.1:9'

for (const [link, destination] of [
  ['linedesk://open/#call/call_demo_01', '/#call/call_demo_01'],
  ['linedesk://other/#call/untrusted', '/'],
  ['', '/'],
] as const) {
  test(`offline retry restores ${link || 'the home page'} safely`, async () => {
    const app = await electron.launch({
      args: [join(import.meta.dirname, '..'), ...(link ? [link] : [])],
      env: { ...process.env, LINEDESK_DESKTOP_SERVER: origin },
    })
    try {
      const page = await app.firstWindow()
      const retry = page.getByRole('button', { name: 'Try again' })
      await expect(retry).toBeVisible()
      expect(page.url()).not.toContain('call_demo_01')
      // Another failed attempt must not discard the original destination.
      await Promise.all([page.waitForEvent('load', { timeout: 8000 }), retry.dispatchEvent('click')])
      await expect(retry).toBeVisible()
      await page.route(`${origin}/**`, route => route.fulfill({ contentType: 'text/html', body: 'online' }))
      await retry.dispatchEvent('click')
      await expect(page).toHaveURL(origin + destination)
    } finally {
      await app.close()
    }
  })
}
