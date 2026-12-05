// The template model's prompt builder and its actions (LIN-964).
import type { Assistant } from '@linedesk/db/types'
import { describe, expect, test } from 'vitest'
import {
  applyTemplate,
  assistantApplyTemplate,
  assistantFullPrompt,
  assistantSetContactMemory,
  assistantSetPreset,
  assistantSetPrompt,
  assistantSetToolText,
  assistantSetVariables,
  BLOCK_TEXTS,
  buildAssistantPrompt,
  EDITABLE_TOOL_KEYS,
  EDITABLE_TOOLS,
  PRESET_KEYS,
  PRESET_TEXTS,
  type PromptAssistant,
  SLOT_LINES,
  TEMPLATE_TEXTS,
  TOOL_TEXTS,
  toolText,
} from './assistant-template.ts'
import { applyLocally, type LocalTables, rolePermissions } from './define.ts'
import { actions } from './index.ts'

const base: PromptAssistant = {
  prompt: null,
  presets: {},
  variables: [],
  contact_memory: true,
  languages: { main: 'en', mode: 'english', allowed: [] },
  business_profile: {},
}
const conversational = PRESET_TEXTS.conversational.text
const aiDisclosure = PRESET_TEXTS.ai_disclosure.text
const english = 'Always reply in English.'
// Saturday, December 5, 2026, 2:30 PM in Portland.
const NOW = Date.UTC(2026, 11, 5, 22, 30)

describe('the texts', () => {
  test('ten presets, five templates, the blocks and the tool descriptions', () => {
    expect(PRESET_KEYS).toEqual([
      'customer_support',
      'conversational',
      'natural_filler_words',
      'high_empathy',
      'echo_verification',
      'nato_phonetic_alphabet',
      'speech_normalization',
      'smart_matching',
      'ai_disclosure',
      'scope_boundaries',
    ])
    expect(PRESET_KEYS.filter(k => PRESET_TEXTS[k].default_on)).toEqual(['conversational', 'ai_disclosure'])
    expect(Object.keys(TEMPLATE_TEXTS)).toEqual([
      'take_messages',
      'book_appointments',
      'route_calls',
      'blank',
      'outbound',
    ])
    expect(Object.keys(TOOL_TEXTS)).toHaveLength(6)
    expect(BLOCK_TEXTS.language.text).toBe('Always reply in {language}.')
    expect(BLOCK_TEXTS.global.text).toBe(
      '## Global instructions\nThese come first: where they differ from anything above, follow them.',
    )
  })
})

describe('buildAssistantPrompt', () => {
  test('defaults: the presets on by default, then the language line', () => {
    const { text, missing } = buildAssistantPrompt({ assistant: base })
    expect(text).toBe([conversational, aiDisclosure, english].join('\n\n'))
    expect(missing).toEqual([])
  })

  test('order: prompt, presets in their fixed order, global instructions, language, knowledge, memory', () => {
    const { text } = buildAssistantPrompt({
      assistant: {
        ...base,
        prompt: 'You are Maya.',
        presets: {
          scope_boundaries: { on: true, text: 'Stay on topic.' },
          customer_support: { on: true, text: 'CS.' },
        },
        business_profile: { instructions: 'We fix boilers.' },
      },
      context: { knowledge: ['Prices start at $99.', 'We serve Portland.'], memory: 'Has a dog.' },
    })
    expect(text).toBe(
      [
        'You are Maya.',
        'CS.',
        conversational,
        aiDisclosure,
        'Stay on topic.',
        `${BLOCK_TEXTS.global.text}\nWe fix boilers.`,
        english,
        `${BLOCK_TEXTS.knowledge.text}\nPrices start at $99.\n\nWe serve Portland.`,
        `${BLOCK_TEXTS.memory.text}\nHas a dog.`,
      ].join('\n\n'),
    )
  })

  test('a preset switched off is left out; a null text is the default, an own text replaces it', () => {
    const { text } = buildAssistantPrompt({
      assistant: {
        ...base,
        presets: { conversational: { on: false, text: null }, ai_disclosure: { on: true, text: 'Say you are an AI.' } },
      },
    })
    expect(text).toBe(['Say you are an AI.', english].join('\n\n'))
    const back = buildAssistantPrompt({ assistant: { ...base, presets: { ai_disclosure: { on: true, text: null } } } })
    expect(back.text).toContain(aiDisclosure)
  })

  test('global instructions (the business info): the instructions, else the older fields; nothing when empty', () => {
    const facts = buildAssistantPrompt({
      assistant: { ...base, business_profile: { description: 'Plumbers', hours: 'Mon-Fri 7-6' } },
    })
    expect(facts.text).toContain(`${BLOCK_TEXTS.global.text}\nAbout: Plumbers\nHours: Mon-Fri 7-6`)
    expect(buildAssistantPrompt({ assistant: base }).text).not.toContain('Global instructions')
  })

  test('global instructions are plain text: their braces stay, no variable is filled or listed', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: {
        ...base,
        variables: [{ name: 'fee', value: '$149' }],
        business_profile: { instructions: 'Emergency visits cost {{fee}}.\nAsk for {{caller_first_name}}.' },
      },
    })
    expect(text).toContain(`${BLOCK_TEXTS.global.text}\nEmergency visits cost {{fee}}.\nAsk for {{caller_first_name}}.`)
    expect(missing).toEqual([])
  })

  test('a line whose variables are all empty is left out; one with a value, or without variables, stays', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: {
        ...base,
        prompt: [
          'Known about the caller:',
          '- Calling from: {{caller_number}}',
          '- Name: {{caller_first_name}} {{caller_last_name}}',
          '- Business: {{business_name}} {{opening_hours}}',
          '{{',
          'nope}}',
          'Done.',
        ].join('\n'),
        presets: { conversational: { on: false, text: null }, ai_disclosure: { on: true, text: '{{assistant_name}}' } },
        variables: [{ name: 'business_name', value: 'Brightwater' }],
      },
      context: { callerFirstName: 'Sarah' },
    })
    expect(text).toBe(
      ['Known about the caller:\n- Name: Sarah \n- Business: Brightwater \n\nDone.', english].join('\n\n'),
    )
    expect(missing).toEqual(['nope', 'caller_number', 'caller_last_name', 'opening_hours', 'assistant_name'])
  })

  test('variables: own and system values; missing and unknown ones become empty and are listed once', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: {
        ...base,
        prompt:
          'Hi {{caller_first_name}} {{ caller_last_name }} at {{business_name}}. {{opening_hours}}|{{nope}}|{{a.b}}|{{nope}}',
        presets: {
          conversational: { on: false, text: null },
          ai_disclosure: { on: true, text: 'I am {{assistant_name}}.' },
        },
        variables: [
          { name: 'business_name', value: 'Brightwater' },
          { name: 'opening_hours', value: '' },
          { name: 'assistant_name', value: 'Maya' },
        ],
      },
      context: { callerFirstName: 'Sarah', callerLastName: 'Kim' },
    })
    expect(text).toBe(['Hi Sarah Kim at Brightwater. |||', 'I am Maya.', english].join('\n\n'))
    expect(missing).toEqual(['opening_hours', 'nope', 'a.b'])
  })

  test('a value is filled once, never read for variables again; a system name wins over an own one', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: {
        ...base,
        prompt: '{{x}} {{call_id}}',
        presets: { conversational: { on: false, text: null }, ai_disclosure: { on: false, text: null } },
        variables: [
          { name: 'x', value: '{{call_id}}' },
          { name: 'call_id', value: 'own' },
        ],
      },
      context: { callId: 'c_1' },
    })
    expect(text).toBe(`{{call_id}} c_1\n\n${english}`)
    expect(missing).toEqual([])
  })

  test('knowledge and memory are data: their braces stay', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: base,
      context: { knowledge: ['Use {{call_id}}'], memory: 'Said {{x}}' },
    })
    expect(text).toContain('Use {{call_id}}')
    expect(text).toContain('Said {{x}}')
    expect(missing).toEqual([])
  })

  test('contact memory off: no memory block, {{contact_memory}} empty', () => {
    const off = buildAssistantPrompt({
      assistant: { ...base, contact_memory: false, prompt: 'M: {{contact_memory}}' },
      context: { memory: 'Has a dog.' },
    })
    expect(off.text).not.toContain('Has a dog.')
    expect(off.missing).toEqual(['contact_memory'])
    const on = buildAssistantPrompt({
      assistant: { ...base, prompt: 'M: {{contact_memory}}' },
      context: { memory: 'Has a dog.' },
    })
    expect(on.text).toContain('M: Has a dog.')
  })

  test('time variables in the workspace time zone, the calendar with 14 days, today first', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: { ...base, prompt: '{{current_time}} ({{time_zone}})\n{{current_calendar}}' },
      context: { now: NOW, timeZone: 'America/Los_Angeles' },
    })
    expect(missing).toEqual([])
    expect(text).toMatch(
      /^Saturday, December 5, 2026 at 2:30\sPM \(America\/Los_Angeles\)\n- Saturday, December 5, 2026 \(today\)\n- Sunday, December 6, 2026\n/,
    )
    expect(text).toContain('- Friday, December 18, 2026\n')
    expect(text).not.toContain('December 19')
    const none = buildAssistantPrompt({
      assistant: { ...base, prompt: '{{current_time}}{{current_calendar}}{{time_zone}}' },
    })
    expect(none.missing).toEqual(['current_time', 'current_calendar', 'time_zone'])
  })

  test('the call-start details and the store come after the memory, each fenced', () => {
    const { text } = buildAssistantPrompt({
      assistant: {
        ...base,
        presets: { conversational: { on: false, text: null }, ai_disclosure: { on: false, text: null } },
      },
      context: {
        memory: 'Has a dog.',
        callerDetails: { plan: 'Gold\n  member', visits: 3, vip: true, empty: '  ' },
        store: 'STORE BLOCK',
      },
    })
    expect(text).toBe(
      [
        english,
        `${BLOCK_TEXTS.memory.text}\nHas a dog.`,
        `${BLOCK_TEXTS.webhook.text}\nplan: Gold member\nvisits: 3\nvip: true`,
        'STORE BLOCK',
      ].join('\n\n'),
    )
  })

  test('language line: one language, several, any; the workspace language when none is picked', () => {
    const line = (languages: Assistant['languages'], workspaceLanguage?: string) =>
      buildAssistantPrompt({
        assistant: {
          ...base,
          presets: { conversational: { on: false, text: null }, ai_disclosure: { on: false, text: null } },
          languages,
        },
        context: { workspaceLanguage },
      }).text
    expect(line({ main: 'de', mode: 'english', allowed: [] })).toBe('Always reply in German.')
    expect(line({ mode: 'english', allowed: [] }, 'de')).toBe('Always reply in German.')
    expect(line({ main: 'en', mode: 'allowed', allowed: ['es', 'de'] })).toBe(
      'Reply in English. If the caller speaks Spanish or German, reply in that language.',
    )
    expect(line({ main: 'en', mode: 'any', allowed: [] })).toMatch(
      /^Reply in English\. If the caller speaks .+, .+ or .+, reply in that language\.$/,
    )
  })
})

describe('applyTemplate', () => {
  test('the template text, and its own variables from the settings; existing ones keep their value', () => {
    const applied = applyTemplate(
      'take_messages',
      {
        assistantName: 'Maya',
        businessName: 'Brightwater Plumbing & Heating',
        openingHours: ' ',
        businessAddress: null,
      },
      [
        { name: 'business_name', value: 'Brightwater' },
        { name: 'promo', value: '10% off' },
      ],
    )
    // The approved text, then both slot lines, which the model never reads.
    expect(applied.prompt).toBe(`${TEMPLATE_TEXTS.take_messages.text}\n\n{{presets}}\n\n{{global_instructions}}`)
    expect(applied.template).toBe('take_messages')
    expect(applied.variables).toEqual([
      { name: 'business_name', value: 'Brightwater' },
      { name: 'promo', value: '10% off' },
      { name: 'assistant_name', value: 'Maya' },
      { name: 'opening_hours', value: '' },
      { name: 'business_address', value: '' },
    ])
    const built = buildAssistantPrompt({ assistant: { ...base, ...applied } })
    expect(built.text).toContain('You are Maya, the AI receptionist for Brightwater.')
    expect(built.missing).toEqual([
      'caller_number',
      'caller_first_name',
      'caller_last_name',
      'opening_hours',
      'business_address',
    ])
  })
})

describe('slot lines', () => {
  const full: PromptAssistant = {
    ...base,
    presets: { customer_support: { on: true, text: 'CS {{business_name}}.' } },
    variables: [{ name: 'business_name', value: 'Brightwater' }],
    business_profile: { instructions: 'We fix boilers.' },
  }
  const context = {
    knowledge: ['Prices start at $99.'],
    memory: 'Has a dog.',
    timeZone: 'America/Los_Angeles',
    now: NOW,
  }

  test('the default order: byte-identical with and without the slot lines', () => {
    for (const key of Object.keys(TEMPLATE_TEXTS) as (keyof typeof TEMPLATE_TEXTS)[]) {
      const applied = applyTemplate(key, { assistantName: 'Maya', businessName: 'Brightwater' })
      const withSlots = buildAssistantPrompt({ assistant: { ...full, ...applied }, context })
      const without = buildAssistantPrompt({
        assistant: { ...full, ...applied, prompt: TEMPLATE_TEXTS[key].text },
        context,
      })
      expect(withSlots.text).toBe(without.text)
      expect(withSlots.missing).toEqual(without.missing)
      expect(withSlots.text).not.toContain('{{presets}}')
      expect(withSlots.text).not.toContain('{{global_instructions}}')
    }
  })

  test('also with no presets on and no global instructions', () => {
    const none: PromptAssistant = {
      ...base,
      prompt: `You are Maya.\n\n${SLOT_LINES}`,
      presets: { conversational: { on: false, text: null }, ai_disclosure: { on: false, text: null } },
    }
    expect(buildAssistantPrompt({ assistant: none }).text).toBe(['You are Maya.', english].join('\n\n'))
  })

  test('moved: the presets and the global instructions go where their line is', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: {
        ...full,
        prompt:
          '## Role\nYou are Maya.\n  {{ global_instructions }}  \n## Steps\nTake a message.\n{{presets}}\n## Closing\nSay goodbye.',
      },
    })
    expect(text).toBe(
      [
        '## Role\nYou are Maya.',
        `${BLOCK_TEXTS.global.text}\nWe fix boilers.`,
        '## Steps\nTake a message.',
        'CS Brightwater.',
        conversational,
        aiDisclosure,
        '## Closing\nSay goodbye.',
        english,
      ].join('\n\n'),
    )
    expect(missing).toEqual([])
  })

  test('one slot only: the other part keeps its place after the prompt; a second line of a slot is dropped', () => {
    const { text } = buildAssistantPrompt({
      assistant: { ...full, prompt: '{{global_instructions}}\nYou are Maya.\n{{global_instructions}}' },
    })
    expect(text).toBe(
      [
        `${BLOCK_TEXTS.global.text}\nWe fix boilers.`,
        'You are Maya.',
        'CS Brightwater.',
        conversational,
        aiDisclosure,
        english,
      ].join('\n\n'),
    )
  })

  test('a slot name inside a sentence is no slot: an unknown variable, empty and listed', () => {
    const { text, missing } = buildAssistantPrompt({
      assistant: { ...base, prompt: 'Read {{presets}} now.\nYou are Maya.' },
    })
    // Its only variable is empty, so the line is left out like any other.
    expect(text.startsWith('You are Maya.')).toBe(true)
    expect(missing).toEqual(['presets'])
  })
})

describe('tool texts', () => {
  test('the calendar tools have the approved texts; the owner text replaces them, an empty one keeps them', () => {
    expect(EDITABLE_TOOL_KEYS).toEqual([
      'check_availability',
      'book_appointment',
      'reschedule_appointment',
      'cancel_appointment',
      'find_orders',
      'find_products',
      'start_return',
      'change_shipping_address',
      'cancel_order',
    ])
    expect(EDITABLE_TOOLS.check_availability).toBe(TOOL_TEXTS.check_availability.text)
    expect(toolText(null, 'book_appointment')).toBe(TOOL_TEXTS.book_appointment.text)
    expect(toolText({ book_appointment: 'Book it.' }, 'book_appointment')).toBe('Book it.')
    expect(toolText({ book_appointment: '  ', cancel_appointment: null }, 'book_appointment')).toBe(
      TOOL_TEXTS.book_appointment.text,
    )
    expect(toolText({ cancel_appointment: null }, 'cancel_appointment')).toBe(TOOL_TEXTS.cancel_appointment.text)
  })

  test('assistant.setToolText: an editable tool, a text up to its limit or null for the default', () => {
    const ok = (input: unknown) => assistantSetToolText.input.safeParse(input).success
    expect(ok({ assistantId: 'a', tool: 'check_availability', text: 'Find times.' })).toBe(true)
    expect(ok({ assistantId: 'a', tool: 'find_orders', text: null })).toBe(true)
    expect(ok({ assistantId: 'a', tool: 'end_call', text: 'x' })).toBe(false)
    expect(ok({ assistantId: 'a', tool: 'transfer_call', text: 'x' })).toBe(false)
    expect(ok({ assistantId: 'a', tool: 'book_appointment', text: 'x'.repeat(2001) })).toBe(false)
  })
})

describe('the actions', () => {
  const ids = [
    assistantSetToolText,
    assistantSetPrompt,
    assistantApplyTemplate,
    assistantSetPreset,
    assistantSetVariables,
    assistantSetContactMemory,
    assistantFullPrompt,
  ]

  test('in the registry, for owners and admins (settings:write), not members', () => {
    for (const def of ids) {
      expect(actions.get(def.name)).toBe(def)
      expect(def.permission).toBe('settings:write')
    }
    expect(rolePermissions.member).not.toContain('settings:write')
    expect(assistantFullPrompt.readOnly).toBe(true)
  })

  test('the patches apply locally: prompt, variables, contact memory', () => {
    const row = { id: 'as_1', prompt: null, variables: [], contact_memory: true }
    const tables = { assistants: new Map([['as_1', row]]) } as unknown as LocalTables
    const now = new Date().toISOString()
    applyLocally(
      tables,
      assistantSetPrompt,
      assistantSetPrompt.input.parse({ assistantId: 'as_1', prompt: 'Hi\r\nthere' }),
      now,
    )
    applyLocally(
      tables,
      assistantSetVariables,
      assistantSetVariables.input.parse({ assistantId: 'as_1', variables: [{ name: 'promo', value: 'x' }] }),
      now,
    )
    applyLocally(tables, assistantSetContactMemory, { assistantId: 'as_1', on: false }, now)
    expect(tables.assistants.get('as_1')).toMatchObject({
      prompt: 'Hi\nthere',
      variables: [{ name: 'promo', value: 'x' }],
      contact_memory: false,
    })
    applyLocally(tables, assistantSetPrompt, { assistantId: 'as_1', prompt: '  ' }, now)
    expect(tables.assistants.get('as_1')?.prompt).toBeNull()
  })

  test('inputs: variable names, presets and templates are checked', () => {
    const vars = (variables: unknown) => assistantSetVariables.input.safeParse({ assistantId: 'a', variables }).success
    expect(vars([{ name: 'business_name', value: 'B' }])).toBe(true)
    expect(vars([{ name: 'Business', value: 'B' }])).toBe(false)
    expect(vars([{ name: 'caller_number', value: 'B' }])).toBe(false)
    expect(vars([{ name: 'presets', value: 'B' }])).toBe(false)
    expect(vars([{ name: 'global_instructions', value: 'B' }])).toBe(false)
    expect(
      vars([
        { name: 'a', value: '' },
        { name: 'a', value: '' },
      ]),
    ).toBe(false)
    expect(assistantSetPreset.input.safeParse({ assistantId: 'a', key: 'conversational' }).success).toBe(false)
    expect(assistantSetPreset.input.safeParse({ assistantId: 'a', key: 'conversational', text: null }).success).toBe(
      true,
    )
    expect(assistantSetPreset.input.safeParse({ assistantId: 'a', key: 'other', on: true }).success).toBe(false)
    expect(assistantApplyTemplate.input.safeParse({ assistantId: 'a', template: 'outbound' }).success).toBe(true)
    expect(assistantApplyTemplate.input.safeParse({ assistantId: 'a', template: 'other' }).success).toBe(false)
  })
})
