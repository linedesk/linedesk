// The Account page's calls. Everything goes to Better Auth: its client, or the one server-only
// method (set a first password) through POST /v1/account/password.
import type { ChangedBy, ImpersonationAccountData, PersonalKeyListData } from '@linedesk/actions'
import { type AuthMethods, auth, fetchAuthMethods, fetchMe, signedInAccount, signInWithPasskey } from '../../auth.ts'
import { refreshQuery } from '../../cachedQuery.ts'
import { forgetEnrolmentCode } from '../../enrolment-code.ts'
import { i18n } from '../../i18n/index.tsx'
import { signOutAndForget } from '../../localData.ts'
import { authErrorMessage } from '../../sign-in-code.ts'
import { readAction } from '../settings-api.ts'
import { passkeyRequestClosed, rememberSignInMethod } from '../../sign-in-methods.ts'
import { describeDevice, type LinkedAccount, type SessionRow } from './account-model.ts'

type Result<T> = { data: T | null; error: { message?: string; code?: string; status?: number } | null }

/** The server wants a recent sign-in before it does this; the page offers "Sign in again". */
export class SignInAgain extends Error {}

/**
 * The account has a passkey: changing its passkeys needs a session started by signing in with one
 * in the last 12 hours (apps/api/src/passkeys.ts). The page confirms in place (confirmWithPasskey).
 */
export class ConfirmWithPasskey extends SignInAgain {}
const passkeySignIn = () => i18n().t('account.passkeys.confirmToChange')

/** The passkey prompt was closed, timed out or found no passkey on this device: nothing failed, it can be tried again. */
export class PasskeyPromptClosed extends ConfirmWithPasskey {}

/** The browser offered another account's passkey and it was used: that session is gone, nothing is retried. */
export class PasskeyOfAnotherAccount extends Error {}
const RELOAD_AFTER_MS = 3000

/**
 * Signs in with one of the account's passkeys: a new session that may change its passkeys. Failing, it can be tried again.
 * The browser lets the member pick any passkey of this site: one of another account would switch the session to it,
 * so a different account afterwards signs out, reloads to the sign-in page and never lets the request run as it.
 */
export async function confirmWithPasskey() {
  const before = await signedInAccount()
  const result = await signInWithPasskey()
  if (result?.error) {
    if (passkeyRequestClosed(result.error)) throw new PasskeyPromptClosed(i18n().t('account.passkeys.promptClosed'))
    throw new ConfirmWithPasskey(authErrorMessage(result.error))
  }
  if (before && (await signedInAccount()) !== before) {
    await signOutAndForget()
    setTimeout(() => window.location.reload(), RELOAD_AFTER_MS)
    throw new PasskeyOfAnotherAccount(i18n().t('account.passkeys.otherAccount'))
  }
}

function unwrap<T>(result: Result<T>, fallback: string): T {
  if (result.error?.code === 'SESSION_NOT_FRESH') throw new SignInAgain(i18n().t('account.signInAgain.toDoThis'))
  if (result.error?.code === 'PASSKEY_CONFIRMATION_REQUIRED') throw new ConfirmWithPasskey(passkeySignIn())
  if (result.error || result.data === null) throw new Error(result.error?.message || fallback)
  return result.data
}

export type Account = {
  /** `locale`: the UI language chosen (null: Automatic; absent in what an older version remembered). */
  user: { name: string; email: string; emailVerified: boolean; locale?: string | null }
  accounts: LinkedAccount[]
  methods: AuthMethods
  /** The profile picture (Account settings › Profile), null without one (absent in what an older version remembered). */
  avatarUrl?: string | null
  /** An owner or admin changed the name or picture last (Workspace settings › Team › Edit); null when you did. */
  profileChangedBy?: ChangedBy | null
}

/** Cache keys (cachedQuery.ts). The account is kept across page loads; sessions and passkeys only in memory. */
export const ACCOUNT = 'account'
export const SESSIONS = 'account.sessions'
export const PASSKEYS = 'account.passkeys'
export const PASSKEY_ENROLMENT = 'account.passkeyEnrolment'

export async function loadAccount(): Promise<Account> {
  const [session, accounts, methods, me] = await Promise.all([
    auth.getSession(),
    auth.listAccounts(),
    fetchAuthMethods({ attempts: 3 }),
    fetchMe().catch(() => null),
  ])
  const current = unwrap(session, i18n().t('account.load.signedOut'))
  return {
    user: {
      name: current.user.name,
      email: current.user.email,
      emailVerified: current.user.emailVerified,
      locale: current.user.locale ?? null,
    },
    accounts: unwrap(accounts, i18n().t('account.load.methodsFailed')),
    methods,
    avatarUrl: me?.avatarUrl ?? null,
    profileChangedBy: me?.profileChangedBy ?? null,
  }
}

// Better Auth lists sessions with their tokens, and signing one out needs its token. The tokens
// stay in this module, keyed by session id, and never reach the page's state.
let tokens = new Map<string, string>()

/** The member's sessions. Throws SignInAgain when this session is older than a day (Better Auth's rule). */
export async function loadSessions(): Promise<SessionRow[]> {
  const [current, sessions] = await Promise.all([auth.getSession(), auth.listSessions()])
  const list = unwrap(sessions, i18n().t('account.sessions.loadFailed'))
  const currentToken = current.data?.session.token
  tokens = new Map(list.map(s => [s.id, s.token]))
  return list.map(s => ({
    id: s.id,
    device: describeDevice(s.userAgent),
    lastActive: new Date(s.updatedAt),
    current: s.token === currentToken,
  }))
}

export async function changeName(name: string) {
  unwrap(await auth.updateUser({ name }), i18n().t('account.profile.nameSaveFailed'))
}

/** Changes the password and signs every other session out. */
export async function changePassword(currentPassword: string, newPassword: string) {
  unwrap(
    await auth.changePassword({ currentPassword, newPassword, revokeOtherSessions: true }),
    i18n().t('account.password.changeFailed'),
  )
}

/** For a member without a password. The server asks for a sign-in in the last few minutes. */
export async function setFirstPassword(newPassword: string) {
  const res = await fetch('/v1/account/password', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ newPassword }),
  })
  if (res.ok) return
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  if (body.code === 'SIGN_IN_AGAIN') throw new SignInAgain(body.error ?? i18n().t('account.signInAgain.toSetPassword'))
  throw new Error(body.error ?? i18n().t('account.password.setFailed'))
}

/**
 * Asks for a code at the new address (apps/api/src/email-change.ts). The answer is the same whether or not
 * the address can be used: one that has an account gets a notice instead of a code. While the current address
 * is confirmed and the session is no recent passkey sign-in, it must be proven first: the answer is then
 * `confirmCurrentEmail`, a code went to the current address, and asking again with that `otp` sends the
 * code to the new one.
 */
export async function requestEmailChange(newEmail: string, otp?: string): Promise<{ confirmCurrentEmail: boolean }> {
  const result = (await auth.$fetch('/email-otp/request-email-change', {
    method: 'POST',
    body: otp ? { newEmail, otp } : { newEmail },
  })) as Result<{ confirmCurrentEmail?: boolean }>
  emailChangeResult(result)
  return { confirmCurrentEmail: result.data?.confirmCurrentEmail === true }
}

/** Moves the account to the new address with its code; the other sessions are signed out. */
export async function changeEmail(newEmail: string, otp: string) {
  const result = (await auth.$fetch('/email-otp/change-email', {
    method: 'POST',
    body: { newEmail, otp },
  })) as Result<unknown>
  emailChangeResult(result)
}

function emailChangeResult(result: Result<unknown>) {
  if (!result.error) return
  if (result.error.code === 'SESSION_NOT_FRESH') throw new SignInAgain(i18n().t('account.signInAgain.toChangeEmail'))
  if (result.error.code === 'PASSKEY_CONFIRMATION_REQUIRED') throw new ConfirmWithPasskey(passkeySignIn())
  throw new Error(authErrorMessage(result.error))
}

export async function signOutSession(id: string) {
  const token = tokens.get(id)
  if (!token) throw new Error(i18n().t('account.sessions.gone'))
  unwrap(await auth.revokeSession({ token }), i18n().t('account.sessions.signOutFailed'))
}

export async function signOutOtherSessions() {
  unwrap(await auth.revokeOtherSessions(), i18n().t('account.sessions.signOutOthersFailed'))
}

export type PasskeyRow = { id: string; name: string; added: Date | null }

/** The member's passkeys, newest first. A passkey without a name is called after its device type. */
export async function loadPasskeys(): Promise<PasskeyRow[]> {
  const list = unwrap(
    (await auth.$fetch('/passkey/list-user-passkeys', { method: 'GET' })) as Result<
      { id: string; name?: string | null; createdAt?: string | null; deviceType: string }[]
    >,
    i18n().t('account.passkeys.loadFailed'),
  )
  return passkeyRows(list)
}

/**
 * Asks the browser to make a passkey for this account. Better Auth wants a sign-in within the last day;
 * once the account has a passkey (or is an instance admin's), the API asks for more (apps/api/src/passkeys.ts).
 */
export async function addPasskey(name: string, enrolmentCode?: string) {
  // An instance admin's first passkey: the server checks the code where the passkey is stored.
  const headers = enrolmentCode ? { 'x-passkey-enrolment': enrolmentCode.trim() } : undefined
  const result = await auth.passkey.addPasskey({ name, ...(headers && { fetchOptions: { headers } }) })
  if (result && 'error' in result && result.error) {
    if ('code' in result.error && result.error.code === 'SESSION_NOT_FRESH')
      throw new SignInAgain(i18n().t('account.signInAgain.toAddPasskey'))
    if ('code' in result.error && result.error.code === 'PASSKEY_CONFIRMATION_REQUIRED')
      throw new ConfirmWithPasskey(passkeySignIn())
    throw new Error(authErrorMessage(result.error))
  }
}

/**
 * Adds a passkey on this device, named after it: Account › Sign-in & security, the "Add a passkey" page after signing
 * in and the card in the app all use this. A remembered enrolment code is used up; the passkey list is read again.
 */
export async function addPasskeyForThisDevice(enrolmentCode?: string) {
  await addPasskey(describeDevice(navigator.userAgent), enrolmentCode)
  forgetEnrolmentCode()
  // This device signs in with it from now on: the sign-in page opens on the passkey, not the email form.
  rememberSignInMethod('passkey')
  await refreshQuery(PASSKEYS).catch(() => {})
}

/** Whether adding a passkey asks for an enrolment code: an instance admin without a passkey. */
export async function loadPasskeyEnrolment(): Promise<boolean> {
  return (await fetchMe())?.passkeyEnrolment ?? false
}

/** Removes a passkey; like adding one, it needs a recent sign-in (the API checks). */
export async function removePasskey(id: string) {
  unwrap(
    (await auth.$fetch('/passkey/delete-passkey', { method: 'POST', body: { id } })) as Result<unknown>,
    i18n().t('account.passkeys.removeFailed'),
  )
}

// Support access (an instance admin signed in as this person): the same page, read from `impersonation.account`, since
// Better Auth's own lists refuse an impersonated session (impersonation-guard.ts). Their own cache keys, so nothing of
// the admin's own account and nothing of the person's is ever mixed up.
export const SUPPORT = {
  account: `${ACCOUNT}.support`,
  sessions: `${SESSIONS}.support`,
  passkeys: `${PASSKEYS}.support`,
  keys: 'personalKey.list.support',
} as const

const supportView = () => readAction<ImpersonationAccountData>('impersonation.account')

export async function loadSupportAccount(): Promise<Account> {
  const [view, methods, me] = await Promise.all([
    supportView(),
    fetchAuthMethods({ attempts: 3 }),
    fetchMe().catch(() => null),
  ])
  return {
    user: view.user,
    accounts: view.accounts,
    methods,
    avatarUrl: me?.avatarUrl ?? null,
    profileChangedBy: me?.profileChangedBy ?? null,
  }
}

/** Their sessions as they see them: none of them is this one (the admin's support session is not listed). */
export async function loadSupportSessions(): Promise<SessionRow[]> {
  return (await supportView()).sessions.map(s => ({
    id: s.id,
    device: describeDevice(s.userAgent),
    lastActive: new Date(s.updatedAt),
    current: false,
  }))
}

export const loadSupportPasskeys = async (): Promise<PasskeyRow[]> => passkeyRows((await supportView()).passkeys)

export const loadSupportKeys = async (): Promise<PersonalKeyListData> => ({ keys: (await supportView()).personalKeys })

/** Passkeys newest first; one without a name is called after its device type. */
function passkeyRows(list: { id: string; name?: string | null; createdAt?: string | null; deviceType: string }[]) {
  return list
    .map(p => ({
      id: p.id,
      name:
        p.name || i18n().t(p.deviceType === 'multiDevice' ? 'account.passkeys.synced' : 'account.passkeys.onDevice'),
      added: p.createdAt ? new Date(p.createdAt) : null,
    }))
    .sort((a, b) => (b.added?.getTime() ?? 0) - (a.added?.getTime() ?? 0))
}
