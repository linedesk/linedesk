// The call transcript as HTML: which side a line is on, whose name it shows, the lines between the bubbles, the lines
// still being spoken on a live call and the marked search term.
import type { TranscriptSegment } from '@linedesk/db/types'
import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Transcript } from './Transcript.tsx'

const segment = (
  id: string,
  speaker: TranscriptSegment['speaker'],
  text: string,
  more: Partial<TranscriptSegment> = {},
): TranscriptSegment => ({
  id,
  workspace_id: 'ws_1',
  call_id: 'call_123',
  speaker,
  text,
  at_ms: 0,
  tool_event: null,
  version: 1,
  ...more,
})

const render = (props: Partial<ComponentProps<typeof Transcript>> = {}) =>
  renderToStaticMarkup(
    <Transcript
      segments={[]}
      callerName="Sarah Whitfield"
      assistantName="Maya"
      search={null}
      start={{ time: '10:23 AM', label: 'Call from +1 503 555 0117' }}
      end={null}
      {...props}
    />,
  )

/** The HTML of each line, in order: bubbles and the event lines between them. */
const linesOf = (html: string) => html.split(/(?=<div class="k-(?:msg |event"))/).slice(1)
/** The bubbles only, without the start, end and event lines. */
const bubblesOf = (html: string) => linesOf(html).filter(line => line.startsWith('<div class="k-msg '))
const classesOf = (line: string) => /^<div class="([^"]*)"/.exec(line)![1]!.split(' ')
const authorOf = (line: string) => /<div class="k-msg-author">([^<]*)<\/div>/.exec(line)?.[1] ?? null
const textOf = (line: string) => /<span class="k-msg-text">(.*?)<\/span>/.exec(line)?.[1]
const timeOf = (line: string) => /<time>([^<]*)<\/time>/.exec(line)?.[1] ?? null

const greeting = segment('s1', 'agent', 'Brightwater Plumbing & Heating, this is Maya.', { at_ms: 1_000 })
const problem = segment('s2', 'caller', 'A pipe burst under my kitchen sink.', { at_ms: 6_500 })

describe('bubbles', () => {
  test('the caller is on the left, the assistant on the right', () => {
    const [agent, caller] = bubblesOf(render({ segments: [greeting, problem] }))
    expect(classesOf(agent!)).toContain('k-msg-me')
    expect(classesOf(agent!)).not.toContain('k-msg-them')
    expect(agent).toContain('class="k-bubble k-tone-neutral"')
    expect(classesOf(caller!)).toContain('k-msg-them')
    expect(classesOf(caller!)).not.toContain('k-msg-me')
    expect(caller).toContain('class="k-bubble k-tone-signal"')
  })

  test('each shows its text and its time in the call', () => {
    const bubbles = bubblesOf(render({ segments: [greeting, { ...problem, at_ms: 80_000 }] }))
    expect(bubbles.map(textOf)).toEqual([
      'Brightwater Plumbing &amp; Heating, this is Maya.',
      'A pipe burst under my kitchen sink.',
    ])
    expect(bubbles.map(timeOf)).toEqual(['00:01', '01:20'])
  })

  test('a person of the business who took over is on the right, as the team', () => {
    const [human] = bubblesOf(render({ segments: [segment('s1', 'human', 'Hi Sarah, this is Mike.')] }))
    expect(classesOf(human!)).toContain('k-msg-me')
    expect(authorOf(human!)).toBe('Team')
  })

  test('the name shows only on the first line of a run', () => {
    const bubbles = bubblesOf(
      render({
        segments: [
          greeting,
          segment('s1b', 'agent', 'How can I help?'),
          problem,
          segment('s4', 'caller', 'There is water everywhere.'),
          segment('s5', 'agent', 'I am sorry to hear that.'),
        ],
      }),
    )
    expect(bubbles.map(authorOf)).toEqual(['Maya', null, 'Sarah Whitfield', null, 'Maya'])
    // The bubble's tail goes with the name.
    expect(bubbles.map(line => classesOf(line).includes('k-msg-tail'))).toEqual([true, false, true, false, true])
  })
})

describe('event lines', () => {
  const urgent = segment('s3', 'system', 'call.flagUrgent', {
    at_ms: 12_000,
    tool_event: { tool: 'call.flagUrgent', label: 'Flagged urgent' },
  })

  test('what the assistant did is a line between the bubbles, with its label, time and icon', () => {
    const lines = linesOf(render({ segments: [problem, urgent, segment('s4', 'agent', 'Mike will call you.')] }))
    expect(lines.map(line => classesOf(line)[0])).toEqual(['k-event', 'k-msg', 'k-event', 'k-msg'])
    const event = lines[2]!
    expect(event).toContain('role="note"')
    expect(event).toContain('<span>Flagged urgent</span>')
    expect(event).not.toContain('call.flagUrgent')
    expect(timeOf(event)).toBe('00:12')
    expect(event).toContain('<svg')
  })

  test('a system line without a tool event shows its text, without an icon', () => {
    const event = linesOf(render({ segments: [segment('s1', 'system', 'Caller on hold')] }))[1]!
    expect(event).toContain('<span>Caller on hold</span>')
    expect(event).not.toContain('<svg')
  })

  test('the name shows again after an event line', () => {
    const segments = [problem, urgent, segment('s4', 'caller', 'Please hurry.')]
    expect(bubblesOf(render({ segments })).map(authorOf)).toEqual(['Sarah Whitfield', 'Sarah Whitfield'])
  })
})

describe('start and end', () => {
  test('are the first and the last line', () => {
    const lines = linesOf(
      render({ segments: [greeting, problem], end: { time: '10:25 AM', label: 'Sarah Whitfield hung up' } }),
    )
    expect(lines).toHaveLength(4)
    expect(classesOf(lines[0]!)).toEqual(['k-event'])
    expect(lines[0]).toContain('<span>Call from +1 503 555 0117</span>')
    expect(timeOf(lines[0]!)).toBe('10:23 AM')
    expect(classesOf(lines[3]!)).toEqual(['k-event'])
    expect(lines[3]).toContain('<span>Sarah Whitfield hung up</span>')
    expect(timeOf(lines[3]!)).toBe('10:25 AM')
  })

  test('a call that is still running has no end line', () => {
    const lines = linesOf(render({ segments: [greeting] }))
    expect(lines.map(line => classesOf(line)[0])).toEqual(['k-event', 'k-msg'])
  })
})

describe('lines still being spoken', () => {
  test('come after the written ones, with the speaking indicator instead of a time', () => {
    const bubbles = bubblesOf(
      render({ segments: [greeting], pending: [{ id: 'p1', speaker: 'caller', text: 'A pipe burst' }] }),
    )
    expect(bubbles.map(textOf)).toEqual(['Brightwater Plumbing &amp; Heating, this is Maya.', 'A pipe burst'])
    const [written, speaking] = bubbles
    expect(classesOf(speaking!)).toEqual(expect.arrayContaining(['k-msg-them', 'k-msg-pending']))
    expect(speaking).toContain('class="k-typing" role="img" aria-label="Speaking"')
    expect(timeOf(speaking!)).toBeNull()
    expect(classesOf(written!)).not.toContain('k-msg-pending')
    expect(written).not.toContain('k-typing')
  })

  test('continue the run of the last written line', () => {
    const pending = [
      { id: 'p1', speaker: 'caller' as const, text: 'There is water' },
      { id: 'p2', speaker: 'agent' as const, text: 'I am' },
    ]
    expect(bubblesOf(render({ segments: [problem], pending })).map(authorOf)).toEqual(['Sarah Whitfield', null, 'Maya'])
  })

  test('a line whose speaker is not known yet is in the middle, without a name', () => {
    const pending = [
      { id: 'p1', speaker: 'unknown' as const, text: 'Hello' },
      { id: 'p2', speaker: 'caller' as const, text: 'Is anyone there' },
    ]
    const [, unknown, caller] = bubblesOf(render({ segments: [problem], pending }))
    expect(classesOf(unknown!)).toContain('k-msg-unknown')
    expect(classesOf(unknown!)).not.toContain('k-msg-them')
    expect(classesOf(unknown!)).not.toContain('k-msg-me')
    expect(authorOf(unknown!)).toBeNull()
    // It ends the run: the next known speaker shows their name again.
    expect(authorOf(caller!)).toBe('Sarah Whitfield')
  })
})

describe('search', () => {
  test('marks the term where it is, as it is written there', () => {
    const bubbles = bubblesOf(render({ segments: [greeting, problem], search: 'PIPE' }))
    expect(bubbles.map(textOf)).toEqual([
      'Brightwater Plumbing &amp; Heating, this is Maya.',
      'A <mark>pipe</mark> burst under my kitchen sink.',
    ])
  })

  test('marks nothing without a search', () => {
    expect(render({ segments: [greeting, problem] })).not.toContain('<mark>')
  })
})
