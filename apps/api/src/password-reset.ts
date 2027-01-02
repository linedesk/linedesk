// "Forgot password?" on the sign-in page: a code by email, then the code with a new password, through
// Better Auth's email OTP plugin (`/email-otp/request-password-reset`, `/email-otp/reset-password`).
// Only where password sign-in is on and email is delivered (auth.ts keeps both paths off otherwise).
// The reset proves the mailbox, exactly what a code sign-in proves, so it gets the same rules:
// - the same answer for every address, a code only to an existing account that is not disabled, and at
//   the reset step one answer for every refused code (wrong, expired, out of tries, no account);
// - the code limits of sign-in-limits.ts (requests and wrong codes per address and IP and per address,
//   3 tries per code); the new password is checked before the code, so a typo in it costs no try;
// - an address nobody had proven loses whatever got in before (account-linking.ts), as with a code
//   sign-in; only the new password stays;
// - every session of the account ends, and its agent setup keys (agent-setup.ts); the browser then
//   signs in with the new password, a plain password sign-in. Passkeys stay as they are, and that
//   session is no passkey sign-in, so changing passkeys and the admin step-ups still need one
//   (passkeys.ts, admin-step-up.ts);
// - the account is told by email, and the audit log has it.
import { account, type SetupKeyEndReason, session, user } from '@linedesk/db'
import { APIError, type createAuthMiddleware, isAPIError } from 'better-auth/api'
import { and, eq, sql } from 'drizzle-orm'
import { dropUnprovenAccessOf } from './account-linking.ts'
import { recordAuthEvent } from './audit.ts'
import { CLIENT_IP_HEADER } from './client-ip.ts'
import { db } from './db.ts'
import { emailSender } from './email.ts'
import { passwordChangedEmail, passwordResetCodeEmail } from './emails/templates.ts'
import { revokeSetupKeysOf, revokeSetupKeysOfEndedSessions } from './passkey-enrolment.ts'
import { countWrongCode } from './sign-in-limits.ts'
import { localeForEmail } from './email-locale.ts'

/** Better Auth's two endpoints of the reset; off over HTTP unless password sign-in is on. */
export const PASSWORD_RESET_PATHS = ['/email-otp/request-password-reset', '/email-otp/reset-password']

const RESET_PATH = '/email-otp/reset-password'

async function accountByEmail(email: string) {
  const [row] = await db
    .select({ id: user.id, disabledAt: user.disabledAt })
    .from(user)
    .where(sql`lower(${user.email}) = ${email.trim().toLowerCase()}`)
    .limit(1)
  return row ?? null
}

/**
 * The plugin's `sendVerificationOTP` for `forget-password` codes. Better Auth only calls it for an
 * existing account; a disabled one gets nothing. Not awaited, as sign-in codes: waiting for SMTP only
 * for real accounts would tell anyone which addresses have one.
 */
export async function sendPasswordResetCode(email: string, otp: string, locale?: string | null) {
  const target = await accountByEmail(email)
  if (!target || target.disabledAt) return
  void emailSender
    .send({ to: email, ...passwordResetCodeEmail(otp, undefined, locale) })
    .catch(err => console.error('password reset email failed', err))
}

type Ctx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

const bodyField = (ctx: Ctx, key: 'email' | 'password') => {
  const value = (ctx.body as Record<string, unknown> | undefined)?.[key]
  return typeof value === 'string' ? value : null
}

/** The one answer for every refused code at the reset step. */
const refusedCode = () => new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: 'Invalid OTP' })

/**
 * Before `/email-otp/reset-password`:
 * - the new password is checked first (the sign-up rules), so a typo in it never spends the code or
 *   counts as a wrong one;
 * - a disabled account cannot sign in, so it cannot set a password either: refused with the answer a
 *   wrong code gets, and counted like one, so it tells nothing about the address;
 * - a code that has expired or has no tries left is refused the same way (and removed), before Better
 *   Auth answers "expired" (400) or "too many attempts" (403). Better Auth keeps a reset code only for
 *   an existing account, so those answers would tell anyone who asked for a code, waited and tried
 *   again that the address has one (review M1).
 */
export async function guardPasswordReset(ctx: Ctx) {
  if (ctx.path !== RESET_PATH) return
  const password = bodyField(ctx, 'password')
  if (password !== null) {
    const { minPasswordLength, maxPasswordLength } = ctx.context.password.config
    if (password.length < minPasswordLength)
      throw new APIError('BAD_REQUEST', { code: 'PASSWORD_TOO_SHORT', message: 'Password too short' })
    if (password.length > maxPasswordLength)
      throw new APIError('BAD_REQUEST', { code: 'PASSWORD_TOO_LONG', message: 'Password too long' })
  }
  const email = bodyField(ctx, 'email')
  if (!email) return // the endpoint's own validation answers
  if ((await accountByEmail(email))?.disabledAt || (await spentCode(ctx, email))) {
    await countWrongCode(ctx)
    throw refusedCode()
  }
}

/** Better Auth's stored reset code for this address: `<hash>:<tries>` (email-otp plugin). */
const resetCodeIdentifier = (email: string) => `forget-password-otp-${email.toLowerCase()}`

/** Whether the address's reset code has expired or used its 3 tries; such a code is removed. */
async function spentCode(ctx: Ctx, email: string): Promise<boolean> {
  const identifier = resetCodeIdentifier(email)
  const stored = await ctx.context.internalAdapter.findVerificationValue(identifier)
  if (!stored) return false
  const tries = Number.parseInt(stored.value.slice(stored.value.lastIndexOf(':') + 1) || '0', 10)
  if (new Date(stored.expiresAt) >= new Date() && !(tries >= ALLOWED_TRIES)) return false
  await ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier)
  return true
}

/** The tries a code allows (auth.ts, emailOTP `allowedAttempts`). */
export const ALLOWED_TRIES = 3

/**
 * The same, after Better Auth's answer: a code that expired or ran out of tries between the check
 * above and Better Auth's own gets the body of a wrong code (it was counted as one before this, in
 * countSignInFailures). Better Auth keeps the status it chose, so this covers only that narrow race.
 */
export function sameAnswerForRefusedCodes(ctx: Ctx) {
  if (ctx.path !== RESET_PATH) return
  const returned = ctx.context.returned
  if (!isAPIError(returned)) return
  const code = (returned.body as { code?: unknown } | undefined)?.code
  if (code === 'OTP_EXPIRED' || code === 'TOO_MANY_ATTEMPTS') throw refusedCode()
}

/**
 * The signed-in person's own endpoints that end their other sessions, and why each ends their setup links too
 * (security review #822 F2): a link acts as them for hours, so "sign out everywhere else" and a new password must end
 * it as well. Setting a first password (account.ts) ends them itself. A session that ends any other way (`/sign-out`,
 * `/revoke-session` in Settings › Account › Sessions, any other deletion of the row) ends the links made in it:
 * setupLinkSessionHooks (review N2, #832 N4); on use, setupKeyAccess ends any link whose session is gone, also one
 * that expired.
 */
const SETUP_LINKS_END_ON: Record<string, SetupKeyEndReason> = {
  '/change-password': 'password_changed',
  '/revoke-other-sessions': 'sessions_ended',
  '/revoke-sessions': 'sessions_ended',
}

/** After one of SETUP_LINKS_END_ON succeeded: every setup link (install and workspace) of that person ends. */
export async function endSetupLinksAfterSessionChange(ctx: Ctx) {
  const reason = SETUP_LINKS_END_ON[ctx.path]
  if (!reason || isAPIError(ctx.context.returned)) return
  const userId = (ctx.context.session as { user?: { id?: string } } | null)?.user?.id
  if (!userId) return
  await revokeSetupKeysOf(db, userId, reason)
}

/**
 * Better Auth `session.delete.after`: every deleted session row (signing out, ending one session, all sessions)
 * ends the setup links made in it at once, so no page shows a dead link as ready. `/sign-out` never sets
 * `ctx.context.session`, so an endpoint after-hook cannot see whose session it was (#832 N4); the row can.
 */
export const setupLinkSessionHooks = {
  session: {
    delete: {
      after: async (ended: { userId: string }) => {
        await revokeSetupKeysOfEndedSessions(db, ended.userId)
      },
    },
  },
}

/**
 * After a successful `/email-otp/reset-password`: every session of the account goes once more. A
 * provider sign-in that was under way while the reset cleaned up could still have made one; the
 * reset itself makes none.
 */
export async function endSessionsAfterReset(ctx: Ctx) {
  if (ctx.path !== RESET_PATH || isAPIError(ctx.context.returned)) return
  const email = bodyField(ctx, 'email')
  const target = email ? await accountByEmail(email) : null
  if (target) await db.delete(session).where(eq(session.userId, target.id))
}

/** The audit line of a reset: the new password is set. */
const recordReset = (userId: string, headers?: Headers | null) =>
  recordAuthEvent({
    event: 'password_changed',
    userId,
    method: 'email_code',
    ipAddress: headers?.get(CLIENT_IP_HEADER) ?? null,
    userAgent: headers?.get('user-agent') ?? null,
  })

/** Requests whose reset is in the audit log already (dropUnprovenAccessBeforeReset), so it gets one line. */
const recorded = new WeakSet<Request>()

/**
 * Better Auth `user.update` before-hook. On `/email-otp/reset-password` a user is only updated to mark an address
 * nobody had proven as verified: the code proves it now, so whatever got in before goes first, except the password
 * just set (dropUnprovenAccessOf). Here and not in `onPasswordReset`: since 1.7.32 Better Auth marks the address
 * verified before it calls that, so it no longer tells an unproven account from a proven one. If the cleanup fails,
 * the error goes on (a 500): the address stays unverified with its limits, and another reset cleans up. The new
 * password is set by then in any case (Better Auth stored it first), so the audit line is written here.
 */
export async function dropUnprovenAccessBeforeReset(
  update: { emailVerified?: boolean },
  ctx?: { path?: string; body?: unknown; headers?: Headers | null; request?: Request } | null,
) {
  if (ctx?.path !== RESET_PATH || !update.emailVerified) return
  const email = (ctx.body as { email?: unknown } | undefined)?.email
  // The account Better Auth updates: the exact lower-case address, as its findUserByEmail. Not accountByEmail, which
  // could find another row that differs only in case.
  const [target] =
    typeof email === 'string'
      ? await db
          .select({ id: user.id, emailVerified: user.emailVerified })
          .from(user)
          .where(eq(user.email, email.toLowerCase()))
      : []
  // Never mark an address verified without knowing whose access to clean up.
  if (!target) throw new Error('password reset: no account for the address to verify')
  if (target.emailVerified) return
  await recordReset(target.id, ctx.headers)
  if (ctx.request) recorded.add(ctx.request)
  try {
    const [credential] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, target.id), eq(account.providerId, 'credential')))
      .limit(1)
    await dropUnprovenAccessOf(target.id, credential?.id)
  } catch (err) {
    console.error('password reset: cleanup failed after the new password was set', err)
    throw err
  }
}

export const passwordResetHooks = { user: { update: { before: dropUnprovenAccessBeforeReset } } }

/**
 * Better Auth `emailAndPassword.onPasswordReset`: the code was right, the new password is stored, every session
 * already ended (`revokeSessionsOnPasswordReset`) and the address is verified (dropUnprovenAccessBeforeReset cleaned
 * up first). The account's agent setup keys end too: they act as the admin, and the notice says "signed out
 * everywhere" (workspace API keys are integrations and stay). If that fails, the change still goes into the audit
 * log, then the error goes on (a 500).
 */
export async function afterPasswordReset(
  { user: resetUser }: { user: { id: string; email: string } },
  request?: Request,
) {
  try {
    await revokeSetupKeysOf(db, resetUser.id, 'password_reset')
  } catch (err) {
    console.error('password reset: cleanup failed after the new password was set', err)
    throw err
  } finally {
    if (!request || !recorded.has(request)) await recordReset(resetUser.id, request?.headers)
  }
  // Not awaited: the password is changed; a slow or broken mail server must not fail it.
  void emailSender
    .send({ to: resetUser.email, ...passwordChangedEmail(undefined, await localeForEmail(db, resetUser.email)) })
    .catch(err => console.error('password changed email failed', err))
}
