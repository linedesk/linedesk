// Support access: an instance admin signed in as this user (docs/architecture.md §12). The server refuses every write
// but inbox triage and API keys then (apps/api/src/impersonation-guard.ts), and the person's own account (profile,
// sign-in, sessions, invitations). The app says so calmly instead of offering what would be refused.
// ImpersonationFrame provides it around the whole signed-in app.
import { createContext, useContext } from 'react'
import { i18n } from './i18n/index.tsx'

/** Support access that is read-only: an instance admin signed in as another user, edits not allowed (LIN-708). */
export const SupportAccessContext = createContext(false)
/** Any support access, also with edits allowed: the person's own account (sign-in, profile) stays theirs. */
export const ImpersonatingContext = createContext(false)

/** Whether this tab is an instance admin's read-only support access; with edits allowed it works as the user. */
export const useSupportAccess = () => useContext(SupportAccessContext)
/** Whether this tab is an instance admin's support access at all, with or without edits. */
export const useImpersonating = () => useContext(ImpersonatingContext)

/**
 * Why Connect (a calendar, a mailbox, an app) is disabled here: during any support access, also with edits allowed, the
 * server refuses it (calendar-connections.ts, mail-connections.ts, app-connections.ts: the admin's own account would land
 * in the person's workspace). Null in the person's own session. The buttons show, disabled, with this as their note.
 */
export function useConnectBlocked(): string | null {
  return useImpersonating() ? i18n().t('settings.readOnly.supportAccess') : null
}
