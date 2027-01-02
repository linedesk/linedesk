// Android's back button in the Linedesk app (src/native/mobile/init.ts), in Chromium with a stand-in for the native
// side of Capacitor: it keeps the page's back button listener and counts how often the app goes to the background.
// Needs the same dev stack as agent.e2e.ts; the demo user has no passkey, so the inbox shows the passkey card.
import { expect, type Page, test } from '@playwright/test'

test.use({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true })

type Shell = { back: ((e: { canGoBack: boolean }) => void)[]; minimized: number }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const shell: Shell = { back: [], minimized: 0 }
    Object.assign(window, {
      shell,
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener' }, { name: 'minimizeApp', rtype: 'promise' }] }],
        nativeCallback: (
          _plugin: string,
          _method: string,
          options: { eventName: string },
          fn: Shell['back'][number],
        ) => {
          if (options.eventName === 'backButton') shell.back.push(fn)
          return 'listener'
        },
        nativePromise: async () => {
          shell.minimized++
        },
      },
    })
  })
  await page.goto('/#calls')
  await expect(passkeyCard(page)).toBeVisible({ timeout: 30_000 })
})

const passkeyCard = (page: Page) => page.getByRole('dialog', { name: 'Add a passkey' })
const minimized = (page: Page) => page.evaluate(() => (window as unknown as { shell: Shell }).shell.minimized)
const pressBack = (page: Page, canGoBack: boolean) =>
  page.evaluate(can => {
    for (const fn of (window as unknown as { shell: Shell }).shell.back) fn({ canGoBack: can })
  }, canGoBack)

test('the passkey card on the inbox does not take the back button', async ({ page }) => {
  await pressBack(page, false)
  await expect.poll(() => minimized(page)).toBe(1)
  await expect(passkeyCard(page)).toBeVisible() // still there: only an answer closes it

  await page.evaluate(() => {
    window.location.hash = '#contacts'
  })
  await expect(passkeyCard(page)).toHaveCount(0)
  await page.evaluate(() => {
    window.location.hash = '#calls'
  })
  await expect(passkeyCard(page)).toBeVisible()
  await pressBack(page, true)
  await expect(page).toHaveURL(/#contacts$/)
})

test('the open navigation still closes first', async ({ page }) => {
  const open = page.locator('.app.nav-open')
  await passkeyCard(page).getByRole('button', { name: 'Not now' }).click() // on a phone it covers the menu tab
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(open).toHaveCount(1)
  await pressBack(page, true)
  await expect(open).toHaveCount(0)
  await expect(page).toHaveURL(/#calls$/)
  expect(await minimized(page)).toBe(0)
})
