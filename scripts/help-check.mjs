#!/usr/bin/env node
// Help center check (docs/help/map.json): lists the articles that describe code a change touches, when the change does
// not touch the article itself, so the author checks text, app links and screenshots. Also fails on a stale map: an
// article key without a file, or a pattern that matches no file in the repository.
//   node scripts/help-check.mjs [<base ref>]     default base: origin/master-dev, else origin/main
// Writes the list to the job summary on GitHub Actions and to help-check.md (the PR comment step posts it).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const toRegex = glob =>
  new RegExp(
    `^${glob
      .split('**/')
      .map(part =>
        part
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*\*/g, '.*')
          .replace(/\*/g, '[^/]*'),
      )
      .join('(?:.*/)?')}$`,
  )

const map = JSON.parse(readFileSync('docs/help/map.json', 'utf8'))
const files = git('ls-files').split('\n')
const problems = []
for (const [key, patterns] of Object.entries(map)) {
  if (!existsSync(`docs/help/${key}.md`)) problems.push(`map.json: ${key} has no docs/help/${key}.md`)
  for (const p of patterns)
    if (!files.some(f => toRegex(p).test(f))) problems.push(`map.json: ${key}: ${p} matches no file`)
}

const refExists = ref => {
  try {
    git('rev-parse', '--verify', '--quiet', ref)
    return true
  } catch {
    return false
  }
}
const base = process.argv[2] ?? ['origin/master-dev', 'origin/main'].find(refExists)
const changed = base ? git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean) : []
const touched = new Set(changed)
const check = []
for (const [key, patterns] of Object.entries(map)) {
  const article = `docs/help/${key}.md`
  if (touched.has(article)) continue
  const hits = changed.filter(f => patterns.some(p => toRegex(p).test(f)))
  if (hits.length) check.push({ key, article, hits })
}

let report = ''
if (check.length) {
  report = [
    '<!-- help-check -->',
    '### Help center: check these articles',
    '',
    `This change touches code that these articles describe. If what users see or do changed, update the article in this PR (text, \`app:\` links, screenshots; [docs/help/README.md](https://github.com/${process.env.GITHUB_REPOSITORY ?? 'linedesk/linedesk'}/blob/HEAD/docs/help/README.md)). Nothing to change? Ignore this.`,
    '',
    ...check.map(
      ({ article, hits }) =>
        `- \`${article}\`: ${hits
          .slice(0, 4)
          .map(h => `\`${h}\``)
          .join(', ')}${hits.length > 4 ? ', …' : ''}`,
    ),
    '',
  ].join('\n')
  for (const { article, hits } of check)
    console.log(`::notice file=${article}::Check this article: the change touches ${hits.join(', ')}`)
}
console.log(check.length ? report : 'help-check: no help article describes the changed code (or it changed too).')
if (process.env.CI) writeFileSync('help-check.md', report)
if (process.env.GITHUB_STEP_SUMMARY && report) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
if (problems.length) {
  for (const p of problems) console.error(`::error file=docs/help/map.json::${p}`)
  process.exit(1)
}
