// An installed build (E2E_APP: the app's executable), started as a person would, with the debugging port only so the
// test can look in: the sign-in page, a password sign-in (E2E_EMAIL, E2E_PASSWORD; skipped without them), the inbox,
// and a call's notification. Screenshots in E2E_SHOTS: the window's content (`*.png`)
// and the whole screen with the system's own window frame and notification (`*-screen.png`, macOS and Windows).
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, expect, type Page, test } from '@playwright/test'

const exe = process.env.E2E_APP ?? ''
const shots = process.env.E2E_SHOTS ?? join(import.meta.dirname, 'shots')
mkdirSync(shots, { recursive: true })

/** The whole screen, with the system's window frame and notifications. */
function screen(name: string) {
  const file = join(shots, `${name}-screen.png`)
  try {
    if (process.platform === 'darwin') execFileSync('screencapture', ['-x', file])
    else if (process.platform === 'win32')
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}')`,
      ])
  } catch (e) {
    console.warn(`no screen capture: ${e instanceof Error ? e.message : e}`)
  }
}

/** A free port for the app's debugging endpoint (a fixed one may belong to another browser on the machine). */
const freePort = () =>
  new Promise<number>(resolve => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })

let app: ChildProcess | undefined
test.afterAll(() => app?.kill())

test('installed app: sign-in page, inbox, notification', async () => {
  test.setTimeout(300_000)
  test.skip(!exe, 'E2E_APP is not set')
  const port = await freePort()
  app = spawn(exe, [`--remote-debugging-port=${port}`], { stdio: 'inherit', env: process.env })
  let browser = null
  for (let i = 0; i < 60 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null)
    if (!browser) await new Promise(r => setTimeout(r, 1000))
  }
  if (!browser) throw new Error('the app did not start')
  const context = browser.contexts()[0]!
  const page: Page = context.pages()[0] ?? (await context.waitForEvent('page'))
  console.log('step: connected')
  await expect(page.getByRole('heading', { name: /Sign in to/ })).toBeVisible({ timeout: 60_000 })
  const bridge = await page.evaluate(() => (window as { linedeskDesktop?: { platform: string } }).linedeskDesktop)
  expect(bridge?.platform).toBe(process.platform === 'darwin' ? 'mac' : 'windows')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: join(shots, '1-sign-in.png') })
  screen('1-sign-in')

  console.log('step: sign-in page')
  const email = process.env.E2E_EMAIL
  const password = process.env.E2E_PASSWORD
  if (email && password) {
    // The password sign-in of the page itself, as its form sends it.
    const ok = await page.evaluate(
      async ({ email, password }) =>
        (
          await fetch('/api/auth/sign-in/email', {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
          })
        ).ok,
      { email, password },
    )
    expect(ok).toBe(true)
    await page.reload()
    // The demo account's workspace ("App Review Demo (do not delete)" on Linedesk Cloud) must hold sample calls; when
    // it was deleted or emptied, say so instead of a bare timeout.
    await expect(
      page.locator('[data-call-id]').first(),
      'no call in the inbox: is the demo workspace of E2E_EMAIL still there and filled with sample calls?',
    ).toBeVisible({ timeout: 60_000 })
    await page.waitForTimeout(2000)
    await page.screenshot({ path: join(shots, '2-inbox.png') })
    screen('2-inbox')
    // The install set itself up: the app opens at login from its first start, and says so in User settings.
    const atLogin = await page.evaluate(() =>
      (window as { linedeskDesktop?: { getOpenAtLogin(): Promise<boolean | null> } }).linedeskDesktop?.getOpenAtLogin(),
    )
    console.log(`open at login: ${atLogin}`)
    if (process.platform === 'win32') expect(atLogin).toBe(true)
    await page.evaluate(() => {
      window.location.hash = '#account/profile'
    })
    await expect(page.getByText('Notifications on this device')).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(shots, '3-settings.png') })
    screen('3-settings')
  }

  console.log('step: inbox')
  // A notification as the web app sends it for an urgent call (a shipped app shows none while its window is in front;
  // the test build does, for this screenshot).
  await page.evaluate(() =>
    (window as { linedeskDesktop?: { notify: (n: object) => void } }).linedeskDesktop?.notify({
      id: 'e2e-urgent',
      title: 'Urgent: Burst pipe under the kitchen sink',
      body: 'Sarah Whitfield · Water is coming through the ceiling below the kitchen.',
      urgent: true,
    }),
  )
  console.log('step: notified')
  await page.waitForTimeout(4000)
  screen('4-notification')
  await browser.close()
})
