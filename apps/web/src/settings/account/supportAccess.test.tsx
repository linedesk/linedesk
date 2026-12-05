// Account settings during support access: the person's own page as they see it, read from `impersonation.account`
// (Better Auth's own lists refuse an impersonated session), under keys of its own, never kept, every control off.
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'

const account = {
  user: { name: 'Mike Brennan', email: 'mike@brightwater.example', emailVerified: true, locale: null },
  accounts: [{ providerId: 'credential' }],
  methods: { password: true, passkey: false, emailCode: true, mainOrigin: null },
  avatarUrl: null,
  profileChangedBy: null,
}
const useQuery = vi.fn((key: string, _load: unknown, _options?: { persist?: boolean }) => ({
  data: key === 'account.support' ? account : undefined,
  error: null,
  reload: async () => {},
}))
vi.mock('../../cachedQuery.ts', async original => ({ ...(await original<object>()), useQuery }))

const { AccountSettings } = await import('./index.tsx')
const { ImpersonatingContext } = await import('../../supportAccess.ts')
const { ACCOUNT, SUPPORT } = await import('./account-api.ts')

test('the person’s profile shows, from the support read, read-only', () => {
  vi.stubGlobal('window', {
    location: { hash: '#account/profile' },
    addEventListener: () => {},
    removeEventListener: () => {},
  })
  const html = renderToStaticMarkup(
    <ImpersonatingContext.Provider value>
      <AccountSettings hasWorkspace={false} />
    </ImpersonatingContext.Provider>,
  )
  const keys = useQuery.mock.calls.map(call => call[0])
  expect(keys).toContain(SUPPORT.account)
  expect(keys).not.toContain(ACCOUNT)
  expect(useQuery.mock.calls.find(call => call[0] === SUPPORT.account)?.[2]).toEqual({ persist: false })
  expect(html).toContain('Mike Brennan')
  expect(html).toContain('mike@brightwater.example')
  expect(html).toContain('Read-only while you are signed in as another user')
  expect(html).toMatch(/<fieldset class="support-readonly" disabled/)
  vi.unstubAllGlobals()
})
