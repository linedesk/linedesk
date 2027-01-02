// What the inbox shows and what is selected: the view, the search, the list, the cursor and the open call.
import type { Call } from '@linedesk/db/types'
import { useEffect, useMemo } from 'react'
import { flushSync } from 'react-dom'
import { useSegmentsByCall } from '../call/segments.ts'
import { matchingInsightCalls } from '../insights/drilldown.ts'
import {
  type CallGroups,
  countsFor,
  groupRepeats,
  listFor,
  sortForList,
  type InboxTab,
  viewForOpened,
} from '../inbox-model.ts'
import { useNow } from '../shell/useNow.ts'
import type { RouteApi } from '../shell/useRoute.ts'
import { useAssistantName, useRows, useRun, useSnapshotValue, useTable } from '../store.tsx'
import { SEARCH_INPUT_ID } from './InboxHead.tsx'
import { matchesSearch } from './search.tsx'
import { useCursor } from './useCursor.ts'

/** Put the caret into the search field, its text selected (rendered by then: the callers flush the render first). */
export function focusInboxSearch() {
  const el = document.getElementById(SEARCH_INPUT_ID) as HTMLInputElement | null
  el?.focus()
  el?.select()
}

/**
 * `me`: the signed-in member's user id (Assigned to me).
 * `impersonating`: an instance admin looks as this user; opening a call does not mark it read for them.
 */
export function useInboxView(nav: RouteApi, me: string | null = null, impersonating = false) {
  const calls = useRows('calls')
  const contacts = useTable('contacts')
  const segments = useSegmentsByCall()
  const assistantName = useAssistantName()
  const now = useNow()
  const run = useRun()
  const bookings = useRows('bookings')
  const insightReady = useSnapshotValue(s =>
    (['calls', 'bookings', 'transcript_segments'] as const).every(
      table => s.synced.has(table) && !s.refreshing.has(table),
    ),
  )
  const { tab, search, insight } = nav // the view and the search live in the URL, so a reload keeps them
  const member = tab === 'member' ? (nav.member ?? null) : null
  const setTabState = (next: InboxTab) => nav.setView({ tab: next, search, member: next === 'member' ? member : null })

  const { list, groups } = useMemo((): { list: Call[]; groups: CallGroups } => {
    if (insight)
      return {
        list: insightReady ? sortForList(matchingInsightCalls(calls, bookings, segments, insight)) : [],
        groups: new Map(),
      }
    if (search !== null) {
      const hits = calls.filter(
        c =>
          !c.deleted_at &&
          matchesSearch(
            {
              call: c,
              contact: c.contact_id ? contacts.get(c.contact_id) : undefined,
              segments: segments.get(c.id) ?? [],
              assistantName,
            },
            search,
          ),
      )
      return { list: sortForList(hits), groups: new Map() }
    }
    // Repeat hang-ups fold into one row in every view (search above lists single calls).
    return groupRepeats(listFor(calls, tab, now, me, member))
  }, [calls, contacts, segments, assistantName, tab, search, now, me, member, bookings, insight, insightReady])
  /** Every call a row stands for: a folded row's repeat calls, else the call alone. */
  const groupOf = (call: Call): Call[] => groups.get(call.id) ?? [call]
  const counts = useMemo(() => countsFor(calls, now, me, member), [calls, now, me, member])
  /** The menu's Inbox badge: the unread dots a person sees in Needs you. */
  const unreadNeedsYou = useMemo(() => {
    const needsYou = groupRepeats(listFor(calls, 'you', now))
    return needsYou.list.filter(c => (needsYou.groups.get(c.id) ?? [c]).some(m => m.unread)).length
  }, [calls, now])
  const liveCall = useMemo(() => listFor(calls, 'you', now).find(c => c.status === 'live'), [calls, now]) // newest live call
  const [cursorId, setCursor] = useCursor(list)
  const onInbox = nav.route === 'calls'
  const openCall = onInbox && nav.callId ? calls.find(c => c.id === nav.callId && !c.deleted_at) : undefined
  const target = onInbox ? (openCall ?? list.find(c => c.id === cursorId)) : undefined

  // A reloaded search keeps its query in the URL; put the caret back into the field.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on the first render
  useEffect(() => {
    if (search !== null && onInbox && !nav.callId) document.getElementById(SEARCH_INPUT_ID)?.focus()
  }, [])

  /** The hash names a call that is not there (deleted, another workspace, a typo). Rows are known once any call is loaded. */
  const missingCall = onInbox && !!nav.callId && calls.length > 0 && !openCall

  /** Show a call full width and mark it read, with the repeat calls its row stands for. */
  function show(call: Call) {
    nav.openCall(call.id)
    setCursor(call.id)
    if (impersonating) return
    for (const c of groupOf(call)) if (c.unread) void run('call.markRead', { callId: c.id })
  }
  /** Open a call from anywhere: also switches to the view it lives in (viewForOpened). */
  function open(call: Call) {
    show(call)
    const next = viewForOpened(call, tab, list)
    if (!insight && search === null && next !== tab) setTabState(next)
  }
  function showById(id: string | null) {
    const call = id ? calls.find(c => c.id === id) : undefined
    if (call) show(call)
    else nav.closeCall()
  }
  function step(by: number) {
    const i = target ? list.indexOf(target) : -1
    const next = list[Math.max(0, Math.min(list.length - 1, i + by))]
    if (next && openCall) show(next)
    else setCursor(next?.id ?? null)
  }
  /** `forMember`: whose calls the `member` view lists. */
  function setTab(next: InboxTab, forMember: string | null = null) {
    if (nav.callId) nav.closeCall()
    else if (!onInbox) nav.go('calls')
    nav.setView({ tab: next, search: null, member: next === 'member' ? forMember : null })
    setCursor(null)
  }
  // The field renders and takes the focus in the same task, so a key typed right after the click goes into it, not
  // to the inbox's shortcuts (as Contacts' search, useContactsPage).
  function openSearch() {
    flushSync(() => {
      if (nav.callId) nav.closeCall()
      else if (!onInbox) nav.go('calls')
      nav.setView({ tab, search: search ?? '', member })
    })
    focusInboxSearch()
  }

  return {
    calls,
    contacts,
    segments,
    list,
    groups,
    groupOf,
    counts,
    unreadNeedsYou,
    liveCall,
    tab,
    member,
    search,
    insight,
    insightReady,
    cursorId,
    openCall,
    target,
    onInbox,
    missingCall,
    setTab,
    setTabState,
    setCursor,
    open,
    showById,
    step,
    openSearch,
    back: nav.closeCall,
    changeSearch: (query: string) => {
      nav.setView({ tab, search: query, member })
      setCursor(null)
    },
    closeSearch: () => {
      nav.setView({ tab, search: null, member })
      setCursor(null)
    },
  }
}
export type InboxView = ReturnType<typeof useInboxView>
