// Support access shows what the person sees: the partner area and the bill are read, but nothing that would
// outlast the hour, join or decline for the person, or call someone outside runs, also with edits allowed.
import { actions } from '@linedesk/actions'
import { expect, test } from 'vitest'
import { mayRunWhileImpersonating, mayRunWithSupportKey } from './impersonation-guard.ts'

const def = (name: string) => {
  const found = actions.get(name)
  if (!found) throw new Error(`no action ${name}`)
  return found
}

test('the partner area and the bill are read during support access', () => {
  for (const name of ['partner.get', 'partner.listClients', 'partnerBrand.get', 'billing.overview', 'billing.state'])
    expect(mayRunWhileImpersonating(def(name)), name).toBe(true)
})

test('read-only support access changes nothing in the partner area', () => {
  for (const name of ['partner.update', 'partnerBrand.set', 'partnerKeys.set', 'workspace.createForClient'])
    expect(mayRunWhileImpersonating(def(name)), name).toBe(false)
})

test('never, also with edits: inviting to a partner team, answering invitations, dialling out', () => {
  for (const name of [
    'partnerMember.invite',
    'invitation.accept',
    'invitation.decline',
    'call.dial',
    'team.invite',
    'partner.releaseClient',
    'workspace.createForClient',
    'partnerDomain.add',
    'partnerKeys.set',
    'partnerBrand.confirmSupportEmail',
  ]) {
    expect(mayRunWhileImpersonating(def(name), { edits: true }), name).toBe(false)
    expect(mayRunWhileImpersonating(def(name)), name).toBe(false)
  }
})

test('a key made during support access never dials out, but triages calls (security review of this change)', () => {
  expect(mayRunWithSupportKey(def('call.dial'))).toBe(false)
  expect(mayRunWithSupportKey(def('call.markRead'))).toBe(true)
})

test("the person's own picture stays theirs, also with edits; their Account settings are read", () => {
  for (const name of ['account.setAvatar', 'account.removeAvatar']) {
    expect(mayRunWhileImpersonating(def(name), { edits: true }), name).toBe(false)
    expect(mayRunWithSupportKey(def(name)), name).toBe(false)
  }
  expect(mayRunWhileImpersonating(def('impersonation.account'))).toBe(true)
})
