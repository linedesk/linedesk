// Outbound calls page (LIN-873): who gets it, New call's input to call.dial, instructions to a running call through
// call.guide and the log of the instructions sent.
import type { Call, TranscriptSegment } from '@linedesk/db/types'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const sent = vi.hoisted(() => [] as { name: string; input: object }[])
const answer = vi.hoisted(() => ({ refuse: null as string | null }))
vi.mock('../settings/settings-api.ts', () => ({
  callAction: async (name: string, input: object) => {
    sent.push({ name, input })
    if (answer.refuse) throw new Error(answer.refuse)
    return name === 'call.dial'
      ? { room: 'outbound-1', to: (input as { to: string }).to, from: '+15035550100', assistantId: 'as_1' }
      : { callId: (input as { callId: string }).callId, at: '2026-11-28T10:00:00Z' }
  },
}))
vi.mock('../auth.ts', () => ({ auth: { useSession: () => ({ data: { user: { name: 'Mike Brennan' } } }) } }))
vi.mock('../shell/WorkspaceMenu.tsx', () => ({ WorkspaceMenu: () => null }))
vi.mock('../feedback/HelpMenu.tsx', () => ({ HelpMenu: () => null }))
vi.mock('../brand.ts', async importOriginal => ({
  ...(await importOriginal<object>()),
  useBrand: () => ({ starPrompt: false, starCount: null }),
}))

const {
  dialInput,
  goalOf,
  goalOfChain,
  instructionLog,
  outboundAccess,
  outboundCallIdOf,
  outboundCalls,
  retryPresetLabel,
} = await import('./model.ts')
const { dial, sendGuide } = await import('./outbound-api.ts')
const { Nav } = await import('../shell/Nav.tsx')

const store = new Map<string, string>()
beforeEach(() => {
  sent.length = 0
  answer.refuse = null
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})

const owner = { permissions: ['call:read', 'call:dial'] }
const member = { permissions: ['call:read'] }
const on = { data: { outboundCallsEnabled: true }, error: null }
const off = { data: { outboundCallsEnabled: false }, error: null }

describe('who gets the Outbound calls page', () => {
  test('owners and admins once a server admin turned outbound calls on', () => {
    expect(outboundAccess(owner, on)).toBe('on')
    expect(outboundAccess(owner, off)).toBe('off')
    // An older API without the flag: off.
    expect(outboundAccess(owner, { data: {}, error: null })).toBe('off')
  })
  test('never members, also while signed in as someone else; unknown while the settings load', () => {
    expect(outboundAccess(member, on)).toBe('off')
    expect(outboundAccess({ ...owner, impersonation: { edits: false } } as typeof owner, on)).toBe('on')
    expect(outboundAccess(owner, { data: undefined, error: null })).toBe('loading')
    expect(outboundAccess(owner, { data: undefined, error: 'failed' })).toBe('off')
  })

  const nav = (outboundCalls: boolean) =>
    renderToStaticMarkup(
      <Nav
        open
        docked
        route="calls"
        tab="you"
        unreadCount={0}
        reminderCount={0}
        mineCount={null}
        unassignedCount={null}
        reviewCount={null}
        outboundCalls={outboundCalls}
        workspaceName="Brightwater Plumbing & Heating"
        workspaceId="ws_1"
        toast={() => {}}
        invitations={[]}
        onInvitationsChanged={() => {}}
        onInbox={() => {}}
        onPage={() => {}}
        isInstanceAdmin={false}
        onHelp={() => {}}
        onSignOut={() => {}}
        onClose={() => {}}
      />,
    )
  test('the navigation shows Outbound calls only when the page is on', () => {
    expect(nav(true)).toContain('Outbound calls')
    expect(nav(false)).not.toContain('Outbound calls')
  })
})

test('one call open is #outbound/<id>; the list holds real outbound calls only, newest first', () => {
  expect(outboundCallIdOf('#outbound/call_1')).toBe('call_1')
  expect(outboundCallIdOf('#outbound')).toBeNull()
  expect(outboundCallIdOf('#contacts/call_1')).toBeNull()
  const call = (id: string, over: Partial<Call>) =>
    ({ id, direction: 'out', source: 'phone', deleted_at: null, started_at: '2026-11-28T10:00:00Z', ...over }) as Call
  const list = outboundCalls([
    call('old', { started_at: '2026-11-27T10:00:00Z' }),
    call('in', { direction: 'in' }),
    call('test', { source: 'test' }),
    call('gone', { deleted_at: '2026-11-28T11:00:00Z' }),
    call('new', {}),
  ])
  expect(list.map(c => c.id)).toEqual(['new', 'old'])
})

describe('New call', () => {
  const form = {
    to: '+15035550186',
    goal: 'Ask if Monday at 8 AM still works for the install.',
    firstSentence: 'Hello, this is Maya from Brightwater Plumbing.',
    assistantId: '',
    retry: 'none' as const,
  }
  test('says what is missing, under its field', () => {
    expect(dialInput({ ...form, to: '' })).toMatchObject({ problem: { field: 'to' } })
    expect(dialInput({ ...form, to: '5035550186' })).toMatchObject({ problem: { field: 'to' } })
    expect(dialInput({ ...form, goal: 'Call' })).toMatchObject({ problem: { field: 'goal' } })
    expect(dialInput({ ...form, firstSentence: ' ' })).toMatchObject({ problem: { field: 'firstSentence' } })
  })
  test('Start call sends call.dial and keeps the goal for the list', async () => {
    const result = dialInput({ ...form, assistantId: 'as_2' })
    if (!('input' in result)) throw new Error('expected an input')
    const dialled = await dial(result.input)
    expect(sent).toEqual([
      {
        name: 'call.dial',
        input: { to: '+15035550186', goal: form.goal, first_sentence: form.firstSentence, assistantId: 'as_2' },
      },
    ])
    expect(dialled.room).toBe('outbound-1')
    expect(goalOf({ room: 'outbound-1' })).toBe(form.goal)
    // The default assistant is not named.
    const plain = dialInput(form)
    expect('input' in plain && plain.input).not.toHaveProperty('assistantId')
  })
  test('"If not reached, try again" sends the preset\'s delays; "Don\'t try again" sends none', () => {
    const three = dialInput({ ...form, retry: 'three' })
    expect('input' in three && three.input.retry).toEqual(['10m', '1h', '1d'])
    const once = dialInput({ ...form, retry: 'once' })
    expect('input' in once && once.input.retry).toEqual(['10m'])
    const none = dialInput(form)
    expect('input' in none && none.input).not.toHaveProperty('retry')
  })
  test('the presets read as plain words', () => {
    expect(retryPresetLabel('none')).toBe("Don't try again")
    expect(retryPresetLabel('once')).toBe('Once more, 10 min later')
    expect(retryPresetLabel('three')).toBe('3 more times: 10 min later, 1 hr later, and next day, same time')
  })
  test('a try of the same chain shows the goal its first call was dialled with', async () => {
    const result = dialInput(form)
    if (!('input' in result)) throw new Error('expected an input')
    await dial(result.input)
    const first = { id: 'c1', room: 'outbound-1', retry_chain_id: 'ocr_1' } as Call
    const second = { id: 'c2', room: 'outbound-2', retry_chain_id: 'ocr_1' } as Call
    expect(goalOfChain(second, [first, second])).toBe(form.goal)
    expect(goalOfChain({ ...second, retry_chain_id: null }, [first])).toBeNull()
  })
  test('a refusal comes back as the reason to show', async () => {
    answer.refuse = 'Calls can only go to numbers in the same country as the number they come from.'
    await expect(dial({ to: '+4915112345678', goal: form.goal, first_sentence: 'Hi' })).rejects.toThrow(/same country/)
  })
})

describe('instructions to a running call', () => {
  test('Send sends call.guide; a refusal is shown in the log', async () => {
    expect(await sendGuide('call_1', 'Offer Thursday at 2 PM instead.')).toEqual({ state: 'sent' })
    expect(sent).toEqual([
      { name: 'call.guide', input: { callId: 'call_1', instruction: 'Offer Thursday at 2 PM instead.' } },
    ])
    answer.refuse = 'This call has ended: an instruction only reaches a call that is still running.'
    expect(await sendGuide('call_1', 'Hang up.')).toEqual({ state: 'failed', error: answer.refuse })
  })

  test('the log: the transcript’s instruction lines, then what was sent here and is not in it yet', () => {
    const segment = (id: string, over: Partial<TranscriptSegment>) =>
      ({ id, call_id: 'call_1', speaker: 'caller', text: '', at_ms: 0, tool_event: null, ...over }) as TranscriptSegment
    const segments = [
      segment('s1', { speaker: 'agent', text: 'Hello.' }),
      segment('s2', {
        speaker: 'system',
        text: 'Instruction from Mike Brennan: "Ask them to hold one."',
        at_ms: 62_000,
        tool_event: { tool: 'call.guide', label: 'Instruction from Mike Brennan: "Ask them to hold one."' },
      }),
    ]
    const log = instructionLog(segments, [
      { id: 'a', callId: 'call_1', text: 'Ask them to hold one.', at: 1, state: 'sent' },
      { id: 'b', callId: 'call_1', text: 'Ask about the price.', at: 2, state: 'sending' },
      { id: 'c', callId: 'call_1', text: 'Hang up.', at: 3, state: 'failed', error: 'Ended.' },
    ])
    expect(log.map(l => [l.kind, l.id])).toEqual([
      ['transcript', 's2'],
      ['sent', 'b'],
      ['sent', 'c'],
    ])
  })
})
