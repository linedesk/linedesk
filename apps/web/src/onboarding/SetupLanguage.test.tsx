// The language in the setup pages' top bar (SetupLanguage.tsx, 2026-12-05): on every onboarding step, before the
// account menu; a pick shows at once and is saved on the account like Account › Preferences; a failed save goes back.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../auth.ts', () => ({
  auth: {
    useSession: () => ({ data: { user: { name: 'Mike Brennan', email: 'mike@example.com', image: null } } }),
    updateUser: async () => ({ error: null }),
  },
}))
vi.mock('../partner/partner-api.ts', () => ({ useMyPartners: () => [] }))
vi.mock('../shell/WorkspaceSwitcher.tsx', () => ({
  useWorkspaces: () => [{ id: 'ws_1', name: 'Brightwater' }],
  refreshWorkspaces: async () => {},
  WorkspaceSwitcher: () => null,
}))
vi.mock('../store.tsx', () => ({ useOptionalStore: () => null }))

const { pickSetupLanguage } = await import('./SetupLanguage.tsx')
const { Frame } = await import('./Frame.tsx')

function deps(save: () => Promise<void> = async () => {}) {
  const calls: string[] = []
  return {
    calls,
    deps: {
      activate: async (locale: string, options?: { remember?: boolean }) =>
        void calls.push(`activate ${locale}${options?.remember === false ? ' (this visit)' : ''}`),
      save: async (locale: string) => {
        calls.push(`save ${locale}`)
        await save()
      },
      failed: () => void calls.push('failed'),
    },
  }
}

describe('the language in the setup top bar', () => {
  test('on every onboarding step, a small select with a globe, before the account menu', () => {
    for (const step of ['business', 'activate'] as const) {
      const html = renderToStaticMarkup(
        <Frame step={step} complete={false} onSkip={() => {}}>
          <p>step</p>
        </Frame>,
      )
      const top = html.slice(html.indexOf('ob-top'), html.indexOf('ob-bar'))
      expect(top).toContain('class="ob-lang"')
      expect(top).toContain('aria-label="Language: English"')
      expect(top).toContain('k-select-sm')
      expect(top).toContain('k-select-lead')
      expect(top.indexOf('Finish later')).toBeLessThan(top.indexOf('ob-lang'))
      expect(top.indexOf('ob-lang')).toBeLessThan(top.indexOf('Your account'))
    }
  })

  test('a pick shows at once, then is saved on the account', async () => {
    const { calls, deps: d } = deps()
    await pickSetupLanguage('de', 'en', d)
    expect(calls).toEqual(['activate de', 'save de'])
  })

  test('a failed save brings the language before back and says so', async () => {
    const { calls, deps: d } = deps(async () => {
      throw new Error('offline')
    })
    await pickSetupLanguage('ja', 'fr', d)
    expect(calls).toEqual(['activate ja', 'save ja', 'activate fr', 'failed'])
  })

  test('the same language does nothing; the pseudo-locale is for this visit, never saved', async () => {
    const same = deps()
    await pickSetupLanguage('es', 'es', same.deps)
    expect(same.calls).toEqual([])
    const pseudo = deps()
    await pickSetupLanguage('en-XA', 'en', pseudo.deps)
    expect(pseudo.calls).toEqual(['activate en-XA (this visit)'])
  })
})
