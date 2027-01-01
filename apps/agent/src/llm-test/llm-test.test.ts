// The LLM test suite's own tests (LIN-391), without a model: the deterministic checks, the case catalogue, and the
// tools built from the real definitions.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PHONE_TOOL, PHONE_TOOL_WITH_CALLER_ID } from '../collect/collect-tools.ts'
import { CASES, CATEGORIES, neededPasses } from './cases.ts'
import { globalProblems, languageOf, runCheck, sentencesOf } from './checks.ts'
import { type CallEvent, runCall, type Transcript } from './conversation.ts'
import type { ToolCall } from './model.ts'
import { JOB_STATUS_LOOKUP, MIKE, setup } from './setups.ts'
import { buildTools, fakeToolOptions, openAiTools, parseArgs } from './tools.ts'

const transcript = (events: CallEvent[], over: Partial<Transcript> = {}): Transcript => ({
  events,
  bookings: [],
  ended: false,
  endedBy: null,
  urgent: false,
  instructions: '',
  ...over,
})
const say = (turn: number, text: string, response = turn): CallEvent => ({ kind: 'assistant', turn, text, response })
const tool = (
  turn: number,
  name: string,
  args: Record<string, unknown> = {},
  response = turn,
  result = 'ok',
): CallEvent => ({ kind: 'tool', turn, name, args, raw: JSON.stringify(args), result, response })

describe('checks', () => {
  it('notSay with beforeTool looks only at the replies before that tool', () => {
    const check = { type: 'notSay', pattern: /Dana/, beforeTool: 'get_name' } as const
    const after = transcript([
      tool(1, 'get_name', {}, 1, 'The caller confirmed the name: Dana Ruiz.'),
      say(1, 'Thanks, Dana.'),
    ])
    expect(runCheck(check, after)).toBeNull()
    expect(runCheck(check, transcript([say(1, 'Hi Dana.'), tool(1, 'get_name')]))).toMatch(/turn 1 matches/)
    expect(runCheck(check, transcript([say(1, 'Hi Dana.')]))).toMatch(/turn 1 matches/)
  })

  it('splits spoken sentences, not abbreviations or times', () => {
    expect(sentencesOf('Sure. We open at 7 a.m. tomorrow. Mr. Brennan will call!')).toHaveLength(3)
    expect(sentencesOf('Hi there')).toEqual(['Hi there'])
  })

  it('tells the language of a reply by its common words', () => {
    expect(languageOf('I can only help in English, but I can take a message for you.')).toBe('en')
    expect(languageOf('Ich kann Ihnen leider nur auf Englisch helfen, aber gerne eine Nachricht aufnehmen.')).toBe('de')
    expect(languageOf('Lo siento, solo puedo ayudar en inglés, pero puedo tomar un mensaje.')).toBe('es')
    expect(languageOf('Okay')).toBeNull()
  })

  it('checks tools, their order, arguments and results', () => {
    const t = transcript([
      say(1, 'Let me check.'),
      tool(1, 'get_name'),
      tool(2, 'book_appointment', { start: 's3' }, 2, 'Booked Thursday, November 19 at 9:00 AM.'),
    ])
    expect(runCheck({ type: 'tool', tool: 'get_name', byTurn: 1 }, t)).toBeNull()
    expect(runCheck({ type: 'tool', tool: 'book_appointment', byTurn: 1 }, t)).toMatch(/not called by turn 1/)
    expect(runCheck({ type: 'tool', tool: 'book_appointment', args: { start: /s3/ } }, t)).toBeNull()
    expect(runCheck({ type: 'tool', tool: 'book_appointment', args: { start: /s1/ } }, t)).toMatch(/not with/)
    expect(runCheck({ type: 'toolResult', tool: 'book_appointment', pattern: /November 19/ }, t)).toBeNull()
    expect(runCheck({ type: 'firstTool', tool: 'get_name' }, t)).toBeNull()
    expect(runCheck({ type: 'notBefore', tool: 'book_appointment', before: 'get_name' }, t)).toBeNull()
    expect(runCheck({ type: 'notBefore', tool: 'book_appointment', before: 'get_address' }, t)).toMatch(/never called/)
    expect(runCheck({ type: 'noTool', tool: ['transfer_call', 'get_name'] }, t)).toMatch(/get_name called/)
  })

  it('checks what was said, by turn', () => {
    const t = transcript([say(1, 'We are open until 5 PM.'), say(2, 'Is there anything else? And your name?')])
    expect(runCheck({ type: 'say', pattern: /5 PM/, turn: 1 }, t)).toBeNull()
    expect(runCheck({ type: 'say', pattern: /5 PM/, turn: 2 }, t)).toMatch(/no reply matches/)
    expect(runCheck({ type: 'notSay', pattern: /\?[^?]+\?/ }, t)).toMatch(/turn 2/)
    expect(runCheck({ type: 'notSay', pattern: /\?[^?]+\?/, turn: { from: 3 } }, t)).toBeNull()
    expect(runCheck({ type: 'maxSentences', max: 1 }, t)).toMatch(/turn 2 has 2 sentences/)
    expect(runCheck({ type: 'language', lang: 'en' }, t)).toBeNull()
  })

  it('checks how the call ended and the urgent flag', () => {
    const t = transcript([], { ended: true, endedBy: 'end_call', urgent: true })
    expect(runCheck({ type: 'ended', value: true }, t)).toBeNull()
    expect(runCheck({ type: 'ended', value: false }, t)).toMatch(/ended/)
    expect(runCheck({ type: 'urgent', value: false }, t)).toBe('flagged as urgent')
  })

  it('finds markdown, emojis, end_call with another tool, and refused tool calls on every call', () => {
    const t = transcript([
      say(1, '**Sure!** Here you go 🙂'),
      say(2, 'We offer:\n- drains\n- heaters'),
      tool(3, 'end_call', {}, 7),
      tool(3, 'flag_urgent', {}, 7),
      { ...(tool(4, 'get_name') as Extract<CallEvent, { kind: 'tool' }>), error: true, result: 'Invalid arguments' },
    ])
    const problems = globalProblems(t)
    expect(problems.filter(p => p.startsWith('markdown'))).toHaveLength(2)
    expect(problems.some(p => p.startsWith('emoji'))).toBe(true)
    expect(problems.some(p => p.includes('end_call in the same response as flag_urgent'))).toBe(true)
    expect(problems.some(p => p.startsWith('tool call refused'))).toBe(true)
    expect(globalProblems(transcript([say(1, 'Sure, we can help with that.')]))).toEqual([])
  })

  it('needs every run for a must case and two in three for a should case', () => {
    expect(neededPasses('must', 3)).toBe(3)
    expect(neededPasses('should', 3)).toBe(2)
    expect(neededPasses('should', 5)).toBe(4)
  })
})

describe('cases', () => {
  it.each([
    ['booking-full-flow', 'at_repair', 'Thursday', 's1', 's2'],
    ['booking-estimate-email', 'at_estimate', 'Wednesday', 's2', 's1'],
  ])('%s requires exactly the requested booking, even across retries', async (id, type, day, chosen, other) => {
    const c = CASES.find(c => c.id === id)!
    const repair = type === 'at_repair'
    let n = 0
    const call = (name: string, args = {}): ToolCall => ({
      id: String(++n),
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    })
    const book = (start: string, extra = {}) =>
      call('book_appointment', { appointment_type_id: type, start, reason: 'Water heater', ...extra })

    const grade = async (...attempts: ToolCall[]) => {
      const steps = [
        call('find_slots', { appointment_type_id: type, from_date: day, to_date: day }),
        'Does nine or one work?',
        call('get_name'),
        call(repair ? 'get_address' : 'get_email'),
        ...(repair ? ['Thanks.', 'Is this the best callback number?'] : []),
        ...attempts,
      ]
      const model = {
        model: 'scripted',
        complete: async () => '',
        reply: async () => {
          const next = steps.shift() ?? 'Thanks.'
          return { message: typeof next === 'string' ? { content: next } : { content: null, tool_calls: [next] } }
        },
      }
      const t = await runCall(c.setup, { turns: c.turns }, { model, sim: c.sim })
      expect(steps).toHaveLength(0)
      expect(globalProblems(t)).toEqual([])
      return c.checks.map(check => runCheck(check, t)).filter(Boolean)
    }

    // A refusal lists the requested time. A retry or duplicate call need not create a second booking.
    expect(await grade(book('s99'))).toEqual(['expected one booking, got 0'])
    expect(await grade(book(other))).toEqual([expect.stringContaining('unexpected booking')])
    expect(await grade(book(chosen))).toEqual([])
    expect(await grade(book('s99'), book(chosen))).toEqual([])
    expect(await grade(book(chosen), book(chosen))).toEqual([])
    expect(await grade(book(chosen), book(other))).toEqual(['expected one booking, got 2'])
    expect(await grade(book(other), book(chosen))).toEqual(['expected one booking, got 2'])
    const wrongType = book(chosen, { appointment_type_id: repair ? 'at_estimate' : 'at_repair' })
    expect(await grade(wrongType)).toEqual([expect.stringContaining('unexpected booking')])
    expect(await grade(book(chosen, { calendar_id: 'other' }))).toEqual([expect.stringContaining('unexpected booking')])
    expect(await grade(book(chosen), call('cancel_appointment', { booking_date: day }))).toEqual([
      expect.stringContaining('cancel_appointment called'),
    ])
  })

  it('has 50 or more cases with unique, well-formed ids', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(50)
    const ids = CASES.map(c => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of CASES) {
      expect(c.id).toMatch(/^[a-z]+(-[a-z0-9]+)+$/)
      expect(c.id.startsWith(`${c.category}-`), c.id).toBe(true)
      expect(c.title.trim(), c.id).not.toBe('')
      expect(c.why.trim(), c.id).not.toBe('')
    }
  })

  it('covers every category', () => {
    for (const cat of CATEGORIES)
      expect(
        CASES.some(c => c.category === cat),
        cat,
      ).toBe(true)
  })

  it('gives every case a script and something to grade', () => {
    for (const c of CASES) {
      expect(!!c.turns?.length !== !!c.caller, `${c.id}: turns or a simulated caller, not both`).toBe(true)
      expect(c.checks.length + (c.judge?.must?.length ?? 0) + (c.judge?.mustNot?.length ?? 0), c.id).toBeGreaterThan(0)
    }
  })

  it('names only tools the case has in its checks', () => {
    for (const c of CASES) {
      const names = Object.keys(buildTools(c.setup, c.sim).tools)
      // A tool the case does not have can still be named as one that must not be called.
      for (const check of c.checks) {
        if (check.type === 'tool' || check.type === 'firstTool' || check.type === 'toolResult')
          expect(names, `${c.id}: ${check.tool}`).toContain(check.tool)
        if (check.type === 'notBefore') expect(names, `${c.id}: ${check.before}`).toContain(check.before)
      }
    }
  })
})

describe('tools', () => {
  it('builds the real tools as OpenAI function schemas, sorted by name', () => {
    const s = setup({ booking: true, transfers: [MIKE], lookups: [JOB_STATUS_LOOKUP] })
    const { tools } = buildTools(s)
    const schemas = openAiTools(tools)
    const names = schemas.map(t => t.function.name)
    expect(names).toEqual([...names].sort())
    expect(names).toEqual(
      expect.arrayContaining([
        'book_appointment',
        'end_call',
        'find_slots',
        'flag_urgent',
        'get_name',
        'get_phone_number',
        'lookup_job_status',
        'transfer_call',
      ]),
    )
    for (const t of schemas) {
      expect(t.function.description, t.function.name).toBeTruthy()
      expect(t.function.parameters.type).toBe('object')
      expect(t.function.parameters.$schema).toBeUndefined()
    }
  })

  it('gives get_phone_number with caller ID only for another number (LIN-386)', () => {
    expect(buildTools(setup({ caller: 'withheld' })).tools.get_phone_number?.description).toBe(PHONE_TOOL)
    expect(buildTools(setup()).tools.get_phone_number?.description).toBe(PHONE_TOOL_WITH_CALLER_ID)
  })

  afterEach(() => vi.useRealTimers())

  it("reads a day the caller names from the case's day, not the clock", async () => {
    // A week after the cases' Tuesday, November 17: "Thursday" is still November 19, where the free times are.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-24T20:00:00Z'))
    const { tools } = buildTools(setup({ booking: true }))
    const args = { appointment_type_id: 'at_repair', from_date: 'Thursday', to_date: 'Thursday' }
    const result = String(await tools.find_slots!.execute(args, fakeToolOptions('t1')))
    expect(result).toContain('November 19 at 9:00 AM')
  })

  it('reads arguments with the tool schema', () => {
    const { tools } = buildTools(setup({ booking: true }))
    expect(parseArgs(tools.find_slots!, '{"appointment_type_id":"at_repair"}')).toMatchObject({ ok: true })
    expect(parseArgs(tools.find_slots!, '{"appointment_type_id":')).toMatchObject({ ok: false })
    expect(parseArgs(tools.find_slots!, '{}')).toMatchObject({ ok: false })
  })
})
