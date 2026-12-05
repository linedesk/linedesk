import { describe, expect, test } from 'vitest'
import { greetingFor } from './business.ts'
import { EEA_UK_COUNTRIES, inEeaOrUk } from './eea.ts'
import { spokenLines } from './spoken-lines.ts'

describe('inEeaOrUk', () => {
  test('the EU, the EEA and the UK; not Switzerland or the US', () => {
    expect(EEA_UK_COUNTRIES).toHaveLength(31)
    for (const c of ['DE', 'FR', 'IE', 'NO', 'IS', 'LI', 'GB', 'de', ' gb ']) expect(inEeaOrUk(c)).toBe(true)
    for (const c of ['CH', 'US', 'CA', 'PR', '', null, undefined]) expect(inEeaOrUk(c)).toBe(false)
  })
})

describe('AI note (A1)', () => {
  test('a new greeting says at the start that the assistant is an AI', () => {
    expect(greetingFor('Brightwater', 'Maya', 'en', false)).toBe(
      'Thanks for calling Brightwater. This is Maya, the AI assistant. How can I help?',
    )
  })
})

describe('recording notice (A4)', () => {
  test('the default notice mentions transcription, and a new greeting says it before its closing question', () => {
    expect(spokenLines('en').recordingNotice).toBe('This call may be recorded and transcribed.')
    expect(greetingFor('Brightwater', 'Maya')).toBe(
      'Thanks for calling Brightwater. This is Maya, the AI assistant. This call may be recorded and transcribed. How can I help?',
    )
    expect(greetingFor('Brightwater', 'Maya', 'en', false)).not.toContain('recorded')
  })
})
