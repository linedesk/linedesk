import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

// Measured from the web image at base 9880d203 with this reporting helper: 8,823,348 raw and 2,419,508 gzip bytes.
// Round up with roughly 5% headroom (also covers the gzip result in the public CI log plus copied assets).
// Raise only with a reason in the PR and a fresh measurement of main.
export const BUDGET = { raw: 9_300_000, gzip: 2_560_000 }

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, a, b]) => [key.toLowerCase(), a ?? b]),
  )
}

// Vite's generated index.html identifies entry scripts, rather than guessing hashed names.
export function entryFiles(html) {
  const entries = new Set()
  for (const [tag] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b[^>]*>/gi)) {
    const { type, src } = attributes(tag)
    if (type !== 'module' || !src) continue
    const name = src.replace(/^\.?\//, '')
    if (!name.startsWith('assets/') || !name.endsWith('.js') || name.split('/').includes('..')) {
      throw new Error(`Unexpected module entry: ${src}`)
    }
    entries.add(name)
  }
  if (!entries.size) throw new Error('No module entry in built index.html')
  return entries
}

function sizes(bytes) {
  return { raw: bytes.length, gzip: gzipSync(bytes).length }
}

function add(a, b) {
  return { raw: a.raw + b.raw, gzip: a.gzip + b.gzip }
}

export function measureBundle(html, files) {
  const entries = entryFiles(html)
  const result = {
    entry: { raw: 0, gzip: 0 },
    css: { raw: 0, gzip: 0 },
    total: { raw: 0, gzip: 0 },
  }
  for (const name of entries) {
    if (!files.has(name) || !files.get(name).length) throw new Error(`Missing or empty entry: ${name}`)
    result.entry = add(result.entry, sizes(files.get(name)))
  }
  for (const [name, bytes] of files) {
    if (!/\.(js|css)$/.test(name)) continue
    const size = sizes(bytes)
    result.total = add(result.total, size)
    if (name.endsWith('.css')) result.css = add(result.css, size)
  }
  if (!result.css.raw) throw new Error('No CSS in built web app')
  return result
}

export function overBudget(total, budget = BUDGET) {
  return Object.keys(budget).filter(metric => total[metric] > budget[metric])
}

export function report({ entry, css, total }, budget = BUDGET) {
  return [
    '### Web bundle size (bytes)',
    '',
    '| Metric | Raw | Gzip |',
    '| --- | ---: | ---: |',
    `| Entry JS | ${entry.raw} | ${entry.gzip} |`,
    `| All CSS | ${css.raw} | ${css.gzip} |`,
    `| Combined JS/CSS | ${total.raw} | ${total.gzip} |`,
    `| Combined budget | ${budget.raw} | ${budget.gzip} |`,
    '',
  ].join('\n')
}

function readAssets(root) {
  const files = new Map()
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile() && /\.(js|css)$/.test(entry.name)) {
        files.set(relative(root, path).split(sep).join('/'), readFileSync(path))
      }
    }
  }
  walk(root)
  return files
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const root = resolve(args.find(arg => arg !== '--check') ?? 'apps/web/dist')
  const result = measureBundle(readFileSync(join(root, 'index.html'), 'utf8'), readAssets(root))
  console.log(report(result))
  const exceeded = overBudget(result.total)
  if (args.includes('--check') && exceeded.length) {
    console.error(
      `Web bundle exceeds the ${exceeded.join(' and ')} budget. Reduce the bundle or justify raising the budget.`,
    )
    process.exitCode = 1
  }
}
