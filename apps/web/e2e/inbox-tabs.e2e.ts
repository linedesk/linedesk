import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

for (const [lang, label] of [
  ['en', 'Needs you'],
  ['de', 'Offen'],
] as const) {
  test(`inbox tabs keep labels and counts on one line with Spam visible (${lang})`, async ({ page }) => {
    await page.goto(`/?lang=${lang}#calls`)
    const strip = page.getByRole('tablist')
    const tabs = strip.getByRole('tab')
    await expect(tabs).toHaveCount(4)
    await expect(tabs.last()).toHaveAccessibleName(/^Spam \d+$/)
    await expect(tabs.nth(1)).toHaveAccessibleName(new RegExp(`^${label} \\d+$`))
    await page.evaluate(() => document.fonts.ready)

    expect(await strip.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    // The label and count must share a line even if the button itself has a fixed height.
    for (const tab of await tabs.all()) {
      const onOneLine = await tab.evaluate(button => {
        const range = document.createRange()
        range.selectNodeContents(button)
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0)
        return rects.length > 0 && Math.max(...rects.map(r => r.top)) < Math.min(...rects.map(r => r.bottom))
      })
      expect(onOneLine, await tab.ariaSnapshot()).toBe(true)
    }
  })
}

test('a narrow inbox scrolls to the focused tab without widening the page', async ({ page }) => {
  await page.setViewportSize({ width: 260, height: 844 })
  await page.goto('/?lang=en#calls')
  const strip = page.getByRole('tablist')
  const spam = strip.getByRole('tab', { name: /^Spam \d+$/ })
  await expect(spam).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => strip.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  await spam.focus()
  await expect(spam).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(260)
})
