import assert from 'node:assert/strict'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'

test('the bundled offline page dismisses the iOS splash and retries the configured server', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'linedesk-mobile-'))
  const previous = process.env.LINEDESK_APP_URL
  t.after(() => {
    rmSync(dir, { recursive: true, force: true })
    if (previous === undefined) delete process.env.LINEDESK_APP_URL
    else process.env.LINEDESK_APP_URL = previous
  })
  process.env.LINEDESK_APP_URL = 'https://example.org:8443/app'
  cpSync(join(import.meta.dirname, 'www'), join(dir, 'www'), { recursive: true })
  const config = join(dir, 'capacitor.config.ts')
  copyFileSync(join(import.meta.dirname, 'capacitor.config.ts'), config)
  const { default: settings } = await import(pathToFileURL(config).href)
  const html = readFileSync(join(dir, settings.webDir, settings.server.errorPath), 'utf8')
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)

  let hidden = false
  const retry = { onclick: () => {} }
  const location = { href: '' }
  const Capacitor = {
    getPlatform: () => 'ios',
    getServerUrl: () => 'capacitor://localhost',
    Plugins: {
      SplashScreen: {
        hide: () => {
          hidden = true
        },
      },
    },
  }
  const window = { addEventListener() {} }
  const context = {
    setInterval() {},
    navigator: { language: 'en' },
    location,
    document: { getElementById: () => retry },
  }
  runInNewContext(script, { ...context, window: { ...window, Capacitor } })
  assert.ok(hidden)
  retry.onclick()
  assert.equal(location.href, 'https://example.org:8443/')
  // Android can serve the same fallback without a Capacitor bridge.
  location.href = ''
  runInNewContext(script, { ...context, window })
  retry.onclick()
  assert.equal(location.href, 'https://example.org:8443/')
})
