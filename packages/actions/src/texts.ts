// In-call SMS (docs/architecture.md §20): during a call the assistant texts the caller one of the texts the
// business set up on it (a booking link, an appointment reminder, directions). The install is the sender (Server
// admin › Providers › In-call SMS); a server admin turns it on per workspace (workspace.setTexts); each assistant
// has its own texts (assistants.text_templates, set with assistant.update). A text is either fixed, with {variables}
// the assistant fills in, or written by the assistant from the business's instruction. Every text goes out as
// "{business}: <text> Reply STOP to opt out, HELP for help."; the voice agent picks a text by name
// (message.sendText), never a number.
import type { TextTemplate } from '@linedesk/db/types'
import { type MessageKey, msg } from '@linedesk/i18n'
import { z } from 'zod'
import { defineAction } from './define.ts'
import { countryOfNumber } from './phone-input.ts'

/** Most texts one assistant has. */
export const TEXT_TEMPLATES_MAX = 10
/** Longest name of a text ("Online booking"): the assistant says it. */
export const TEXT_NAME_MAX = 40
/** Longest fixed text, instruction, or text the assistant writes. */
export const TEXT_BODY_MAX = 300
/** Most variables the assistant fills in one fixed text. */
export const TEXT_VARIABLES_MAX = 5
/** Longest value of one variable. */
export const TEXT_VALUE_MAX = 100
/** Longest text that goes out, with the business's name before it and the opt-out line after it. */
export const TEXT_FINAL_MAX = 480
/** Longest link in a text. */
export const TEXT_URL_MAX = 500
/** Most texts one call may send. */
export const TEXTS_PER_CALL = 2
/** Most texts one number gets in 24 hours, from every workspace of the install (one shared sender). */
export const TEXTS_PER_NUMBER_PER_DAY = 5
/** Most texts one workspace sends in 24 hours: a cap for spoofed caller IDs, which can point texts at anyone. */
export const TEXTS_PER_WORKSPACE_PER_DAY = 50
/** Most texts the install sends in 24 hours, from every workspace (one shared sender and bill). */
export const TEXTS_PER_INSTALL_PER_DAY = 500

/** The variables the server fills: the business's name, and the caller's name when the call knows it. */
export const SYSTEM_VARIABLES = ['business', 'caller_name'] as const
/** A variable's name inside the braces. */
const VARIABLE_NAME = /^[a-z][a-z_]{0,29}$/
const VARIABLE = /\{([a-z][a-z_]{0,29})\}/g

/** Public link shorteners: carriers block texts with them, so a text with one is refused. */
export const LINK_SHORTENERS: readonly string[] = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  'tiny.cc',
  'rb.gy',
  's.id',
  't.ly',
]

/** What can be wrong with one text as it is saved; each reader has its own words for it. */
export const textTemplateProblems = [
  'nameMissing',
  'nameTooLong',
  'sameName',
  'bodyMissing',
  'bodyTooLong',
  'instructionMissing',
  'instructionTooLong',
  'controlChars',
  'braces',
  'variableName',
  'tooManyVariables',
  'urlHttps',
  'urlInvalid',
  'urlTooLong',
  'shortener',
  'linkVariable',
] as const
export type TextTemplateProblem = (typeof textTemplateProblems)[number]

/** The API's words for each problem (server.input.texts.*). */
const SERVER_TEXT: Record<TextTemplateProblem, MessageKey> = {
  nameMissing: msg('server.input.texts.nameMissing'),
  nameTooLong: msg('server.input.texts.nameTooLong'),
  sameName: msg('server.input.texts.sameName'),
  bodyMissing: msg('server.input.texts.bodyMissing'),
  bodyTooLong: msg('server.input.texts.bodyTooLong'),
  instructionMissing: msg('server.input.texts.instructionMissing'),
  instructionTooLong: msg('server.input.texts.instructionTooLong'),
  controlChars: msg('server.input.texts.controlChars'),
  braces: msg('server.input.texts.braces'),
  variableName: msg('server.input.texts.variableName'),
  tooManyVariables: msg('server.input.texts.tooManyVariables'),
  urlHttps: msg('server.input.texts.urlHttps'),
  urlInvalid: msg('server.input.texts.urlInvalid'),
  urlTooLong: msg('server.input.texts.urlTooLong'),
  shortener: msg('server.input.texts.shortener'),
  linkVariable: msg('server.input.texts.linkVariable'),
}

/** An IPv4 address as a host ("1.2.3.4"). */
const IPV4_HOST = /^\d{1,3}(\.\d{1,3}){3}$/
/** An IPv4 address anywhere in a text. */
const IPV4_IN_TEXT = /(?<![\w.])\d{1,3}(\.\d{1,3}){3}(?![\w.])/
/** Links in a text: with a scheme ("https://…"), or a bare host with a top-level domain ("example.com/book"). */
const LINK_IN_TEXT =
  /\b[a-z][a-z0-9+.-]*:\/\/\S*|(?<![\w@./-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/\S*)?/gi
/** Punctuation after a link that belongs to the sentence ("…/book."). */
const TRAILING_PUNCTUATION = /(?<![.,;:!?)\]'"])[.,;:!?)\]'"]+$/
/** Control and format characters (zero-width ones too); a line break is allowed in a text the business writes. */
const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/gu
const CONTROL_ANY = /[\p{Cc}\p{Cf}]/u
const CONTROL_BUT_LINE_BREAK = /(?!\n)[\p{Cc}\p{Cf}]/u

const isShortener = (host: string) => LINK_SHORTENERS.some(s => host === s || host.endsWith(`.${s}`))

/** The links in a text, as written, without the sentence's punctuation after them. */
export function linksIn(text: string): string[] {
  return [...text.matchAll(LINK_IN_TEXT)].map(m => m[0].replace(TRAILING_PUNCTUATION, '')).filter(Boolean)
}

/**
 * What is wrong with one link, or null: https only, a named host (no IP address), no user name or password, not too
 * long, no public link shortener (also as "bit.ly."). A link without a scheme ("example.com/book") is checked for its
 * host only.
 */
export function textUrlProblem(link: string): TextTemplateProblem | null {
  if (link.length > TEXT_URL_MAX) return 'urlTooLong'
  if (/[{}]/.test(link)) return 'linkVariable'
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(link)) {
    const host = link
      .split(/[/:?#]/, 1)[0]!
      .toLowerCase()
      .replace(/\.+$/, '')
    if (IPV4_HOST.test(host)) return 'urlInvalid'
    return isShortener(host) ? 'shortener' : null
  }
  let parsed: URL
  try {
    parsed = new URL(link)
  } catch {
    return 'urlHttps'
  }
  if (parsed.protocol !== 'https:') return 'urlHttps'
  if (parsed.username || parsed.password) return 'urlInvalid'
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '')
  if (host.startsWith('[') || IPV4_HOST.test(host)) return 'urlInvalid'
  if (!host.includes('.')) return 'urlHttps'
  return isShortener(host) ? 'shortener' : null
}

/** The first problem of the links in a text (and of an IP address written in it), or null. */
function linksProblem(text: string): TextTemplateProblem | null {
  if (IPV4_IN_TEXT.test(text)) return 'urlInvalid'
  for (const link of linksIn(text)) {
    const problem = textUrlProblem(link)
    if (problem) return problem
  }
  return null
}

/** A phone number in a text: 7 or more digits, with spaces, dots, dashes or brackets between them. */
const PHONE_IN_TEXT = /\+?\d[\d\s().-]{5,}\d/g
/** A date written as 2026-12-08: not a phone number. */
const ISO_DATE = /^\d{4}-\d{1,2}-\d{1,2}$/
const phoneNumbersIn = (text: string): string[] =>
  [...text.matchAll(PHONE_IN_TEXT)]
    .filter(m => !ISO_DATE.test(m[0].trim()))
    .map(m => m[0].replace(/\D/g, ''))
    .filter(digits => digits.length >= 7)

/**
 * Whether a text to send has only the links and phone numbers the business wrote itself (in `own`: the fixed text or
 * the instruction, and the business name), each link exactly as written there and none a shortener, and no IP address.
 * What the caller said or the assistant filled in cannot add one (a lookalike domain, a number to call).
 */
function onlyOwnLinksAndNumbers(text: string, own: string): boolean {
  if (IPV4_IN_TEXT.test(text)) return false
  const links = new Set(linksIn(own))
  for (const link of linksIn(text)) if (!links.has(link) || textUrlProblem(link)) return false
  const numbers = new Set(phoneNumbersIn(own))
  return phoneNumbersIn(text).every(number => numbers.has(number))
}

/**
 * The variables of a fixed text, in order, each once ({business}, {date}); or the problem: a brace without its
 * partner, or a name that is not lower-case letters and underscores (at most 30, starting with a letter).
 */
export function variablesOf(body: string): { variables: string[] } | { problem: 'braces' | 'variableName' } {
  const variables: string[] = []
  let i = 0
  while (i < body.length) {
    const c = body[i]
    if (c === '}') return { problem: 'braces' }
    if (c === '{') {
      const end = body.indexOf('}', i + 1)
      if (end < 0) return { problem: 'braces' }
      const name = body.slice(i + 1, end)
      if (name.includes('{')) return { problem: 'braces' }
      if (!VARIABLE_NAME.test(name)) return { problem: 'variableName' }
      if (!variables.includes(name)) variables.push(name)
      i = end + 1
      continue
    }
    i++
  }
  return { variables }
}

/** The variables of a fixed text the assistant fills: all but {business} and {caller_name}. */
export const customVariablesOf = (body: string): string[] => {
  const found = variablesOf(body)
  return 'variables' in found ? found.variables.filter(v => !(SYSTEM_VARIABLES as readonly string[]).includes(v)) : []
}

/** What is wrong with a text's name, or null. */
export function textNameProblem(name: string): TextTemplateProblem | null {
  const value = name.trim()
  if (!value) return 'nameMissing'
  if (value.length > TEXT_NAME_MAX) return 'nameTooLong'
  return null
}

/** What the business writes for one text: a fixed text, or the instruction the assistant writes it from. */
export type TextContent = { mode: TextTemplate['mode']; body?: string; instruction?: string }

/** What is wrong with a text's content, or null (its name aside). */
export function textContentProblem(content: TextContent): TextTemplateProblem | null {
  const fixed = content.mode === 'fixed'
  const value = ((fixed ? content.body : content.instruction) ?? '').trim()
  if (!value) return fixed ? 'bodyMissing' : 'instructionMissing'
  if (value.length > TEXT_BODY_MAX) return fixed ? 'bodyTooLong' : 'instructionTooLong'
  if (CONTROL_BUT_LINE_BREAK.test(value)) return 'controlChars'
  if (fixed) {
    const found = variablesOf(value)
    if ('problem' in found) return found.problem
    if (customVariablesOf(value).length > TEXT_VARIABLES_MAX) return 'tooManyVariables'
  }
  return linksProblem(value)
}

/** The whole list of an assistant's texts (assistant.update `text_templates`): ids and names unique. */
export const textTemplatesInput = z
  .array(
    z.object({
      id: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{1,40}$/),
      name: z.string().trim(),
      mode: z.enum(['fixed', 'assistant']),
      body: z.string().trim().optional(),
      instruction: z.string().trim().optional(),
    }),
  )
  .max(TEXT_TEMPLATES_MAX)
  .superRefine((texts, ctx) => {
    texts.forEach((text, i) => {
      const problem = textNameProblem(text.name) ?? textContentProblem(text)
      if (problem) ctx.addIssue({ code: 'custom', message: SERVER_TEXT[problem], path: [i] })
    })
    const names = texts.map(t => t.name.toLowerCase())
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: SERVER_TEXT.sameName })
    if (new Set(texts.map(t => t.id)).size !== texts.length)
      // i18n-ignore: a client error (two texts with one id), not something a person types
      ctx.addIssue({ code: 'custom', message: 'two texts have the same id' })
  })
  // Each text keeps only what its mode uses.
  .transform(texts => texts.map(storedTemplate))

/** A text as it is stored: the fixed text or the instruction, never both. */
export function storedTemplate(text: TextContent & { id: string; name: string }): TextTemplate {
  const base = { id: text.id, name: text.name.trim() }
  return text.mode === 'fixed'
    ? { ...base, mode: 'fixed', body: (text.body ?? '').trim() }
    : { ...base, mode: 'assistant', instruction: (text.instruction ?? '').trim() }
}

/** What is wrong with a value the assistant fills in, or null: plain words, at most TEXT_VALUE_MAX, no links. */
export function textValueProblem(value: string | undefined): 'missing' | 'invalid' | null {
  const text = value?.trim() ?? ''
  if (!text) return 'missing'
  if (text.length > TEXT_VALUE_MAX || CONTROL_ANY.test(text)) return 'invalid'
  if (IPV4_IN_TEXT.test(text) || linksIn(text).length) return 'invalid'
  return null
}

/**
 * A fixed text with its variables filled: `system` (business, and caller_name when the call knows it) before the
 * assistant's `values`. null: a variable has no value, or a value that is not allowed, or the filled text has a link or
 * phone number the business did not write (a caller's name or a value that completes "{site}.com").
 */
export function fillText(
  body: string,
  system: Partial<Record<(typeof SYSTEM_VARIABLES)[number], string>>,
  values: Record<string, string | undefined> = {},
): string | null {
  const found = variablesOf(body)
  if ('problem' in found) return null
  const filled: Record<string, string> = {}
  for (const name of found.variables) {
    const own = system[name as keyof typeof system]?.trim()
    const value = own || values[name]
    if (!own && textValueProblem(value)) return null
    filled[name] = (own || value)!.trim()
  }
  const text = body.replace(VARIABLE, (_, name: string) => filled[name]!)
  return onlyOwnLinksAndNumbers(text, `${body}\n${system.business ?? ''}`) ? text : null
}

/**
 * A text the assistant wrote, ready to send: control characters become spaces; at most TEXT_BODY_MAX; every link and
 * phone number in it one the instruction has, the link exactly so, and none a link shortener. null: not allowed.
 */
export function writtenText(text: string | undefined, instruction: string): string | null {
  const clean = (text ?? '').replace(CONTROL_CHARS, ' ').replace(/ {2,}/g, ' ').trim()
  if (!clean || clean.length > TEXT_BODY_MAX) return null
  return onlyOwnLinksAndNumbers(clean, instruction) ? clean : null
}

/** In-call SMS for one workspace on or off: only server admins; off for every new workspace. */
export const workspaceSetTexts = defineAction({
  name: 'workspace.setTexts',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Turn In-call SMS on or off for a workspace: during a call its assistant may text the caller one of the texts set on the assistant (message.sendText). Server admins only; every workspace starts with them off. The texts go out from the install's sender (Server admin › Providers › In-call SMS).",
  input: z.object({ workspaceId: z.string().min(1), enabled: z.boolean() }),
  permission: 'instance:admin',
})

/**
 * The voice agent texts the caller one of the assistant's texts, by its name: a fixed text with the `values` of its
 * variables, or the `text` it wrote from the instruction. The number is the call's caller ID; the API builds the text
 * and checks the workspace's switch, the sender, the number (US or Canada), the text and the limits.
 */
export const messageSendText = defineAction({
  name: 'message.sendText',
  // i18n-ignore: API docs for the voice agent, not shown in the app
  description:
    "Text the caller of a running call one of the assistant's texts (by its name) at the number they call from: a fixed text with `values` for its variables, or the `text` the assistant wrote from the text's instruction. Only for the voice agent of that call.",
  input: z.object({
    callId: z.string().min(1),
    name: z.string().trim().min(1).max(TEXT_NAME_MAX),
    values: z.record(z.string(), z.string().max(TEXT_VALUE_MAX * 2)).optional(),
    text: z
      .string()
      .max(TEXT_BODY_MAX * 2)
      .optional(),
  }),
  permission: 'agent',
  logged: 'ids',
})

/**
 * Why a text did not go out: `off` (the workspace's switch, or no sender on the install), `no_text` (no such text on
 * the assistant), `number` (the caller's number cannot get a text: withheld, not US/Canada, or a caller ID that failed
 * verification), `bad_values` (a fixed text's variable has no value, or one that is not allowed), `bad_text` (the
 * assistant's text is missing, too long or has a link its instruction does not have; or the whole text is too long),
 * `limit` (the call's, the number's, the workspace's or the install's limit is reached), `opted_out` (the number
 * replied STOP), `failed` (the provider refused or was not reached).
 */
export const textNotSentReasons = [
  'off',
  'no_text',
  'number',
  'bad_values',
  'bad_text',
  'limit',
  'opted_out',
  'failed',
] as const
export type TextNotSentReason = (typeof textNotSentReasons)[number]

/** `data` of message.sendText. */
export type SendTextData = { status: 'sent' } | { status: 'not_sent'; reason: TextNotSentReason }

/** The countries whose numbers can get a text in v1. */
const TEXTABLE_COUNTRIES = new Set(['US', 'CA'])

/**
 * A number that can get a text in v1: US or Canada, E.164. +1 alone is not enough: the Caribbean countries of the
 * North American plan (Jamaica 876, Dominican Republic 809, …) share it; their area codes are refused.
 */
export const isTextableNumber = (value: string | null | undefined): value is string =>
  !!value && /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(value) && TEXTABLE_COUNTRIES.has(countryOfNumber(value) ?? '')

/**
 * What call.start tells the agent about one text it may send: its name and mode; a fixed text's variables the
 * assistant fills (caller_name only when the call does not know the caller's name); an assistant-written text's
 * instruction. Empty list: no send_text tool.
 */
export type TextChoice =
  | { name: string; mode: 'fixed'; variables: string[] }
  | { name: string; mode: 'assistant'; instruction: string }
