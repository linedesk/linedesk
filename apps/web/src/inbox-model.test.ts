import type { Call, TranscriptSegment } from '@linedesk/db/types'
import { describe, expect, it } from 'vitest'
import { whenLabel } from './time.ts'
import {
  answeredByLabel,
  callBackNumber,
  callerName,
  visibleSplits,
  callStatus,
  countsFor,
  groupRepeats,
  transferText,
  listFor,
  repeatLabel,
  resolveCursor,
  statusLabel,
  tabOf,
  viewForOpened,
} from './inbox-model.ts'

const now = new Date('2026-11-10T12:00:00Z')
const call = (over: Partial<Call>) =>
  ({
    id: 'c',
    status: 'completed',
    outcome: 'answered',
    urgency: 'normal',
    inbox_state: 'open',
    reminder_at: null,
    reminder_label: null,
    deleted_at: null,
    started_at: '2026-11-10 10:00:00+00',
    from_number: '+15035550100',
    direction: 'in',
    action_items: [],
    ...over,
  }) as Call

describe('inbox views', () => {
  it('puts calls where a person has to act in Needs you', () => {
    for (const c of [
      call({ status: 'live' }),
      call({ urgency: 'urgent', outcome: 'booked' }),
      call({ outcome: 'callback' }),
      call({ outcome: 'message' }),
      call({ outcome: 'hangup' }),
    ]) {
      expect(tabOf(c, now)).toBe('you')
    }
  })
  it('sorts the rest into Handled, Spam, Reminders and Done', () => {
    expect(tabOf(call({ outcome: 'booked' }), now)).toBe('ai')
    expect(tabOf(call({ outcome: 'spam', urgency: 'urgent' }), now)).toBe('spam')
    expect(tabOf(call({ outcome: 'callback', reminder_at: '2026-11-10T13:00:00.000Z' }), now)).toBe('reminders')
    expect(tabOf(call({ outcome: 'callback', reminder_at: '2026-11-10 11:00:00+00' }), now)).toBe('you') // reminder passed
    expect(tabOf(call({ outcome: 'callback', inbox_state: 'done' }), now)).toBe('done')
  })
  it('never puts a test call from the app in Needs you, and gives it no task (us-44)', () => {
    const test = call({ source: 'test', from_number: 'browser', outcome: 'callback', urgency: 'urgent' })
    expect(tabOf(test, now)).toBe('ai')
    expect(tabOf({ ...test, status: 'live' }, now)).toBe('ai')
    expect(tabOf({ ...test, outcome: 'message', action_items: [{ text: 'Call Tom back' }] }, now)).toBe('ai')
    // It stays visible (All, Handled), and Done and Reminders still apply.
    expect(listFor([test], 'all', now).map(c => c.id)).toEqual(['c'])
    expect(countsFor([test], now)).toMatchObject({ all: 1, you: 0, ai: 1, unassigned: 0 })
    expect(tabOf({ ...test, inbox_state: 'done' }, now)).toBe('done')
    // No "Urgent callback", no next step: what happened, quietly.
    expect(statusLabel(test, 'all', 'Maya', now)).toEqual({ text: 'Resolved by Maya', tone: 'quiet' })
    expect(
      statusLabel({ ...test, urgency: 'normal', action_items: [{ text: 'Call Tom back' }] }, 'all', 'Maya', now),
    ).toEqual({ text: 'Resolved by Maya', tone: 'quiet' })
    expect(statusLabel({ ...test, outcome: 'hangup' }, 'all', 'Maya', now).tone).toBe('quiet')
  })
  it('lists newest first with live calls on top and hides deleted calls', () => {
    const calls = [
      call({ id: 'old', outcome: 'callback', started_at: '2026-11-10 08:00:00+00' }),
      call({ id: 'live', status: 'live', started_at: '2026-11-10 07:00:00+00' }),
      call({ id: 'new', outcome: 'callback' }),
      call({ id: 'gone', outcome: 'callback', deleted_at: '2026-11-10 11:00:00+00' }),
    ]
    expect(listFor(calls, 'you', now).map(c => c.id)).toEqual(['live', 'new', 'old'])
    expect(countsFor(calls, now).you).toBe(3)
    expect(listFor(calls, 'all', now).map(c => c.id)).toEqual(['live', 'new', 'old'])
    expect(countsFor(calls, now).all).toBe(3)
  })
})

describe('order', () => {
  const at = (hour: number) => `2026-11-10 ${String(hour).padStart(2, '0')}:00:00+00`
  it('lists every view newest first, urgent calls included; a live call stays on top', () => {
    const calls = [
      call({ id: 'urgent', outcome: 'callback', urgency: 'urgent', from_number: '+5', started_at: at(7) }),
      call({ id: 'hangup', outcome: 'hangup', from_number: '+1', started_at: at(11) }),
      call({ id: 'live', status: 'live', outcome: null, from_number: '+6', started_at: at(6) }),
      call({ id: 'message', outcome: 'message', from_number: '+2', started_at: at(10) }),
      call({ id: 'yesterday', outcome: 'callback', from_number: '+3', started_at: '2026-11-09 23:00:00+00' }),
      call({ id: 'handled-old', outcome: 'booked', started_at: at(8) }),
      call({ id: 'handled-new', outcome: 'answered', started_at: at(10) }),
    ]
    expect(listFor(calls, 'you', now).map(c => c.id)).toEqual(['live', 'hangup', 'message', 'urgent', 'yesterday'])
    expect(listFor(calls, 'ai', now).map(c => c.id)).toEqual(['handled-new', 'handled-old'])
  })
})

const agentSaid = { speaker: 'agent', text: 'Brightwater, this is Maya.', at_ms: 500 } as TranscriptSegment
const systemLine = { speaker: 'system', text: 'Missed', at_ms: 0 } as TranscriptSegment

describe('call status', () => {
  it('tells a missed call (nobody answered) from a hang-up after the greeting', () => {
    expect(callStatus(call({ outcome: 'hangup' }), [systemLine])).toBe('missed')
    expect(callStatus(call({ outcome: 'hangup' }), [agentSaid])).toBe('hungUp')
    expect(callStatus(call({ outcome: 'message' }), [agentSaid])).toBe('answered')
    expect(callStatus(call({ status: 'live', outcome: null }), [])).toBe('live')
  })
  it('says the same in the call header', () => {
    expect(answeredByLabel(call({ outcome: 'hangup' }), [systemLine], 'Maya')).toBe('Missed')
    expect(answeredByLabel(call({ outcome: 'hangup' }), [agentSaid], 'Maya')).toBe('Answered by Maya, caller hung up')
    expect(answeredByLabel(call({ outcome: 'callback' }), [agentSaid], 'Maya')).toBe('Answered by Maya')
  })
})

describe('repeat calls', () => {
  const at = (hour: number) => `2026-11-10 ${String(hour).padStart(2, '0')}:00:00+00`
  it('folds hang-ups from one number into one row, the newest', () => {
    const calls = [1, 2, 3, 4].map(h => call({ id: `h${h}`, outcome: 'hangup', started_at: at(h) }))
    const { list, groups } = groupRepeats(listFor(calls, 'you', now))
    expect(list.map(c => c.id)).toEqual(['h4'])
    expect(groups.get('h4')?.map(c => c.id)).toEqual(['h4', 'h3', 'h2', 'h1'])
    expect(countsFor(calls, now).you).toBe(1)
  })
  it('folds hang-ups into the real call from the same number, and keeps other numbers and real calls apart', () => {
    const calls = [
      call({ id: 'leak', outcome: 'callback', started_at: at(8) }),
      call({ id: 'hang', outcome: 'hangup', started_at: at(9) }),
      call({ id: 'quote', outcome: 'message', started_at: at(7) }),
      call({ id: 'other', outcome: 'hangup', from_number: '+15035550199', started_at: at(6) }),
      call({ id: 'live', status: 'live', outcome: null, started_at: at(10) }),
    ]
    const { list, groups } = groupRepeats(listFor(calls, 'you', now))
    expect(list.map(c => c.id)).toEqual(['live', 'leak', 'quote', 'other'])
    expect(groups.get('leak')?.map(c => c.id)).toEqual(['leak', 'hang'])
    expect(groups.size).toBe(1)
  })
  it('folds the same way in every view, and every view counts rows', () => {
    const reminder = '2026-11-11T09:00:00.000Z'
    const sets: [view: 'done' | 'reminders' | 'mine' | 'unassigned', over: Partial<Call>][] = [
      ['done', { inbox_state: 'done' }],
      ['reminders', { reminder_at: reminder }],
      ['mine', { assignee_id: 'u1' }],
      ['unassigned', {}],
    ]
    for (const [view, over] of sets) {
      const calls = [
        call({ id: 'leak', outcome: 'callback', started_at: at(8), ...over }),
        call({ id: 'hang1', outcome: 'hangup', started_at: at(9), ...over }),
        call({ id: 'hang2', outcome: 'hangup', started_at: at(7), ...over }),
        call({ id: 'other', outcome: 'hangup', from_number: '+15035550199', started_at: at(6), ...over }),
      ]
      const { list, groups } = groupRepeats(listFor(calls, view, now, 'u1'))
      expect(list.map(c => c.id).sort(), view).toEqual(['leak', 'other'])
      // The row is the call with the issue; the hang-ups ride along, so an action on the row reaches them all.
      expect(
        groups.get('leak')?.map(c => c.id),
        view,
      ).toEqual(['leak', 'hang1', 'hang2'])
      expect(countsFor(calls, now, 'u1')[view], view).toBe(2)
    }
  })
  it('folds nothing in Handled and Spam: only hang-ups fold, and they are never there', () => {
    const calls = [
      call({ id: 'a1', started_at: at(8) }),
      call({ id: 'a2', started_at: at(9) }),
      call({ id: 's1', outcome: 'spam', started_at: at(8) }),
      call({ id: 's2', outcome: 'spam', started_at: at(9) }),
    ]
    for (const view of ['ai', 'spam'] as const) {
      expect(groupRepeats(listFor(calls, view, now)).groups.size, view).toBe(0)
      expect(countsFor(calls, now)[view], view).toBe(2)
    }
  })
})

describe('status column', () => {
  const label = (over: Partial<Call>, tab: 'you' | 'ai' = 'you') => statusLabel(call(over), tab, 'Maya', now)
  it('shows what matters most', () => {
    expect(
      label({ outcome: 'callback', reminder_at: '2026-11-10T13:00:00.000Z', reminder_label: 'Later today' }),
    ).toEqual({ text: whenLabel(new Date('2026-11-10T13:00:00.000Z'), now), tone: 'neutral' }) // the time, not the label it was set with
    expect(label({ outcome: 'callback', urgency: 'urgent' })).toEqual({ text: 'Urgent callback', tone: 'danger' })
    expect(label({ outcome: 'hangup' })).toEqual({ text: 'Missed', tone: 'danger' }) // nobody answered: no assistant turn
    expect(statusLabel(call({ outcome: 'hangup' }), 'you', 'Maya', now, [agentSaid])).toEqual({
      text: 'Hung up',
      tone: 'quiet',
    })
    expect(label({ outcome: 'booked' }, 'ai')).toEqual({ text: 'Resolved by Maya', tone: 'quiet' }) // no booking UI in v1
    expect(label({ outcome: 'spam' })).toEqual({ text: 'Blocked', tone: 'neutral' })
    expect(label({ outcome: 'callback', action_items: [{ text: 'Call back' }] })).toEqual({
      text: 'Call back',
      tone: 'next',
    })
    expect(label({ outcome: 'answered' }, 'ai')).toEqual({ text: 'Resolved by Maya', tone: 'quiet' })
  })
  it('drops the reminder label once the reminder has passed', () => {
    expect(
      label({ outcome: 'callback', reminder_at: '2026-11-10 11:00:00+00', reminder_label: 'Later today' }).text,
    ).toBe('Follow-up')
  })
})

describe('cursor', () => {
  const before = ['a', 'b', 'c', 'd']
  it('stays on the same call when rows are added or reordered', () => {
    expect(resolveCursor(['new', 'c', 'a', 'b', 'd'], 'c', before)).toBe('c')
  })
  it('moves to the former neighbour when its row is gone: the next one first, then the previous', () => {
    expect(resolveCursor(['a', 'c', 'd'], 'b', before)).toBe('c')
    expect(resolveCursor(['a', 'b', 'c'], 'd', before)).toBe('c')
    expect(resolveCursor(['a', 'd'], 'b', before)).toBe('d')
  })
  it('starts on the first row and is empty for an empty list', () => {
    expect(resolveCursor(['a', 'b'], null, [])).toBe('a')
    expect(resolveCursor(['x', 'y'], 'gone', before)).toBe('x')
    expect(resolveCursor([], 'a', before)).toBeNull()
  })
})

describe('reminders view', () => {
  it('lists reminders by when they come back, soonest first', () => {
    const calls = [
      call({
        id: 'next-week',
        outcome: 'callback',
        reminder_at: '2026-11-16T16:00:00.000Z',
        started_at: '2026-11-10 11:00:00+00',
      }),
      call({
        id: 'later-today',
        outcome: 'message',
        reminder_at: '2026-11-10T15:00:00.000Z',
        started_at: '2026-11-03 09:00:00+00',
      }),
      call({
        id: 'tomorrow',
        outcome: 'booked',
        reminder_at: '2026-11-11T16:00:00.000Z',
        started_at: '2026-11-09 09:00:00+00',
      }),
      call({ id: 'passed', outcome: 'callback', reminder_at: '2026-11-10T09:00:00.000Z' }),
    ]
    expect(listFor(calls, 'reminders', now).map(c => c.id)).toEqual(['later-today', 'tomorrow', 'next-week'])
  })
})

describe('assigned to me', () => {
  it('lists the open calls assigned to the signed-in member, in any view but done and spam', () => {
    const calls = [
      call({ id: 'mine-needs-you', outcome: 'callback', assignee_id: 'u1' }),
      call({ id: 'mine-handled', assignee_id: 'u1' }),
      call({ id: 'mine-done', inbox_state: 'done', assignee_id: 'u1' }),
      call({ id: 'mine-spam', outcome: 'spam', assignee_id: 'u1' }),
      call({ id: 'theirs', outcome: 'callback', assignee_id: 'u2' }),
      call({ id: 'nobody', outcome: 'callback' }),
    ]
    expect(
      listFor(calls, 'mine', now, 'u1')
        .map(c => c.id)
        .sort(),
    ).toEqual(['mine-handled', 'mine-needs-you'])
    expect(countsFor(calls, now, 'u1').mine).toBe(2)
    expect(listFor(calls, 'mine', now, null)).toEqual([])
    // The call keeps its own view too: assigning does not move it.
    expect(tabOf(calls[0]!, now)).toBe('you')
  })
})

describe('transferText', () => {
  it('says how the transfer went, and nothing without one', () => {
    expect(transferText({ transfer_to: '+15035550199', transfer_result: 'connected' })).toBe(
      'Transferred to +1 503 555 0199',
    )
    expect(transferText({ transfer_to: '+15035550199', transfer_name: 'Mike', transfer_result: 'connected' })).toBe(
      'Transferred to Mike (+1 503 555 0199)',
    )
    expect(transferText({ transfer_to: '+15035550199', transfer_result: 'not_answered' })).toBe('Transfer not answered')
    expect(transferText({ transfer_to: '+15035550199', transfer_result: 'declined' })).toBe(
      'Transfer declined by +1 503 555 0199',
    )
    expect(transferText({ transfer_to: null, transfer_result: null })).toBeNull()
  })
})

describe('opening a call', () => {
  const now = new Date('2026-11-11T12:00:00Z')
  it('keeps a view that lists it (Assigned to me), else goes to its own view', () => {
    const urgent = call({ id: 'c1', urgency: 'urgent' })
    expect(viewForOpened(urgent, 'mine', [urgent], now)).toBe('mine')
    expect(viewForOpened(urgent, 'done', [], now)).toBe('you')
  })
})

describe('visibleSplits', () => {
  const none = { all: 0, you: 0, ai: 0, spam: 0, reminders: 0, done: 0, mine: 0, member: 0, unassigned: 0 }
  it('shows Spam only while there is a spam call or the view is open', () => {
    expect(visibleSplits(none, 'all')).toEqual(['all', 'you', 'ai'])
    expect(visibleSplits({ ...none, spam: 1 }, 'all')).toEqual(['all', 'you', 'ai', 'spam'])
    expect(visibleSplits(none, 'spam')).toEqual(['all', 'you', 'ai', 'spam'])
  })
})

describe('call back', () => {
  it('dials the caller back only when the number is known and not spam or blocked', () => {
    expect(callBackNumber(call({}))).toBe('+15035550100')
    expect(callBackNumber(call({ from_number: 'anonymous' }))).toBeNull()
    expect(callBackNumber(call({ from_number: '' }))).toBeNull()
    expect(callBackNumber(call({ outcome: 'spam' }))).toBeNull()
    expect(callBackNumber(call({ spam_likely: true }))).toBeNull()
    expect(callBackNumber(call({}), { blocked_at: '2026-11-10 10:00:00+00' })).toBeNull()
    expect(callBackNumber(call({}), { blocked_at: null })).toBe('+15035550100')
  })
})

describe('outgoing calls', () => {
  // Stored with the business's own number as `from_number` (the caller ID) and the person called as `to_number`.
  const out = (id: string, to: string, over: Partial<Call> = {}) =>
    call({ id, direction: 'out', from_number: '+15035550142', to_number: to, ...over })

  it('Call back dials the person who was called, never the own number', () => {
    expect(callBackNumber(out('o', '+15035550148'))).toBe('+15035550148')
  })
  it('without a name, shows the number that was called', () => {
    expect(callerName(out('o', '+15035550148'))).toBe('+1 503 555 0148')
  })
  it('unanswered calls to different people keep their own rows', () => {
    const calls = [
      out('a', '+15035550148', { outcome: 'hangup' }),
      out('b', '+15035550166', { outcome: 'hangup' }),
      out('b2', '+15035550166', { outcome: 'hangup', started_at: '2026-11-10 09:00:00+00' }),
    ]
    const { list, groups } = groupRepeats(calls)
    expect(list.map(c => c.id)).toEqual(['a', 'b'])
    expect(groups.get('b')?.map(c => c.id)).toEqual(['b', 'b2'])
  })
  // An action on a row reaches every call it stands for, so a call to someone never rides along on their own call.
  const needsYou = (calls: Call[]) => groupRepeats(listFor(calls, 'you', now))
  const person = '+15035550148'
  it('an unanswered call to someone keeps its own row next to their incoming request', () => {
    const calls = [
      out('tried', person, { outcome: 'hangup', started_at: '2026-11-10 11:00:00+00' }),
      call({ id: 'request', from_number: person, outcome: 'callback' }),
    ]
    const { list, groups } = needsYou(calls)
    expect(list.map(c => c.id)).toEqual(['tried', 'request'])
    expect(groups.size).toBe(0)
    expect(countsFor(calls, now).you).toBe(2)
  })
  it('an incoming hang-up keeps its own row next to a call to the same person', () => {
    const calls = [
      call({ id: 'missed', from_number: person, outcome: 'hangup', started_at: '2026-11-10 11:00:00+00' }),
      out('reached', person, { outcome: 'message' }),
    ]
    const { list, groups } = needsYou(calls)
    expect(list.map(c => c.id)).toEqual(['missed', 'reached'])
    expect(groups.size).toBe(0)
    expect(countsFor(calls, now).you).toBe(2)
  })
  it('repeats fold per direction, also when both directions have some', () => {
    const calls = [
      out('o1', person, { outcome: 'hangup', started_at: '2026-11-10 11:00:00+00' }),
      call({ id: 'i1', from_number: person, outcome: 'hangup', started_at: '2026-11-10 10:30:00+00' }),
      out('o2', person, { outcome: 'hangup', started_at: '2026-11-10 10:00:00+00' }),
      call({ id: 'i2', from_number: person, outcome: 'hangup', started_at: '2026-11-10 09:30:00+00' }),
    ]
    const { list, groups } = needsYou(calls)
    expect(list.map(c => c.id)).toEqual(['o1', 'i1'])
    expect(groups.get('o1')?.map(c => c.id)).toEqual(['o1', 'o2'])
    expect(groups.get('i1')?.map(c => c.id)).toEqual(['i1', 'i2'])
  })
  it('counts calls to the number, not from it', () => {
    expect(repeatLabel(out('o', person), 2)).toBe('2 calls to this number')
    expect(repeatLabel(call({}), 2)).toBe('2 calls from this number')
  })
})
