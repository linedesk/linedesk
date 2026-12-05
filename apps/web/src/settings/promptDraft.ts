// Settings › Assistant › Prompt (LIN-964): the parts of the template model that are edited as text and saved with
// the page's Save (the assistant prompt, the presets' texts, the own variables, the tool descriptions), one local
// draft next to the assistant's own (assistantDraft.ts). Switches (a preset on or off, contact memory) and Start
// again save at once and are not in it.
import {
  EDITABLE_TOOL_KEYS,
  type EditableTool,
  PRESET_KEYS,
  PRESET_TEXTS,
  PROMPT_SLOTS,
  PROMPT_SYSTEM_VARIABLES,
  type PresetKey,
} from '@linedesk/actions'
import type { Assistant, AssistantVariable } from '@linedesk/db/types'

export type PromptDraft = {
  /** The assistant prompt as typed; '' is none. */
  prompt: string
  /** Each preset's own text; null: its default text. */
  presetTexts: Record<PresetKey, string | null>
  variables: AssistantVariable[]
  /** Each editable tool's own description; null: the default. */
  toolTexts: Record<EditableTool, string | null>
}

type PromptRow = Pick<Assistant, 'prompt' | 'presets' | 'variables' | 'tool_texts'>

export function promptDraftOf(a: PromptRow): PromptDraft {
  return {
    prompt: a.prompt ?? '',
    presetTexts: Object.fromEntries(
      PRESET_KEYS.map(k => [k, a.presets?.[k]?.text ?? null]),
    ) as PromptDraft['presetTexts'],
    variables: (a.variables ?? []).map(v => ({ name: v.name, value: v.value })),
    toolTexts: Object.fromEntries(
      EDITABLE_TOOL_KEYS.map(k => [k, a.tool_texts?.[k]?.trim() ? a.tool_texts[k]! : null]),
    ) as PromptDraft['toolTexts'],
  }
}

/** A text equal to the default, or empty, is the default (null), so typing the default back is no change. */
const ownText = (text: string | null, fallback: string): string | null =>
  text === null || !text.trim() || text === fallback ? null : text

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The draft as it would be saved: texts equal to their default are null, empty variable rows are left out. */
export function cleanPrompt(d: PromptDraft): PromptDraft {
  return {
    prompt: d.prompt.trim() ? d.prompt.replace(/\r\n?/g, '\n') : '',
    presetTexts: Object.fromEntries(
      PRESET_KEYS.map(k => [k, ownText(d.presetTexts[k], PRESET_TEXTS[k].text)]),
    ) as PromptDraft['presetTexts'],
    variables: d.variables.map(v => ({ name: v.name.trim(), value: v.value })).filter(v => v.name || v.value.trim()),
    toolTexts: Object.fromEntries(
      EDITABLE_TOOL_KEYS.map(k => [k, d.toolTexts[k]?.trim() ? d.toolTexts[k] : null]),
    ) as PromptDraft['toolTexts'],
  }
}

export const promptDirty = (draft: PromptDraft, saved: PromptDraft) => !same(cleanPrompt(draft), cleanPrompt(saved))

/** The actions Save runs for what changed, in order. */
export function promptChanges(
  assistantId: string,
  draft: PromptDraft,
  saved: PromptDraft,
): { name: string; input: Record<string, unknown> }[] {
  const next = cleanPrompt(draft)
  const before = cleanPrompt(saved)
  const out: { name: string; input: Record<string, unknown> }[] = []
  if (next.prompt !== before.prompt)
    out.push({ name: 'assistant.setPrompt', input: { assistantId, prompt: next.prompt } })
  for (const key of PRESET_KEYS)
    if (next.presetTexts[key] !== before.presetTexts[key])
      out.push({ name: 'assistant.setPreset', input: { assistantId, key, text: next.presetTexts[key] } })
  if (!same(next.variables, before.variables))
    out.push({ name: 'assistant.setVariables', input: { assistantId, variables: next.variables } })
  for (const tool of EDITABLE_TOOL_KEYS)
    if (next.toolTexts[tool] !== before.toolTexts[tool])
      out.push({ name: 'assistant.setToolText', input: { assistantId, tool, text: next.toolTexts[tool] } })
  return out
}

/**
 * A change from elsewhere (another tab, an agent, Start again): each part the user has not touched follows it; the
 * parts with unsaved edits stay.
 */
export function mergePrompt(draft: PromptDraft, previous: PromptDraft, saved: PromptDraft): PromptDraft {
  const pick = <T>(d: T, p: T, s: T): T => (same(d, p) ? s : d)
  return {
    prompt: pick(draft.prompt, previous.prompt, saved.prompt),
    presetTexts: Object.fromEntries(
      PRESET_KEYS.map(k => [k, pick(draft.presetTexts[k], previous.presetTexts[k], saved.presetTexts[k])]),
    ) as PromptDraft['presetTexts'],
    variables: pick(draft.variables, previous.variables, saved.variables),
    toolTexts: Object.fromEntries(
      EDITABLE_TOOL_KEYS.map(k => [k, pick(draft.toolTexts[k], previous.toolTexts[k], saved.toolTexts[k])]),
    ) as PromptDraft['toolTexts'],
  }
}

const VARIABLE_NAME = /^[a-z][a-z0-9_]*$/
const RESERVED: readonly string[] = [...PROMPT_SYSTEM_VARIABLES, ...PROMPT_SLOTS]

export type VariableProblem = { index: number; kind: 'name' | 'reserved' | 'twice'; name: string }

/** The first problem of each own variable row that Save would send (an empty row is left out). */
export function variableProblems(variables: readonly AssistantVariable[]): VariableProblem[] {
  const seen = new Set<string>()
  const out: VariableProblem[] = []
  variables.forEach((v, index) => {
    const name = v.name.trim()
    if (!name && !v.value.trim()) return
    if (!VARIABLE_NAME.test(name)) out.push({ index, kind: 'name', name })
    else if (RESERVED.includes(name)) out.push({ index, kind: 'reserved', name })
    else if (seen.has(name)) out.push({ index, kind: 'twice', name })
    seen.add(name)
  })
  return out
}

/** One piece of an editor's text: plain, a variable the call or the owner fills, a slot, or an unknown name. */
export type PromptToken = { text: string; kind: 'text' | 'variable' | 'slot' | 'unknown' }

const USE = /\{\{([^{}\n]*)\}\}/g
const SLOT_LINE = /^\s*\{\{\s*(presets|global_instructions)\s*\}\}\s*$/

/** The text cut into what the editor marks: known variables, slot lines (only on a line of their own), unknown names. */
export function promptTokens(text: string, known: ReadonlySet<string>, slots: boolean): PromptToken[] {
  const out: PromptToken[] = []
  const push = (t: string, kind: PromptToken['kind']) => {
    if (!t) return
    const last = out.at(-1)
    if (last && last.kind === 'text' && kind === 'text') last.text += t
    else out.push({ text: t, kind })
  }
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    if (slots && SLOT_LINE.test(line)) {
      const start = line.indexOf('{{')
      const end = line.lastIndexOf('}}') + 2
      push(line.slice(0, start), 'text')
      push(line.slice(start, end), 'slot')
      push(line.slice(end), 'text')
    } else {
      let at = 0
      for (const m of line.matchAll(USE)) {
        push(line.slice(at, m.index), 'text')
        push(m[0], known.has(m[1]!.trim()) ? 'variable' : 'unknown')
        at = m.index! + m[0].length
      }
      push(line.slice(at), 'text')
    }
    if (i < lines.length - 1) push('\n', 'text')
  })
  return out
}

/** The `{{` the caret is right after, with what is typed since: the picker opens with that filter. */
export function variableQuery(text: string, caret: number): { start: number; typed: string } | null {
  const m = /\{\{\s*([a-z0-9_]*)$/.exec(text.slice(0, caret))
  return m ? { start: m.index, typed: m[1]! } : null
}

/** Words and an estimate of the tokens (about four characters each) of a text. */
export function promptSize(text: string): { words: number; tokens: number } {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  return { words, tokens: Math.ceil(text.length / 4) }
}
