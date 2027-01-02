import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { isOfflineFileUrl, offlineQuery, offlineVisibilityScript } from './offline.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

function loadOfflineScript(
  htmlPath: string,
  opts: { search?: string; capacitorUrl?: string; injectedServer?: string; hidden?: boolean },
) {
  const html = readFileSync(resolve(root, htmlPath), 'utf8')
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script, `expected inline script in ${htmlPath}`)

  const elements = {
    title: { textContent: '', onclick: null as (() => void) | null },
    text: { textContent: '', onclick: null as (() => void) | null },
    retry: { textContent: '', onclick: null as (() => void) | null },
  }
  const listeners = new Map<string, Array<() => void>>()
  let intervalFn: (() => void) | null = null
  let intervalMs: number | null = null
  const navigations: string[] = []

  const location = {
    search: opts.search ?? '',
    get href() {
      return navigations.at(-1) ?? ''
    },
    set href(url: string) {
      navigations.push(url)
    },
  }
  const document = {
    hidden: opts.hidden ?? false,
    documentElement: { lang: 'en' },
    getElementById: (id: string) => elements[id as keyof typeof elements],
  }
  const window: {
    Capacitor?: { getServerUrl: () => string }
    __linedeskServer?: string
    __linedeskSetHidden?: (hidden: boolean) => void
    addEventListener: (event: string, fn: () => void) => void
  } = {
    Capacitor: opts.capacitorUrl === undefined ? undefined : { getServerUrl: () => opts.capacitorUrl as string },
    __linedeskServer: opts.injectedServer,
    addEventListener: (event: string, fn: () => void) => {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
    },
  }

  const context = vm.createContext({
    URLSearchParams,
    navigator: { language: 'en-US' },
    document,
    location,
    window,
    setInterval: (fn: () => void, ms: number) => {
      intervalFn = fn
      intervalMs = ms
      return 1
    },
  })
  vm.runInContext(script, context)

  return {
    elements,
    document,
    window,
    runScript: (code: string) => vm.runInContext(code, context),
    navigations,
    intervalMs,
    triggerOnline: () => listeners.get('online')?.forEach(fn => fn()),
    tick: () => intervalFn?.(),
  }
}

test('desktop offline page retries on button click, online event, and 30s visible timer only', () => {
  const ctx = loadOfflineScript('apps/desktop/static/offline.html', { search: '?server=https://app.linedesk.ai' })
  assert.equal(ctx.intervalMs, 30000)

  ctx.elements.retry.onclick?.()
  ctx.triggerOnline()
  ctx.document.hidden = true
  ctx.tick()
  ctx.document.hidden = false
  ctx.tick()

  assert.deepEqual(ctx.navigations, [
    'https://app.linedesk.ai/',
    'https://app.linedesk.ai/',
    'https://app.linedesk.ai/',
  ])
})

test('desktop offline page rejects non-origin server query values', () => {
  const ctx = loadOfflineScript('apps/desktop/static/offline.html', { search: '?server=javascript:alert(1)' })
  ctx.elements.retry.onclick?.()
  ctx.triggerOnline()
  ctx.tick()
  assert.deepEqual(ctx.navigations, [])
})

test('desktop offline page pauses 30s timer when hidden to tray even if document.hidden is false', () => {
  const ctx = loadOfflineScript('apps/desktop/static/offline.html', {
    search: `?${new URLSearchParams(offlineQuery('https://app.linedesk.ai', true)).toString()}`,
  })
  ctx.tick()
  assert.deepEqual(ctx.navigations, [])

  ctx.runScript(offlineVisibilityScript(false))
  ctx.tick()
  ctx.runScript(offlineVisibilityScript(true))
  ctx.tick()

  assert.deepEqual(ctx.navigations, ['https://app.linedesk.ai/'])
})

test('isOfflineFileUrl matches offline.html regardless of query string', () => {
  const offlinePath = resolve(root, 'apps/desktop/static/offline.html')
  const baseUrl = pathToFileURL(offlinePath).href
  assert.equal(isOfflineFileUrl(`${baseUrl}?server=https://app.linedesk.ai&hidden=1`, offlinePath), true)
  assert.equal(isOfflineFileUrl('https://app.linedesk.ai/', offlinePath), false)
})

test('mobile offline page retries configured server via Capacitor bridge or Android injected server URL', () => {
  const ctx = loadOfflineScript('apps/mobile/www/offline.html', { capacitorUrl: 'https://m.linedesk.ai' })
  assert.equal(ctx.intervalMs, 30000)

  ctx.elements.retry.onclick?.()
  ctx.triggerOnline()
  ctx.document.hidden = true
  ctx.tick()
  ctx.document.hidden = false
  ctx.tick()

  assert.deepEqual(ctx.navigations, ['https://m.linedesk.ai/', 'https://m.linedesk.ai/', 'https://m.linedesk.ai/'])

  const androidCtx = loadOfflineScript('apps/mobile/www/offline.html', {
    injectedServer: 'https://staging.linedesk.ai',
  })
  androidCtx.elements.retry.onclick?.()
  androidCtx.triggerOnline()
  assert.deepEqual(androidCtx.navigations, ['https://staging.linedesk.ai/', 'https://staging.linedesk.ai/'])

  const fallbackCtx = loadOfflineScript('apps/mobile/www/offline.html', {})
  fallbackCtx.triggerOnline()
  assert.deepEqual(fallbackCtx.navigations, ['https://app.linedesk.ai/'])
})
