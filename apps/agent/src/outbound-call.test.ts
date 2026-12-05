import { expect, test } from 'vitest'
import { parseOutboundMetadata } from './call-session.ts'

const dial = {
  source: 'outbound',
  workspaceId: 'ws_1',
  assistantId: 'as_1',
  to: '+15035550123',
  from: '+15035550142',
  goal: 'Ask whether the delivery on Monday still suits them.',
  firstSentence: 'Hello, this is Maya from Brightwater Plumbing.',
}

test('an outbound room: the dispatch call.dial signed is read back, a language only when it is one Linedesk speaks', () => {
  expect(parseOutboundMetadata(JSON.stringify(dial))).toEqual(dial)
  expect(parseOutboundMetadata(JSON.stringify({ ...dial, language: 'de' }))?.language).toBe('de')
  expect(parseOutboundMetadata(JSON.stringify({ ...dial, language: 'klingon' }))).not.toHaveProperty('language')
})

test('any other room, or an outbound one with a part missing, is not an outbound call', () => {
  expect(parseOutboundMetadata('')).toBeNull()
  expect(parseOutboundMetadata('not json')).toBeNull()
  expect(parseOutboundMetadata(JSON.stringify({ ...dial, source: 'test' }))).toBeNull()
  for (const key of ['workspaceId', 'assistantId', 'to', 'from', 'goal', 'firstSentence'])
    expect(parseOutboundMetadata(JSON.stringify({ ...dial, [key]: '' }))).toBeNull()
})

test('the summary of an outbound call is told the goal and what the outcomes mean there', async () => {
  const { summarySystem } = await import('./summary.ts')
  const system = summarySystem('en', 'Confirm the appointment.')
  expect(system).toMatch(/^You summarize an outbound phone call.*"Confirm the appointment\."/)
  expect(system).toContain('"outcome": one of answered, callback, hangup')
  expect(summarySystem('en')).toMatch(/^You summarize a phone call/)
})

test('the summary of an outbound call never calls the person phoned "the caller" (LIN-873)', async () => {
  const { summarizeCall, summarySystem } = await import('./summary.ts')
  // The assistant placed the call: the inbound text's "caller" would name the person phoned (production, 2026-11-28).
  expect(summarySystem('de', 'Reserviere einen Tisch.')).not.toMatch(/caller(?!_name)/i)
  expect(summarySystem('de', 'Reserviere einen Tisch.')).toContain('write "the person called"')
  let request = ''
  await summarizeCall(
    [
      { speaker: 'caller', text: 'Restaurant Kant, guten Tag.' },
      { speaker: 'agent', text: 'Servus, ich würde gern einen Tisch reservieren.' },
    ],
    async (_system, user) => {
      request = user
      return JSON.stringify({ title: 't', summary: 's', outcome: 'answered', urgency: 'low' })
    },
    [],
    'de',
    { outboundGoal: 'Reserviere einen Tisch.' },
  )
  expect(request).toBe(
    'Transcript:\nperson called: Restaurant Kant, guten Tag.\nassistant: Servus, ich würde gern einen Tisch reservieren.',
  )
})

test('an outbound call that never connected says why it was not reached (LIN-873)', async () => {
  const { notReachedReason, notReachedResult } = await import('./summary.ts')
  expect(notReachedReason('SIP call failed: 486 Busy Here (unavailable)')).toBe('busy')
  expect(notReachedReason('SIP call failed: 600 Busy Everywhere')).toBe('busy')
  expect(notReachedReason('SIP call failed: 603 Decline')).toBe('declined')
  expect(notReachedReason('SIP call failed: 480 Temporarily Unavailable')).toBe('noAnswer')
  expect(notReachedReason('SIP call failed: 487 Request Terminated')).toBe('noAnswer')
  expect(notReachedReason('twirp error deadline_exceeded')).toBe('noAnswer')
  expect(notReachedReason('SIP call failed: 404 Not Found')).toBe('failed')
  expect(notReachedReason('no outbound trunk: run setup-sip --outbound')).toBe('failed')
  expect(notReachedResult('busy')).toEqual({
    outcome: 'hangup',
    urgency: 'low',
    title: 'Not reached',
    summary: 'Not reached: the line was busy.',
  })
  expect(notReachedResult('noAnswer').summary).toBe('Not reached: nobody answered.')
})
