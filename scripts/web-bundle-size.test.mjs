import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { entryFiles, measureBundle, overBudget, report } from './web-bundle-size.mjs'

const html = '<script crossorigin src="/assets/index-ab.js" type="module"></script>'
const files = new Map(
  Object.entries({
    'assets/index-ab.js': 'console.log("entry")',
    'assets/lazy-cd.js': 'export const x = 1',
    'assets/theme-ef.css': 'body { color: red }',
    'boot.css': 'body { margin: 0 }',
    'locale.js': 'console.log("public")',
    'assets/index-ab.js.map': 'ignored',
    'assets/font.woff2': 'ignored',
  }).map(([name, value]) => [name, Buffer.from(value)]),
)

test('measures all generated and copied JS/CSS, and identifies the entry independently of its hash', () => {
  const result = measureBundle(html, files)
  const selected = [...files].filter(([name]) => /\.(js|css)$/.test(name))
  const expected = values => ({
    raw: values.reduce((n, bytes) => n + bytes.length, 0),
    gzip: values.reduce((n, bytes) => n + gzipSync(bytes).length, 0),
  })
  assert.deepEqual(result.entry, expected([files.get('assets/index-ab.js')]))
  assert.deepEqual(result.css, expected(selected.filter(([name]) => name.endsWith('.css')).map(([, bytes]) => bytes)))
  assert.deepEqual(result.total, expected(selected.map(([, bytes]) => bytes)))
  assert.match(report(result), /Combined JS\/CSS/)
})

test('recognizes multiple distinct module entries and ignores module references in comments', () => {
  assert.deepEqual(
    entryFiles(
      `<!-- ${html} --><script type='module' src='./assets/a.js'></script><script src="/assets/b.js" type="module"></script>`,
    ),
    new Set(['assets/a.js', 'assets/b.js']),
  )
})

test('rejects missing entry, missing assets and CSS rather than reporting a misleading zero', () => {
  assert.throws(() => measureBundle('<html></html>', files), /No module entry/)
  assert.throws(() => measureBundle(html, new Map()), /Missing or empty entry/)
  assert.throws(() => measureBundle(html, new Map([['assets/index-ab.js', Buffer.from('x')]])), /No CSS/)
})

test('budget equality passes, and either raw or gzip overage fails', () => {
  const budget = { raw: 100, gzip: 50 }
  assert.deepEqual(overBudget({ raw: 100, gzip: 50 }, budget), [])
  assert.deepEqual(overBudget({ raw: 101, gzip: 50 }, budget), ['raw'])
  assert.deepEqual(overBudget({ raw: 100, gzip: 51 }, budget), ['gzip'])
  assert.deepEqual(overBudget({ raw: 101, gzip: 51 }, budget), ['raw', 'gzip'])
})

test('CLI reports extracted files and fails only when --check is requested and the budget is exceeded', t => {
  const dir = mkdtempSync(join(tmpdir(), 'web-bundle-size-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'assets', 'nested'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), html)
  writeFileSync(join(dir, 'assets/index-ab.js'), 'entry')
  writeFileSync(join(dir, 'assets/nested/lazy.js'), 'lazy')
  writeFileSync(join(dir, 'boot.css'), 'css')
  writeFileSync(join(dir, 'assets/index-ab.js.map'), 'ignored')
  const script = fileURLToPath(new URL('./web-bundle-size.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [script, dir, ...args], { encoding: 'utf8' })

  const small = run('--check')
  assert.equal(small.status, 0, small.stderr)
  assert.match(small.stdout, /Entry JS \| 5 \|/)
  assert.match(small.stdout, /All CSS \| 3 \|/)
  assert.match(small.stdout, /Combined JS\/CSS \| 12 \|/)
  assert.match(small.stdout, /Combined budget/)

  writeFileSync(join(dir, 'assets/nested/lazy.js'), Buffer.alloc(9_400_000, 'a'))
  const large = run('--check')
  assert.equal(large.status, 1)
  assert.match(large.stdout, /Combined JS\/CSS \| 9400008 \|/)
  assert.match(large.stderr, /exceeds the raw budget/)
  assert.equal(run().status, 0)
})
