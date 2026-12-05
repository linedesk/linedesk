// An instance admin signs in as a user (docs/architecture.md §12). Both steps are registry
// actions (user.impersonate, impersonation.stop); since an action cannot set cookies, two thin
// routes (impersonation-routes.ts) run them and move Better Auth's session cookie. Sessions are Better Auth's own, created
// with its internal adapter; cookies are signed the way Better Auth signs them.
import { type ImpersonationAccountData, IMPERSONATION_MINUTES, type UserImpersonateData } from '@linedesk/actions'
import { account, member, organization, passkey, session, user } from '@linedesk/db'
import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm'
import { auth } from './auth.ts'
import { db } from './db.ts'
import { type Handler, Forbidden, Reject } from './handler-context.ts'
import { isInstanceAdmin } from './instance-admin.ts'
import { personalKeysOf } from './personal-keys.ts'

export const IMPERSONATION_SEC = IMPERSONATION_MINUTES * 60

/** The actions that only run through the routes in impersonation-routes.ts: they need cookies set. */
export const COOKIE_ACTIONS: readonly string[] = ['user.impersonate', 'impersonation.stop']

/** Only an impersonated session has impersonation:stop (context.ts), so this is a safety net. */
const NOT_IMPERSONATING = 'you are not signed in as another user'

type ImpersonateInput = { userId: string; reason: string; workspaceId?: string }

export const impersonationHandlers: Record<string, Handler> = {
  'user.impersonate': async ({ tx, actor, onRollback }, input: ImpersonateInput) => {
    if (actor.impersonation) throw new Reject('return to your own account first')
    if (input.userId === actor.actorId) throw new Reject('you cannot sign in as yourself')
    const [target] = await tx.select().from(user).where(eq(user.id, input.userId))
    if (!target) throw new Reject('user not found')
    if (target.disabledAt) throw new Reject('this user is disabled')
    if (isInstanceAdmin(target)) throw new Forbidden('you cannot sign in as another instance admin')
    // The workspace asked for (Server admin › Workspaces › Sign in as owner) only when the user is a member of it.
    const [first] = await tx
      .select({ workspaceId: member.organizationId, name: organization.name })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        input.workspaceId
          ? and(eq(member.userId, target.id), eq(member.organizationId, input.workspaceId))
          : eq(member.userId, target.id),
      )
      .orderBy(asc(member.createdAt))
      .limit(1)
    if (input.workspaceId && !first) throw new Reject('this user is not a member of that workspace')
    const expiresAt = new Date(Date.now() + IMPERSONATION_SEC * 1000)
    // Better Auth's own session on its own connection, committed now; removed again if the command does not commit.
    const { internalAdapter } = await auth.$context
    const created = await internalAdapter.createSession(
      target.id,
      true,
      { impersonatedBy: actor.actorId, expiresAt, activeOrganizationId: first?.workspaceId ?? null },
      true,
    )
    onRollback?.(async () => {
      await db.delete(session).where(eq(session.id, created.id))
      return 'the session was removed again'
    })
    const data: UserImpersonateData = {
      sessionId: created.id,
      userId: target.id,
      workspaceId: first?.workspaceId ?? null,
      expiresAt: expiresAt.toISOString(),
      // Whom it was, in the audit log, filed under the workspace it opened in.
      subject: { email: target.email, workspaceId: first?.workspaceId ?? null },
    }
    return { rows: {}, data }
  },

  'impersonation.stop': async ({ tx, actor }) => {
    if (!actor.impersonation) throw new Reject(NOT_IMPERSONATING)
    await tx.delete(session).where(eq(session.id, actor.impersonation.sessionId))
    return { rows: {}, data: { userId: actor.actorId, impersonatedBy: actor.impersonation.by } }
  },

  // Edits on or off for this impersonation only: its own session row, never another (impersonation-guard.ts).
  'impersonation.setEdits': async ({ tx, actor, now }, input: { on: boolean }) => {
    if (!actor.impersonation) throw new Reject(NOT_IMPERSONATING)
    await tx
      .update(session)
      .set({ impersonationEditsAt: input.on ? new Date(now) : null })
      .where(and(eq(session.id, actor.impersonation.sessionId), eq(session.impersonatedBy, actor.impersonation.by)))
    return { rows: {}, data: { on: input.on, impersonatedBy: actor.impersonation.by } }
  },

  // The person's Account settings as they see them, read-only (actions/admin.ts): the columns the page shows, never a
  // token, password, IP address or key; sessions and passkeys numbered instead of their own ids.
  'impersonation.account': async ({ tx, actor, now }) => {
    if (!actor.impersonation) throw new Reject(NOT_IMPERSONATING)
    const userId = actor.actorId
    const [person] = await tx
      .select({ name: user.name, email: user.email, emailVerified: user.emailVerified, locale: user.locale })
      .from(user)
      .where(eq(user.id, userId))
    if (!person) throw new Reject(NOT_IMPERSONATING)
    const [accounts, sessions, passkeys, keys] = await Promise.all([
      tx.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId)),
      tx
        .select({ userAgent: session.userAgent, updatedAt: session.updatedAt })
        .from(session)
        .where(and(eq(session.userId, userId), isNull(session.impersonatedBy), gt(session.expiresAt, new Date(now))))
        .orderBy(desc(session.updatedAt)),
      tx
        .select({ name: passkey.name, deviceType: passkey.deviceType, createdAt: passkey.createdAt })
        .from(passkey)
        .where(eq(passkey.userId, userId))
        .orderBy(desc(passkey.createdAt)),
      personalKeysOf(tx, userId),
    ])
    const data: ImpersonationAccountData = {
      user: { ...person, locale: person.locale ?? null },
      accounts,
      sessions: sessions.map((s, i) => ({
        id: `s${i + 1}`,
        userAgent: s.userAgent,
        updatedAt: s.updatedAt.toISOString(),
      })),
      passkeys: passkeys.map((p, i) => ({
        id: `p${i + 1}`,
        name: p.name,
        deviceType: p.deviceType,
        createdAt: p.createdAt?.toISOString() ?? null,
      })),
      // Ids of this answer, as for sessions and passkeys: nothing in it names a real row.
      personalKeys: keys.map((key, i) => ({ ...key, id: `k${i + 1}` })),
    }
    return { rows: {}, data }
  },
}
