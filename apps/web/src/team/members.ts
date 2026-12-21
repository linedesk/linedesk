// The workspace's members from the local store (workspace_members: name, picture version, role; no emails),
// so assigning works at once and offline. Kept in step with the team by the server.
import { avatarUrlOf } from '@linedesk/actions'
import type { WorkspaceMember } from '@linedesk/db/types'
import { useLocale } from '@linedesk/i18n/react'
import { useMemo } from 'react'
import { useRows } from '../store.tsx'
import { compareNames } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'

/** Every member, by name in the active language; disabled accounts included (calls they had still show who). */
export function useMembers(): WorkspaceMember[] {
  const rows = useRows('workspace_members')
  const locale = useLocale()
  return useMemo(() => [...rows].sort((a, b) => compareNames(memberLabel(a), memberLabel(b), locale)), [rows, locale])
}

/** The members a call can be assigned to: not disabled. */
export function useAssignableMembers(): WorkspaceMember[] {
  const members = useMembers()
  return useMemo(() => members.filter(m => !m.disabled), [members])
}

export function useMember(userId: string | null): WorkspaceMember | undefined {
  const members = useRows('workspace_members')
  return userId ? members.find(m => m.user_id === userId) : undefined
}

/**
 * A member's name; one without a name reads as their email where the screen knows it (the local store has no emails),
 * else (or not synced yet) "A teammate".
 */
export const memberLabel = (m: Pick<WorkspaceMember, 'name'> | undefined, email?: string) =>
  m?.name.trim() || email || i18n().t('team.invite.aTeammate')

/** A member's profile picture (Account settings › Profile), null without one: the initials show. */
export const memberAvatar = (m: Pick<WorkspaceMember, 'user_id' | 'avatar_version'> | undefined) =>
  m ? avatarUrlOf(m.user_id, m.avatar_version) : null

/** The first name, for short labels ("Assign to Sam"). */
export const firstName = (m: Pick<WorkspaceMember, 'name'> | undefined) => memberLabel(m).split(/\s+/)[0]!

/**
 * Assigning exists only once the workspace has a second member: alone there is nobody to hand a call
 * to, so every assign control, view and mark is hidden. Follows the members as they join or leave.
 */
export function useCanAssign(): boolean {
  return useAssignableMembers().length > 1
}
