// Renders the icon SVGs to PNGs at their sizes with headless Chromium (scripts/icons.sh).
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const svg = name => readFileSync(new URL(`../build/${name}`, import.meta.url), 'utf8')
const browser = await chromium.launch()
const page = await browser.newPage()
async function render(source, size, out) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${source}`,
  )
  await page.screenshot({ path: new URL(`../${out}`, import.meta.url).pathname, omitBackground: true })
}
await render(svg('icon-mac.svg'), 1024, 'build/icon.png')
await render(svg('icon-mac.svg'), 512, 'static/icon-mac.png')
for (const size of [256, 128, 64, 48, 32, 16]) await render(svg('icon-win.svg'), size, `build/win-${size}.png`)
await render(svg('icon-win.svg'), 512, 'static/icon.png')
await render(svg('icon-win.svg'), 32, 'static/tray.png')
// The taskbar overlay is 16 logical pixels. Render at twice that size for high-DPI screens.
for (let n = 1; n <= 10; n++) {
  const label = n === 10 ? '9+' : String(n)
  await render(
    `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
      <circle cx="16" cy="16" r="15" stroke="white" stroke-width="2" fill="#c62239"/>
      <text x="16" y="16" text-anchor="middle" dominant-baseline="central" fill="white"
        font-family="Arial, sans-serif" font-weight="bold" font-size="${n === 10 ? 18 : 23}">${label}</text>
    </svg>`,
    32,
    `static/badge-${label}.png`,
  )
}
await browser.close()
