// The assistant prompt's template model (LIN-964). Nothing hidden: what the
// model reads on a call is the owner's assistant prompt, the presets switched on, the global instructions (the business info), one language
// line and the automatic blocks (knowledge, contact memory), each with its short heading, `{{variables}}` filled in.
// buildAssistantPrompt is pure: the voice agent (phase 3) and the Full prompt view (assistant.fullPrompt) both use it.
import type { Assistant, AssistantPresetSetting, AssistantToolTexts, AssistantVariable } from '@linedesk/db/types'
import { z } from 'zod'
import { BLOCK_TEXTS, PRESET_TEXTS, TEMPLATE_TEXTS, TOOL_TEXTS } from './assistant-template-texts.ts'
import { businessKnowledge } from './call-prompt.ts'
import { defineAction } from './define.ts'
import { LANGUAGES, languageNames, mainLanguageOf, otherLanguagesOf } from './languages.ts'
import { SHOP_CHANGE_TEXT, SHOP_LOOKUP_TEXT } from './shopify-call-text.ts'

export { BLOCK_TEXTS, PRESET_TEXTS, TEMPLATE_TEXTS, TOOL_TEXTS }

export type PresetKey = keyof typeof PRESET_TEXTS
/** The presets in the order the prompt has them. */
export const PRESET_KEYS = Object.keys(PRESET_TEXTS) as PresetKey[]
export type TemplateKey = keyof typeof TEMPLATE_TEXTS
export const TEMPLATE_KEYS = Object.keys(TEMPLATE_TEXTS) as TemplateKey[]
/** The template a new assistant starts from. */
export const DEFAULT_TEMPLATE: TemplateKey = 'take_messages'

/** Variables every call fills in itself; an own variable cannot have one of these names. */
export const PROMPT_SYSTEM_VARIABLES = [
  'current_time',
  'current_calendar',
  'time_zone',
  'caller_number',
  'assistant_number',
  'direction',
  'call_id',
  'caller_first_name',
  'caller_last_name',
  'contact_memory',
  // The goal of an outbound call (the Outbound call template), given per call.
  'call_goal',
] as const
export type SystemVariable = (typeof PROMPT_SYSTEM_VARIABLES)[number]
/**
 * The two slot lines of the assistant prompt: a line with only `{{presets}}` or `{{global_instructions}}` marks where the
 * presets switched on and the global instructions go. Without one, they follow the prompt in that order. The model never
 * reads the slot line itself. An own variable cannot have one of these names.
 */
export const PROMPT_SLOTS = ['presets', 'global_instructions'] as const
export type PromptSlot = (typeof PROMPT_SLOTS)[number]
/** What applying a template adds after its text: both slots, in the order the prompt has them without slots. */
export const SLOT_LINES = '{{presets}}\n\n{{global_instructions}}'
const SLOT_LINE = /^\s*\{\{\s*(presets|global_instructions)\s*\}\}\s*$/

/** The own variables a template uses; applying one creates them, with values from the settings where they exist. */
export const TEMPLATE_VARIABLES = ['assistant_name', 'business_name', 'opening_hours', 'business_address'] as const

export const PROMPT_MAX = 30_000
export const PRESET_TEXT_MAX = 10_000
export const VARIABLES_MAX = 30
export const VARIABLE_NAME_MAX = 40
export const VARIABLE_VALUE_MAX = 2_000
/** Days `{{current_calendar}}` lists, today first. */
export const CALENDAR_DAYS = 14

const VARIABLE_NAME = /^[a-z][a-z0-9_]*$/
/** `{{ name }}`; anything between the braces that is not a plain name is an unknown variable. */
const VARIABLE_USE = /\{\{([\s\S]*?)\}\}/g
const MULTI_LINE_USE = /\{\{([^}]*?\n[\s\S]*?)\}\}/g

export type StoredPresets = Readonly<Record<string, AssistantPresetSetting | undefined>> | null | undefined

/** Whether a preset is on: the owner's choice, else its default. */
export const presetOn = (presets: StoredPresets, key: PresetKey): boolean =>
  presets?.[key]?.on ?? PRESET_TEXTS[key].default_on

/** A preset's text: the owner's, else its default. */
export const presetText = (presets: StoredPresets, key: PresetKey): string =>
  presets?.[key]?.text ?? PRESET_TEXTS[key].text

/**
 * The tools whose description the owner can change (decision 6), with the text a call uses by default: the calendar
 * tools' approved texts and the online store's tools' descriptions as they were.
 */
export const EDITABLE_TOOLS = {
  check_availability: TOOL_TEXTS.check_availability.text,
  book_appointment: TOOL_TEXTS.book_appointment.text,
  reschedule_appointment: TOOL_TEXTS.reschedule_appointment.text,
  cancel_appointment: TOOL_TEXTS.cancel_appointment.text,
  find_orders: SHOP_LOOKUP_TEXT.find_orders.description,
  find_products: SHOP_LOOKUP_TEXT.find_products.description,
  start_return: SHOP_CHANGE_TEXT.start_return,
  change_shipping_address: SHOP_CHANGE_TEXT.change_shipping_address,
  cancel_order: SHOP_CHANGE_TEXT.cancel_order,
} as const satisfies Record<string, string>
export type EditableTool = keyof typeof EDITABLE_TOOLS
export const EDITABLE_TOOL_KEYS = Object.keys(EDITABLE_TOOLS) as EditableTool[]
export const TOOL_TEXT_MAX = 2_000

/** A tool's description on a call: the owner's, else the default. */
export const toolText = (texts: AssistantToolTexts | null | undefined, key: EditableTool): string =>
  texts?.[key]?.trim() || EDITABLE_TOOLS[key]

/** What applying a template takes from the settings; a missing or empty value leaves the variable empty. */
export type TemplateSettings = {
  assistantName?: string | null
  businessName?: string | null
  openingHours?: string | null
  businessAddress?: string | null
}

/**
 * A template applied: its text becomes the prompt, and the own variables it uses are added with the settings' values.
 * Variables the owner already has keep their value; the others stay as they are, in order.
 */
export function applyTemplate(
  key: TemplateKey,
  settings: TemplateSettings,
  variables: readonly AssistantVariable[] = [],
): { prompt: string; template: TemplateKey; variables: AssistantVariable[] } {
  const values: Record<(typeof TEMPLATE_VARIABLES)[number], string> = {
    assistant_name: settings.assistantName?.trim() ?? '',
    business_name: settings.businessName?.trim() ?? '',
    opening_hours: settings.openingHours?.trim() ?? '',
    business_address: settings.businessAddress?.trim() ?? '',
  }
  const have = new Set(variables.map(v => v.name))
  const added = TEMPLATE_VARIABLES.filter(name => !have.has(name)).map(name => ({ name, value: values[name] }))
  const text = TEMPLATE_TEXTS[key].text.trimEnd()
  return { prompt: text ? `${text}\n\n${SLOT_LINES}` : SLOT_LINES, template: key, variables: [...variables, ...added] }
}

/** What a call (or the Full prompt view) knows; anything missing becomes an empty variable. */
export type PromptCallContext = {
  /** Epoch ms; default: now. */
  now?: number
  /** The workspace's time zone (IANA). */
  timeZone?: string | null
  /** The workspace language: the main language when the assistant has none. */
  workspaceLanguage?: string | null
  callerNumber?: string | null
  assistantNumber?: string | null
  direction?: 'inbound' | 'outbound' | null
  callId?: string | null
  callerFirstName?: string | null
  callerLastName?: string | null
  callGoal?: string | null
  /** Notes from earlier calls with this caller. */
  memory?: string | null
  /** The knowledge that matches this call. */
  knowledge?: readonly string[] | null
  /** What the business's own system said about the caller at the start of the call (the call-start webhook). */
  callerDetails?: Readonly<Record<string, unknown>> | null
  /** What the business's online store knows about the caller, fenced (shopifyContextText). */
  store?: string | null
}

export type PromptAssistant = Pick<Assistant, 'prompt' | 'presets' | 'variables' | 'contact_memory' | 'languages'> &
  Partial<Pick<Assistant, 'business_profile'>>

/** The full prompt, and the variables it uses without a value (unknown names too), each once, in order. */
export type BuiltPrompt = { text: string; missing: string[] }

function dateText(now: number, timeZone: string, withTime: boolean): string | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
    }).format(now)
  } catch {
    return null
  }
}

/** The next CALENDAR_DAYS days with their weekday, one a line, today marked. */
function calendarText(now: number, timeZone: string): string {
  let today: { year: number; month: number; day: number }
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(now)
      .reduce<Record<string, number>>((all, p) => ({ ...all, [p.type]: Number(p.value) }), {})
    today = { year: parts.year!, month: parts.month!, day: parts.day! }
  } catch {
    return ''
  }
  const days: string[] = []
  for (let i = 0; i < CALENDAR_DAYS; i++) {
    // Counted as dates (noon UTC), so a daylight saving change never skips or repeats a day.
    const day = dateText(Date.UTC(today.year, today.month - 1, today.day + i, 12), 'UTC', false)
    // i18n-ignore: text the assistant reads, never shown in the app
    days.push(i === 0 ? `- ${day} (today)` : `- ${day}`)
  }
  return days.join('\n')
}

/** The values of the system variables for this call; '' where the call does not know one. */
export function systemValues(assistant: PromptAssistant, context: PromptCallContext): Record<SystemVariable, string> {
  const now = context.now ?? Date.now()
  const zone = context.timeZone?.trim() || ''
  return {
    current_time: (zone && dateText(now, zone, true)) || '',
    current_calendar: zone ? calendarText(now, zone) : '',
    time_zone: zone,
    caller_number: context.callerNumber?.trim() ?? '',
    assistant_number: context.assistantNumber?.trim() ?? '',
    direction: context.direction ?? '',
    call_id: context.callId ?? '',
    caller_first_name: context.callerFirstName?.trim() ?? '',
    caller_last_name: context.callerLastName?.trim() ?? '',
    contact_memory: assistant.contact_memory ? (context.memory?.trim() ?? '') : '',
    call_goal: context.callGoal?.trim() ?? '',
  }
}

/**
 * Fills `{{name}}` in one pass (a value is never read for variables again). A name without a value, unknown, or not a
 * plain name becomes empty and goes into `missing`. A line with at least one variable, all of them empty, is left out
 * (a "- Name: {{caller_first_name}}" line for an unknown caller).
 */
export function fillVariables(text: string, values: Readonly<Record<string, string>>, missing: Set<string>): string {
  // A `{{…}}` across lines is never a variable name: empty, like any other unknown one.
  const oneLine = text.replace(MULTI_LINE_USE, (_, inner: string) => {
    missing.add(inner.trim())
    return ''
  })
  const kept: string[] = []
  for (const line of oneLine.split('\n')) {
    let used = 0
    let filled = 0
    const out = line.replace(VARIABLE_USE, (_, inner: string) => {
      const name = inner.trim()
      const value = VARIABLE_NAME.test(name) && Object.hasOwn(values, name) ? values[name]! : ''
      used++
      if (value) filled++
      else missing.add(name)
      return value
    })
    if (used === 0 || filled > 0) kept.push(out)
  }
  return kept.join('\n')
}

/** The language line: the main language, and the others the caller may switch to. */
export function languageLine(languages: Assistant['languages'], workspaceLanguage?: string | null): string {
  const main = mainLanguageOf(languages, workspaceLanguage)
  const others = otherLanguagesOf(languages, workspaceLanguage)
  if (!others.length) return BLOCK_TEXTS.language.text.replace('{language}', LANGUAGES[main])
  return BLOCK_TEXTS.language_several.text
    .replace('{main}', LANGUAGES[main])
    .replace('{others}', languageNames(others, 'or'))
}

/** The call-start webhook's answer as `name: value` lines, one line each (a value cannot start a heading); '' when empty. */
export function callerDetailsText(details: Readonly<Record<string, unknown>> | null | undefined): string {
  if (!details) return ''
  const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
  return Object.entries(details)
    .map(([name, value]) => [oneLine(name), value == null ? '' : oneLine(String(value))] as const)
    .filter(([name, value]) => name && value)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n')
}

/** The prompt cut at its slot lines: text pieces and slots, in order. */
function promptPieces(prompt: string): ({ text: string } | { slot: PromptSlot })[] {
  const pieces: ({ text: string } | { slot: PromptSlot })[] = []
  let lines: string[] = []
  for (const line of prompt.split('\n')) {
    const slot = SLOT_LINE.exec(line)?.[1] as PromptSlot | undefined
    if (!slot) {
      lines.push(line)
      continue
    }
    pieces.push({ text: lines.join('\n') }, { slot })
    lines = []
  }
  pieces.push({ text: lines.join('\n') })
  return pieces
}

/**
 * Everything the model reads on a call, in this order: the assistant prompt, the presets switched on (PRESET_KEYS
 * order), the global instructions (the business info), the language line, the matching knowledge and what earlier calls taught
 * about the caller (when the assistant's contact memory is on), what the business's system said about the caller at the
 * start of the call, and what its online store knows about them. A `{{presets}}` or `{{global_instructions}}` line in the
 * prompt puts that part there instead (the first one of each; the line itself is never read). Variables are filled in the
 * prompt and the presets; the global instructions, the knowledge, the memory and the data blocks stay as they are.
 */
export function buildAssistantPrompt({
  assistant,
  context = {},
}: {
  assistant: PromptAssistant
  context?: PromptCallContext
}): BuiltPrompt {
  const own = Object.fromEntries((assistant.variables ?? []).map(v => [v.name, v.value]))
  const values: Record<string, string> = { ...own, ...systemValues(assistant, context) }
  const missing = new Set<string>()
  // A text whose every line was left out (only empty variables) adds nothing, not even its heading.
  const fill = (text: string) => fillVariables(text, values, missing).trim()

  // Filled where they are placed, so `missing` lists the variables in the order the text has them.
  const presets = (): string[] =>
    PRESET_KEYS.filter(key => presetOn(assistant.presets, key))
      .map(key => fill(presetText(assistant.presets, key).trim()))
      .filter(Boolean)
  // Plain text as the owner typed it: `{{…}}` in it is not a variable.
  const business = assistant.business_profile ? businessKnowledge(assistant as Pick<Assistant, 'business_profile'>) : ''
  const global = (): string[] => (business.trim() ? [`${BLOCK_TEXTS.global.text}\n${business.trim()}`] : [])
  const blocks: Record<PromptSlot, () => string[]> = { presets, global_instructions: global }

  const parts: string[] = []
  const placed = new Set<PromptSlot>()
  for (const piece of promptPieces(assistant.prompt?.trim() ?? '')) {
    if ('slot' in piece) {
      if (!placed.has(piece.slot)) parts.push(...blocks[piece.slot]())
      placed.add(piece.slot)
      continue
    }
    const text = fill(piece.text.trim())
    if (text) parts.push(text)
  }
  for (const slot of PROMPT_SLOTS) if (!placed.has(slot)) parts.push(...blocks[slot]())
  parts.push(languageLine(assistant.languages, context.workspaceLanguage))
  const knowledge = (context.knowledge ?? []).map(k => k.trim()).filter(Boolean)
  if (knowledge.length) parts.push(`${BLOCK_TEXTS.knowledge.text}\n${knowledge.join('\n\n')}`)
  const memory = context.memory?.trim()
  if (assistant.contact_memory && memory) parts.push(`${BLOCK_TEXTS.memory.text}\n${memory}`)
  const details = callerDetailsText(context.callerDetails)
  if (details) parts.push(`${BLOCK_TEXTS.webhook.text}\n${details}`)
  const store = context.store?.trim()
  if (store) parts.push(store)
  return { text: parts.join('\n\n'), missing: [...missing] }
}

const assistantId = z.string().min(1)
const presetKey = z.enum(PRESET_KEYS as [PresetKey, ...PresetKey[]])
const templateKey = z.enum(TEMPLATE_KEYS as [TemplateKey, ...TemplateKey[]])
const cleanText = (text: string) => text.replace(/\r\n?/g, '\n')

/** The owner's own variables: plain names (not a system variable), each once. */
export const assistantVariables = z
  .array(
    z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(VARIABLE_NAME_MAX)
        .regex(VARIABLE_NAME)
        .refine(n => ![...PROMPT_SYSTEM_VARIABLES, ...PROMPT_SLOTS].includes(n as SystemVariable)),
      value: z.string().max(VARIABLE_VALUE_MAX).transform(cleanText),
    }),
  )
  .max(VARIABLES_MAX)
  .refine(vs => new Set(vs.map(v => v.name)).size === vs.length)

export const assistantSetPrompt = defineAction({
  name: 'assistant.setPrompt',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set the assistant prompt: the owner's own text the assistant reads first on every call (`{{name}}` places a variable: the system ones such as {{caller_number}} or {{current_time}}, or one of the assistant's own variables). A line with only {{presets}} or {{global_instructions}} marks where the presets switched on and the global instructions go; without it they follow the prompt. An empty text clears it.",
  input: z.object({ assistantId, prompt: z.string().max(PROMPT_MAX).transform(cleanText) }),
  permission: 'settings:write',
  patch: {
    table: 'assistants',
    id: i => i.assistantId,
    set: i => ({ prompt: i.prompt.trim() ? i.prompt : null }),
  },
})

export const assistantApplyTemplate = defineAction({
  name: 'assistant.applyTemplate',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Fill the assistant prompt from a template (take_messages, book_appointments, route_calls, blank, outbound), replacing the prompt; the {{presets}} and {{global_instructions}} lines follow the template text. Adds the own variables the templates use (assistant_name, business_name, opening_hours, business_address) with the values from the settings where they exist; variables the assistant already has keep their value.',
  input: z.object({ assistantId, template: templateKey }),
  permission: 'settings:write',
})

export const assistantSetPreset = defineAction({
  name: 'assistant.setPreset',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Switch one of the assistant's presets on or off (`on`) and/or change its text (`text`; null: back to the default text). Presets: customer_support, conversational, natural_filler_words, high_empathy, echo_verification, nato_phonetic_alphabet, speech_normalization, smart_matching, ai_disclosure, scope_boundaries.",
  input: z
    .object({
      assistantId,
      key: presetKey,
      on: z.boolean().optional(),
      text: z.string().max(PRESET_TEXT_MAX).transform(cleanText).nullable().optional(),
    })
    .refine(i => i.on !== undefined || i.text !== undefined),
  permission: 'settings:write',
})

export const assistantSetVariables = defineAction({
  name: 'assistant.setVariables',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Replace the assistant's own variables: each `name` (lowercase letters, digits and _, not a system variable) with its default `value`, used as `{{name}}` in the prompt and the presets.",
  input: z.object({ assistantId, variables: assistantVariables }),
  permission: 'settings:write',
  patch: { table: 'assistants', id: i => i.assistantId, set: i => ({ variables: i.variables }) },
})

export const assistantSetContactMemory = defineAction({
  name: 'assistant.setContactMemory',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Whether what earlier calls taught about a known caller goes into the prompt (its own block and {{contact_memory}}). On by default.',
  input: z.object({ assistantId, on: z.boolean() }),
  permission: 'settings:write',
  patch: { table: 'assistants', id: i => i.assistantId, set: i => ({ contact_memory: i.on }) },
})

export const assistantSetToolText = defineAction({
  name: 'assistant.setToolText',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'Change the description the assistant reads for one of its tools (`text`; null or empty: back to the default). Tools: check_availability, book_appointment, reschedule_appointment, cancel_appointment, find_orders, find_products, start_return, change_shipping_address, cancel_order.',
  input: z.object({
    assistantId,
    tool: z.enum(EDITABLE_TOOL_KEYS as [EditableTool, ...EditableTool[]]),
    text: z.string().max(TOOL_TEXT_MAX).transform(cleanText).nullable(),
  }),
  permission: 'settings:write',
})

export const assistantFullPrompt = defineAction({
  name: 'assistant.fullPrompt',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    'The full prompt the assistant reads on a call, as built from its settings, with sample call values: the time now in the workspace time zone, an inbound call, the caller values given here (else empty). `missing`: the variables without a value.',
  input: z.object({
    assistantId,
    callerNumber: z.string().max(40).optional(),
    callerFirstName: z.string().max(80).optional(),
    callerLastName: z.string().max(80).optional(),
    callGoal: z.string().max(VARIABLE_VALUE_MAX).optional(),
  }),
  permission: 'settings:write',
  readOnly: true,
})
/** `data` of `assistant.fullPrompt`. */
export type AssistantFullPromptData = BuiltPrompt
