import { PRESET_TEXTS } from '@linedesk/actions'
import { describe, expect, it } from 'vitest'
import {
  cleanPrompt,
  mergePrompt,
  promptChanges,
  promptDirty,
  promptDraftOf,
  promptTokens,
  variableProblems,
  variableQuery,
} from './promptDraft.ts'

const row = { prompt: 'Hi {{business_name}}', presets: {}, variables: [], tool_texts: {} } as never
const saved = promptDraftOf(row)

describe('prompt draft', () => {
  it('a preset text typed back to its default is no change', () => {
    const draft = { ...saved, presetTexts: { ...saved.presetTexts, high_empathy: PRESET_TEXTS.high_empathy.text } }
    expect(promptDirty(draft, saved)).toBe(false)
    expect(cleanPrompt(draft).presetTexts.high_empathy).toBeNull()
  })

  it('Save runs one action per changed part, in order', () => {
    const draft = {
      ...saved,
      prompt: 'New',
      presetTexts: { ...saved.presetTexts, high_empathy: 'Own text' },
      variables: [
        { name: 'city', value: 'Portland' },
        { name: '', value: ' ' },
      ],
    }
    expect(promptChanges('as_1', draft, saved).map(c => c.name)).toEqual([
      'assistant.setPrompt',
      'assistant.setPreset',
      'assistant.setVariables',
    ])
    expect(promptChanges('as_1', draft, saved)[2]!.input.variables).toEqual([{ name: 'city', value: 'Portland' }])
  })

  it('a change from elsewhere replaces only the untouched parts', () => {
    const draft = { ...saved, presetTexts: { ...saved.presetTexts, high_empathy: 'Mine' } }
    const next = { ...saved, prompt: 'From an agent', presetTexts: { ...saved.presetTexts, high_empathy: 'Theirs' } }
    const merged = mergePrompt(draft, saved, next)
    expect(merged.prompt).toBe('From an agent')
    expect(merged.presetTexts.high_empathy).toBe('Mine')
  })

  it('names variable problems', () => {
    expect(
      variableProblems([
        { name: 'City', value: 'x' },
        { name: 'presets', value: 'x' },
        { name: 'caller_number', value: 'x' },
        { name: 'area', value: 'x' },
        { name: 'area', value: 'y' },
        { name: '', value: '' },
      ]).map(p => p.kind),
    ).toEqual(['name', 'reserved', 'reserved', 'twice'])
  })
})

describe('editor marks', () => {
  it('marks known, unknown and slot lines; a slot inside a line is unknown', () => {
    const tokens = promptTokens(
      'Hi {{name}} {{nope}}\n{{presets}}\nsee {{global_instructions}}',
      new Set(['name']),
      true,
    )
    expect(tokens.filter(t => t.kind !== 'text')).toEqual([
      { text: '{{name}}', kind: 'variable' },
      { text: '{{nope}}', kind: 'unknown' },
      { text: '{{presets}}', kind: 'slot' },
      { text: '{{global_instructions}}', kind: 'unknown' },
    ])
    expect(tokens.map(t => t.text).join('')).toBe('Hi {{name}} {{nope}}\n{{presets}}\nsee {{global_instructions}}')
  })

  it('opens the picker right after {{', () => {
    expect(variableQuery('Today is {{cur', 14)).toEqual({ start: 9, typed: 'cur' })
    expect(variableQuery('Today is {{current_time}}', 25)).toBeNull()
  })
})
