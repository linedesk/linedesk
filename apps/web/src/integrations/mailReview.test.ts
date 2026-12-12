import type { MailAnalysis, MailAnalysisError, MailTopic } from '@linedesk/actions'
import type { Assistant } from '@linedesk/db/types'
import { describe, expect, test, vi } from 'vitest'
import { analysisErrorKey, assistantChoices, canAccept, counts, draftOf, runProgress, stateOf } from './mailReview.ts'

vi.mock('../cachedQuery.ts', () => ({}))
vi.mock('../inbox/GoLiveChecklist.tsx', () => ({}))
vi.mock('../settings/settings-api.ts', () => ({}))

const createdAt = '2026-12-01T10:00:00Z'
const analysis: MailAnalysis = {
  id: 'analysis-1',
  status: 'running',
  months: 6,
  conversationsRead: 0,
  conversationsAnalyzed: 0,
  conversationsCovered: 0,
  topics: [],
  progress: null,
  error: null,
  model: null,
  createdAt,
  finishedAt: null,
}
const topic: MailTopic = {
  title: 'Water heater repairs',
  conversations: 3,
  example: '  Can Brightwater Plumbing & Heating check my water heater?  ',
  answer: '  Yes, call 503-555-0100 to book a visit.  ',
}

function progress(phase: NonNullable<MailAnalysis['progress']>['phase'], counters: Partial<Omit<NonNullable<MailAnalysis['progress']>, 'phase'>> = {}) {
  return { phase, listed: 0, candidates: 0, checked: 0, found: 0, batchesDone: 0, batchesTotal: 0, ...counters }
}

describe('runProgress', () => {
  test('keeps all steps pending before the run starts', () => {
    const pending = { steps: { list: 'todo', read: 'todo', analyze: 'todo' }, percent: 0 }
    expect(runProgress({ ...analysis, status: 'queued', progress: progress('listing') })).toEqual(pending)
    expect(runProgress(analysis)).toEqual(pending)
  })

  test('advances the steps and never moves the bar backwards across phases', () => {
    const stages = [
      [progress('listing'), ['active', 'todo', 'todo'], 5],
      [progress('reading'), ['done', 'active', 'todo'], 10],
      [progress('reading', { checked: 2, candidates: 4 }), ['done', 'active', 'todo'], 35],
      [progress('reading', { checked: 4, candidates: 4 }), ['done', 'active', 'todo'], 60],
      [progress('analyzing', { batchesTotal: 2 }), ['done', 'done', 'active'], 60],
      [progress('analyzing', { batchesDone: 2, batchesTotal: 2 }), ['done', 'done', 'active'], 95],
      [progress('merging'), ['done', 'done', 'active'], 95],
    ] as const

    let previousPercent = 0
    for (const [stage, [list, read, analyze], percent] of stages) {
      const result = runProgress({ ...analysis, progress: stage })
      expect(result).toEqual({ steps: { list, read, analyze }, percent })
      expect(result.percent).toBeGreaterThanOrEqual(previousPercent)
      previousPercent = result.percent
    }
  })

  test('uses the conversations found when that share is larger and caps it at 100%', () => {
    const reading = progress('reading', { found: 150, candidates: 10, checked: 1 })
    expect(runProgress({ ...analysis, progress: reading }).percent).toBe(35)
    expect(runProgress({ ...analysis, progress: progress('reading', { found: 301 }) }).percent).toBe(60)
  })
})

describe('mail topic review', () => {
  test('trims the draft and falls back to the topic title when no example is available', () => {
    expect(draftOf(topic)).toEqual({
      question: 'Can Brightwater Plumbing & Heating check my water heater?',
      answer: 'Yes, call 503-555-0100 to book a visit.',
    })
    expect(draftOf({ ...topic, example: '', title: '  Water heater repairs  ' }).question).toBe('Water heater repairs')
  })

  test('requires both a question and an answer', () => {
    const draft = draftOf(topic)
    expect(canAccept(draft)).toBe(true)
    expect(canAccept({ ...draft, question: ' ' })).toBe(false)
    expect(canAccept({ ...draft, answer: ' ' })).toBe(false)
  })

  test('counts open, accepted and dropped topics separately', () => {
    const accepted: MailTopic = { ...topic, review: { decision: 'accepted', at: createdAt, by: 'reviewer-1' } }
    const dropped: MailTopic = { ...topic, review: { decision: 'dropped', at: createdAt, by: 'reviewer-1' } }

    expect([topic, accepted, dropped].map(stateOf)).toEqual(['open', 'accepted', 'dropped'])
    expect(counts([topic, accepted, dropped, topic])).toEqual({ open: 2, accepted: 1, dropped: 1 })
    expect(counts([])).toEqual({ open: 0, accepted: 0, dropped: 0 })
  })

  test('falls back to the generic error for an unknown or missing code', () => {
    const fallback = 'settings.integrations.mailReview.error.failed'
    expect(analysisErrorKey('no_model')).toBe('settings.integrations.mailReview.error.noModel')
    expect(analysisErrorKey('unknown' as MailAnalysisError)).toBe(fallback)
    expect(analysisErrorKey(null)).toBe(fallback)
  })

  test('lists the oldest assistant first without mutating the input', () => {
    const oldest = { id: 'assistant-1', created_at: createdAt } as Assistant
    const newest = { id: 'assistant-2', created_at: '2026-12-02T10:00:00Z' } as Assistant
    const assistants = [newest, oldest]

    expect(assistantChoices(assistants)).toEqual([oldest, newest])
    expect(assistants).toEqual([newest, oldest])
  })
})
