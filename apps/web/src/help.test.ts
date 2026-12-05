import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { adminSections } from './admin/route.ts'
import { HELP_ARTICLES, helpUrl } from './help.ts'
import { DETAIL_IDS } from './integrations/catalog.ts'
import { ASSISTANT_SECTIONS } from './settings/AssistantSettings.tsx'

const helpDir = fileURLToPath(new URL('../../../docs/help/', import.meta.url))

test('every article the app links to has its file in docs/help', () => {
  const missing = HELP_ARTICLES.filter(slug => !existsSync(`${helpDir}${slug}.md`))
  expect(missing).toEqual([])
})

const partner = { partner: { id: 'ptn_1', supportEmail: null, terms: null, privacy: null } }

test('a help link goes to linedesk.ai/help, and none shows under a partner brand outside Partner settings', () => {
  expect(helpUrl('transfers', {})).toBe('https://linedesk.ai/help/transfers')
  expect(helpUrl('transfers', partner)).toBeNull()
  expect(helpUrl('partners/brand', partner, { partnerArea: true })).toBe('https://linedesk.ai/help/partners/brand')
})

test('on a self-hosted server the link carries its address, so the article opens that server', () => {
  expect(helpUrl('transfers', {}, { origin: 'https://app.linedesk.ai' })).toBe('https://linedesk.ai/help/transfers')
  expect(helpUrl('transfers', {}, { origin: 'https://desk.example.com' })).toBe(
    'https://linedesk.ai/help/transfers?app=https%3A%2F%2Fdesk.example.com',
  )
})

// The places an article links into (app:<address>, front matter app:) must exist in the app. The page keys are the
// routes (shell/pages.tsx, plus the inbox); sections per page as in each page's section list.
const SECTIONS: Record<string, readonly string[] | null> = {
  calls: null,
  call: null,
  contacts: null,
  outbound: null,
  insights: null,
  settings: [],
  integrations: DETAIL_IDS,
  assistant: ASSISTANT_SECTIONS,
  workspace: ['general', 'team', 'phone', 'billing', 'danger'],
  partner: ['clients', 'team', 'brand', 'domain', 'email', 'keys', 'billing', 'setup', 'agent'],
  account: ['profile', 'security', 'apiKeys'],
  admin: adminSections.map(s => s.id),
}

const articleFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory()
      ? articleFiles(`${dir}${e.name}/`)
      : e.name.endsWith('.md') && e.name !== 'README.md'
        ? [`${dir}${e.name}`]
        : [],
  )

test('every place in the app a help article links to exists', () => {
  const wrong: string[] = []
  for (const file of articleFiles(helpDir)) {
    const text = readFileSync(file, 'utf8')
    const places = [...text.matchAll(/\]\(app:([^)\s]+)\)/g), ...text.matchAll(/^app:\s*(\S+)$/gm)].map(m => m[1] ?? '')
    for (const place of places) {
      const [page = '', section] = place.split('?')[0]?.split('/') ?? []
      const sections = SECTIONS[page]
      const ok = sections !== undefined && (sections === null || section === undefined || sections.includes(section))
      if (!ok) wrong.push(`${file.slice(helpDir.length)}: app:${place}`)
    }
  }
  expect(wrong).toEqual([])
})
