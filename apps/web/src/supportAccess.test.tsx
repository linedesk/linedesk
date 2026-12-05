// Support access shows what the person sees: their invitations, and Connect disabled with the note (the server refuses it).
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'

const useQuery = vi.fn((_key: string | null) => ({
  data: [{ invitationId: 'i1' }],
  error: null,
  reload: async () => {},
}))
vi.mock('./cachedQuery.ts', async original => ({ ...(await original<object>()), useQuery }))

const { ImpersonatingContext, useConnectBlocked } = await import('./supportAccess.ts')
const { useMyInvitations } = await import('./shell/invitations.ts')

function Connect() {
  return <i>{useConnectBlocked() ?? 'open'}</i>
}

test('Connect is disabled with the note during any support access, open in the person’s own session', () => {
  expect(renderToStaticMarkup(<Connect />)).toBe('<i>open</i>')
  expect(
    renderToStaticMarkup(
      <ImpersonatingContext.Provider value>
        <Connect />
      </ImpersonatingContext.Provider>,
    ),
  ).toBe('<i>Read-only while you are signed in as another user.</i>')
})

function Invitations() {
  return <i>{useMyInvitations().invitations.length}</i>
}

test('the invitations show during support access too, as the person sees them', () => {
  expect(renderToStaticMarkup(<Invitations />)).toBe('<i>1</i>')
  expect(useQuery).toHaveBeenLastCalledWith('invitations', expect.any(Function), { persist: true })
})
