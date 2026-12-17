// contact.merge: two contacts that are one person become one. The kept contact gets the details the
// member picked, the other one's calls and bookings move to it, and the other one is deleted with
// `merged_into` set, so a later call from its number lands on the kept contact (handlers.ts, openCall).
import { bookings, calls, contacts, type Tx } from '@linedesk/db'
import type { Contact } from '@linedesk/db/types'
import { and, eq } from 'drizzle-orm'
import { type Handler, lockContactMerge, Reject } from './handler-context.ts'

type MergeInput = {
  keepId: string
  mergeId: string
  name?: string | null
  company?: string | null
  email?: string | null
  address?: string | null
  note?: string | null
}

async function liveContact(tx: Tx, workspaceId: string, contactId: string) {
  const [contact] = await tx
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.workspace_id, workspaceId)))
  if (!contact || contact.deleted_at || contact.merged_into) throw Reject.t('server.api.contactNotFound')
  return contact
}

const given = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

/**
 * Who gave the kept name: the contact it was picked from keeps its source (a caller's name stays a caller's),
 * a name the member typed is the team's.
 */
function mergedNameSource(name: string | null, keep: Contact, merged: Contact): Contact['name_source'] {
  if (!name?.trim()) return null
  const from = [keep, merged].find(c => c.name === name)
  return from ? from.name_source : 'member'
}

export const contactMergeHandlers: Record<string, Handler> = {
  'contact.merge': async ({ tx, actor, now }, { keepId, mergeId, ...fields }: MergeInput) => {
    if (!actor.workspaceId) throw Reject.t('server.api.noWorkspace')
    if (keepId === mergeId) throw Reject.t('server.api.pickTwoDifferentContacts')
    // Serialize merges in this workspace before reading contact state without taking early contact row locks
    // (which would invert the calls -> contacts lock order used by call.finish).
    await lockContactMerge(tx, actor.workspaceId)
    const keep = await liveContact(tx, actor.workspaceId, keepId)
    const merged = await liveContact(tx, actor.workspaceId, mergeId)
    const movedCalls = await tx
      .update(calls)
      .set({ contact_id: keep.id })
      .where(and(eq(calls.workspace_id, actor.workspaceId), eq(calls.contact_id, merged.id)))
      .returning()
    const movedBookings = await tx
      .update(bookings)
      .set({ contact_id: keep.id })
      .where(and(eq(bookings.workspace_id, actor.workspaceId), eq(bookings.contact_id, merged.id)))
      .returning()
    // Contacts merged into the other one before now point at the kept one: one step from any old number.
    const repointed = await tx
      .update(contacts)
      .set({ merged_into: keep.id })
      .where(and(eq(contacts.workspace_id, actor.workspaceId), eq(contacts.merged_into, merged.id)))
      .returning()
    const [gone] = await tx
      .update(contacts)
      .set({ deleted_at: now, merged_into: keep.id })
      .where(and(eq(contacts.workspace_id, actor.workspaceId), eq(contacts.id, merged.id)))
      .returning()
    // Blocked stays blocked: a caller blocked under either number is still unwanted.
    const [kept] = await tx
      .update(contacts)
      .set({
        ...given(fields),
        ...(fields.name !== undefined && { name_source: mergedNameSource(fields.name, keep, merged) }),
        blocked_at: keep.blocked_at ?? merged.blocked_at,
      })
      .where(and(eq(contacts.workspace_id, actor.workspaceId), eq(contacts.id, keep.id)))
      .returning()
    return {
      rows: { contacts: [kept!, gone!, ...repointed], calls: movedCalls, bookings: movedBookings },
      data: { contactId: kept!.id, movedCalls: movedCalls.length },
    }
  },
}
