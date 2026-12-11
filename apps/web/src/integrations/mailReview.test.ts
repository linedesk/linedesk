import type { MailAnalysis, MailAnalysisError, MailAnalysisProgress, MailTopic } from '@linedesk/actions'
import type { Assistant } from '@linedesk/db/types'
import { msg } from '@linedesk/i18n'
import { describe, expect, it } from 'vitest'
import { analysisErrorKey, assistantChoices, canAccept, counts, draftOf, runProgress, stateOf } from './mailReview.ts'

const timestamp = '2026-01-01T00:00:00Z'

function analysis(phase: MailAnalysisProgress['phase'], patch: Partial<MailAnalysisProgress> = {}): MailAnalysis {
  return {
    id: 'analysis-1',
    status: 'running',
    months: 6,
    conversationsRead: 0,
    conversationsAnalyzed: 0,
    conversationsCovered: 0,
    topics: [],
    progress: { phase, listed: 0, candidates: 0, checked: 0, found: 0, batchesDone: 0, batchesTotal: 0, ...patch },
    error: null,
    model: null,
    createdAt: timestamp,
    finishedAt: null,
  }
}

const topic: MailTopic = {
  title: 'Opening hours',
  conversations: 3,
  example: '  When does Brightwater open?  ',
  answer: '  We open at 8 am.  ',
}

describe('runProgress', () => {
  it('starts at zero before progress is available', () => {
    const start = { steps: { list: 'todo', read: 'todo', analyze: 'todo' }, percent: 0 }
    expect(runProgress({ ...analysis('listing'), status: 'queued' })).toEqual(start)
    expect(runProgress({ ...analysis('listing'), progress: null })).toEqual(start)
    expect(runProgress(analysis('listing'))).toEqual({
      steps: { list: 'active', read: 'todo', analyze: 'todo' },
      percent: 5,
    })
  })

  it('uses the larger reading share and caps it at the reading phase boundary', () => {
    expect(runProgress(analysis('reading'))).toEqual({
      steps: { list: 'done', read: 'active', analyze: 'todo' },
      percent: 10,
    })
    expect(runProgress(analysis('reading', { checked: 5, candidates: 10, found: 1 })).percent).toBe(35)
    expect(runProgress(analysis('reading', { checked: 5, candidates: 100, found: 240 })).percent).toBe(50)
    expect(runProgress(analysis('reading', { checked: 10, candidates: 10 })).percent).toBe(60)
    expect(runProgress(analysis('reading', { found: 350 })).percent).toBe(60)
  })

  it('does not move backward at the transition between phases', () => {
    const updates = [
      analysis('listing'),
      analysis('reading', { candidates: 10 }),
      analysis('reading', { checked: 10, candidates: 10 }),
      analysis('analyzing', { batchesTotal: 4 }),
      analysis('analyzing', { batchesDone: 2, batchesTotal: 4 }),
      analysis('analyzing', { batchesDone: 4, batchesTotal: 4 }),
      analysis('merging'),
    ].map(runProgress)
    expect(updates.map(p => p.percent)).toEqual([5, 10, 60, 60, 78, 95, 95])
    expect(updates.slice(3).map(p => p.steps)).toEqual(
      Array.from({ length: 4 }, () => ({ list: 'done', read: 'done', analyze: 'active' })),
    )
  })
})

describe('topic review', () => {
  it('trims the draft and falls back to the title when there is no example', () => {
    expect(draftOf(topic)).toEqual({ question: 'When does Brightwater open?', answer: 'We open at 8 am.' })
    expect(draftOf({ ...topic, example: '' }).question).toBe('Opening hours')
  })

  it('requires a non-blank question and answer', () => {
    expect(canAccept(draftOf(topic))).toBe(true)
    expect(canAccept({ question: ' ', answer: 'We open at 8 am.' })).toBe(false)
    expect(canAccept({ question: 'When do you open?', answer: ' ' })).toBe(false)
  })

  it('classifies reviews and counts topics rather than conversations', () => {
    const accepted: MailTopic = { ...topic, review: { decision: 'accepted', at: timestamp, by: 'reviewer-1' } }
    const dropped: MailTopic = { ...topic, review: { decision: 'dropped', at: timestamp, by: 'reviewer-1' } }
    expect([topic, accepted, dropped].map(stateOf)).toEqual(['open', 'accepted', 'dropped'])
    expect(counts([topic, accepted, dropped, topic])).toEqual({ open: 2, accepted: 1, dropped: 1 })
    expect(counts([])).toEqual({ open: 0, accepted: 0, dropped: 0 })
  })
})

it('uses a generic translation key when the error is absent or unknown', () => {
  expect(analysisErrorKey('no_mailbox')).toBe(msg('settings.integrations.mailReview.error.noMailbox'))
  const fallback = msg('settings.integrations.mailReview.error.failed')
  expect(analysisErrorKey(null)).toBe(fallback)
  expect(analysisErrorKey('future_error' as MailAnalysisError)).toBe(fallback)
})

it('offers the oldest assistant first without changing the input order', () => {
  const oldest = { id: 'assistant-1', created_at: timestamp } as Assistant
  const newest = { id: 'assistant-2', created_at: '2026-02-01T00:00:00Z' } as Assistant
  const rows = [newest, oldest]
  expect(assistantChoices(rows)).toEqual([oldest, newest])
  expect(rows).toEqual([newest, oldest])
})
