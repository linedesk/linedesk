// How every assistant handles a call: fixed rules in its instructions, not a setting.

import { inEeaOrUk } from './eea.ts'
import type { Language } from './languages.ts'
import {
  ASK_TIMES_TEXT,
  defaultPromptTexts,
  PROMPT_TEXTS,
  type PromptTextKey,
  type PromptTexts,
} from './prompt-texts.ts'
import { defaultGreetingWithAi, mentionsRecording, spokenLines } from './spoken-lines.ts'

/**
 * Facts and prices: only the ones the business gave, never a guess or an estimate; always part of the prompt, after
 * what the business wants the assistant to know.
 */
export const PRICE_RULE = PROMPT_TEXTS['knowledge.price'].text

/** What the call has: booking and transfer on or off; left out (the evaluation judges calls of any setup): both cases. */
export type CallSetup = { booking?: boolean; transfer?: boolean }

/**
 * How every assistant handles a call: fixed rules, not a setting, with only the cases of this call's setup. The
 * caller's name, callback number, prices and promises have their own parts of the prompt and are not repeated here.
 */
/**
 * The one fixed safety rule, the same for every business and country, in the fixed rules (fixedRules). It starts with the urgent case: a problem that
 * can't wait (a burst pipe) is for the team, handled by the owner's urgent rules (transfer contacts, flag_urgent); before
 * it said so, gpt-4.1-mini sent such callers to the emergency services when no one could be put through (LIN-353), and
 * until it said not to mention them, it added "call the emergency services if anyone is in danger" (LIN-444). Only when
 * the caller says a person is in danger right now, the caller hears to contact the emergency services, and the assistant
 * keeps helping if they stay on the call. It names no number.
 */
export const EMERGENCY_RULE = PROMPT_TEXTS['fixed.emergency'].text

/** Asked, the assistant says it is an AI and never claims to be human: every AI disclosure mode but never_confirm. */
export const HONESTY_RULE = PROMPT_TEXTS['fixed.honesty'].text

/**
 * The promises the owner's text cannot change (A3): honesty about being an AI and the emergency rule. The prompt puts
 * them last, under fixed.heading, after the owner's text and everything about the call, so a later instruction cannot
 * undo them. The AI disclosure setting picks the honesty rule: with never_confirm ("Never, not even when asked", the
 * owner's choice) only "Never claim to be human." (fixed.notHuman), else the full rule (fixed.honesty).
 */
export function fixedRules(mode?: AiDisclosure | null, pt: PromptTexts = defaultPromptTexts): string {
  const honesty = mode === 'never_confirm' ? pt('fixed.notHuman') : pt('fixed.honesty')
  return [honesty, pt('fixed.emergency')].join('\n')
}

/** `pt`: the parts' texts (the instance admin's overrides at call time). */
export function callRules({ booking, transfer }: CallSetup = {}, pt: PromptTexts = defaultPromptTexts): string {
  // With booking the booking section says how; without it, the times go into the message.
  const appointments =
    booking === undefined
      ? `Appointments: if you can book, follow the booking steps. If not, ${ASK_TIMES_TEXT}`
      : booking
        ? null
        : pt('rules.appointments')
  const canTransfer = transfer !== false
  return [
    // No tool saves the message: the summary after the call writes it from the whole call.
    pt('rules.message'),
    appointments,
    pt(canTransfer ? 'rules.person' : 'rules.personNoTransfer'),
    pt('rules.spam'),
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * The behaviour checklist (Settings, Assistant, Calls): plain-language switches that add a line to the
 * assistant's instructions. An assistant stores only the switches the owner changed (`assistants.behaviours`);
 * the others use `on` here, so a better default reaches it. `say` is the line when on, `sayOff` when off.
 */
export const BEHAVIOURS = [
  {
    id: 'ask_name',
    label: "Ask for the caller's name if unknown",
    on: true,
    say: 'owner.askName',
    sayOff: 'owner.askNameOff',
  },
  {
    id: 'offer_callback',
    label: "Offer a callback when you can't answer",
    on: true,
    // On: the call rules already take a message for whatever the assistant can't handle; no line of its own.
    say: null,
    sayOff: 'owner.offerCallbackOff',
  },
  {
    id: 'confirm_number',
    label: 'Confirm the callback number',
    on: false,
    say: 'owner.confirmNumber',
  },
  {
    // Not a line: whether the prompt holds the caller's earlier calls, open next steps and upcoming appointments.
    id: 'caller_history',
    label: "Know the caller's previous calls",
    on: true,
    say: null,
  },
] as const satisfies readonly {
  id: string
  label: string
  on: boolean
  say: PromptTextKey | null
  sayOff?: PromptTextKey
}[]

export type BehaviourId = (typeof BEHAVIOURS)[number]['id']
export const BEHAVIOUR_IDS = BEHAVIOURS.map(b => b.id) as [BehaviourId, ...BehaviourId[]]
/** Switches that were removed; still accepted from an older web app and dropped, and ignored when stored. */
export const REMOVED_BEHAVIOUR_IDS = ['emergency_fee', 'ask_referral', 'listed_prices_only', 'verified_caller_only', 'ask_booking_name'] as const

/** Whether a behaviour is on for an assistant: its own choice, else the default. */
export const behaviourOn = (stored: Readonly<Record<string, boolean>> | null | undefined, id: BehaviourId): boolean =>
  stored?.[id] ?? BEHAVIOURS.find(b => b.id === id)!.on

/** The lines the checklist adds to the instructions, in list order; empty when none applies. */
export function behaviourLines(
  stored: Readonly<Record<string, boolean>> | null | undefined,
  pt: PromptTexts = defaultPromptTexts,
): string[] {
  return BEHAVIOURS.flatMap(b => {
    const key = behaviourOn(stored, b.id) ? b.say : 'sayOff' in b ? b.sayOff : null
    return key ? [pt(key)] : []
  })
}

/**
 * Whether and when the assistant mentions it is an AI (`assistants.ai_disclosure`). In every mode it never claims to
 * be human. Asked, it says truthfully that it is an AI, except in `never_confirm`: there it neither confirms nor denies
 * it (the owner's choice, for personal use or demos; the settings warn about the law, legal review 2026-11-17).
 */
export const AI_DISCLOSURE_MODES = ['never_confirm', 'never', 'when_asked', 'at_start', 'at_start_consent'] as const
export type AiDisclosure = (typeof AI_DISCLOSURE_MODES)[number]
/** New assistants say at the start that they are an AI (legal review 2026-11-17, A1: Maine and the EU require it). */
export const DEFAULT_AI_DISCLOSURE: AiDisclosure = 'at_start'
export const AI_DISCLOSURE_LABELS: Record<AiDisclosure, string> = {
  never_confirm: 'Never, not even when asked',
  never: "Don't mention",
  when_asked: 'Only when asked',
  at_start: 'At the start of the call',
  at_start_consent: 'At the start, caller must agree',
}
/** The modes whose greeting says it is an AI. */
export const disclosesAtStart = (mode: AiDisclosure) => mode === 'at_start' || mode === 'at_start_consent'

/**
 * How risky a mode is under the law where the workspace is, for the warning next to the setting (the owner keeps full
 * control; nothing is refused). `strong`: the assistant does not say it is an AI even when asked. `law`: it does not
 * say it on its own, which the EU (AI Act Art. 50(1)) and some US states (Maine) require. `eu`: the workspace is in
 * the EEA or the UK.
 */
export function aiDisclosureRisk(
  mode: AiDisclosure | null | undefined,
  country: string | null | undefined,
): { level: 'none' | 'law' | 'strong'; eu: boolean } {
  const m = mode ?? DEFAULT_AI_DISCLOSURE
  const level = m === 'never_confirm' ? 'strong' : disclosesAtStart(m) ? 'none' : 'law'
  return { level, eu: inEeaOrUk(country) }
}

// The comma, or the start of the spaces before the words: a match never starts inside a run of spaces (linear time).
const DISCLOSURE = /(?:,|(?<!\s))\s*(?:the|an|your|a)\s+(?:virtual|AI)\s+assistant\b/i
export const disclosesAi = (greeting: string) => DISCLOSURE.test(greeting)

/** The greeting with "…, the AI assistant" after the assistant's name, or a sentence that says it. */
export function withDisclosure(greeting: string, name: string, language: Language = 'en'): string {
  if (language !== 'en') return withLocalDisclosure(greeting, name, language)
  if (disclosesAi(greeting)) return greeting
  const who = name.trim() || 'the assistant'
  const named = new RegExp(`(\\bthis is ${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i')
  if (named.test(greeting)) return greeting.replace(named, '$1, the AI assistant')
  const sentence = spokenLines('en').aiSentence(who)
  const firstEnd = greeting.search(/[.!?]\s/)
  if (firstEnd < 0) return greeting.trim() ? `${greeting.trim()} ${sentence}` : sentence
  return `${greeting.slice(0, firstEnd + 1)} ${sentence}${greeting.slice(firstEnd + 1)}`
}

/** The greeting without the AI disclosure. */
export function withoutDisclosure(greeting: string, name = '', language: Language = 'en'): string {
  if (language === 'en') return greeting.replace(DISCLOSURE, '')
  const lines = spokenLines(language)
  const sentence = lines.aiSentence(name.trim())
  const without = greeting.includes(sentence)
    ? greeting.replace(sentence, '')
    : greeting.replace(aiAppositive(language), '')
  return without.replace(/\s{2,}/g, ' ').trim()
}

/** The words the default greeting of a language adds for the AI note (", asistente de IA"). */
function aiAppositive(language: Language): string {
  const lines = spokenLines(language)
  const noted = lines.greeting('B', 'N', true)
  const plain = lines.greeting('B', 'N', false)
  let start = 0
  while (start < plain.length && noted[start] === plain[start]) start++
  return noted.slice(start, start + noted.length - plain.length)
}

/** What the caller is asked in the consent mode, in place of the greeting's closing question. */
export const AI_CONSENT_QUESTION = 'Is that okay with you?'

/**
 * The greeting with the AI note when the mode says so at the start, and in the consent mode ending with the
 * consent question instead of its own closing question ("How can I help?"). The settings write it into the
 * greeting field when the owner picks the mode; the call says the saved greeting as written.
 */
export function greetingWithDisclosure(
  greeting: string,
  name: string,
  mode: AiDisclosure,
  language: Language = 'en',
): string {
  if (!greeting.trim() || !disclosesAtStart(mode)) return greeting
  const noted = withDisclosure(greeting.trim(), name, language)
  if (mode === 'at_start') return noted
  const sentences = noted.match(SENTENCE)?.map(s => s.trim()) ?? [noted]
  const kept = /[?？]$/.test(sentences.at(-1) ?? '') && sentences.length > 1 ? sentences.slice(0, -1) : sentences
  return `${kept.join(' ')} ${spokenLines(language).consentQuestion}`
}

/**
 * The greeting without the consent question at its end: the default greeting's closing question ("How can I help?")
 * takes its place again. Used when the owner leaves the consent mode.
 */
export function withoutConsentQuestion(greeting: string, language: Language = 'en'): string {
  const lines = spokenLines(language)
  const trimmed = greeting.trim()
  if (!trimmed.endsWith(lines.consentQuestion)) return greeting
  const closing = lines.greeting('B', 'N', false).match(SENTENCE)?.at(-1)?.trim() ?? ''
  return `${trimmed.slice(0, -lines.consentQuestion.length).trim()} ${closing}`.trim()
}

/**
 * The greeting with a sentence (the recording notice) said right after it: before its closing question when it ends
 * with one ("How can I help?"), so the caller hears the notice without a pause and answers the question last.
 */
export function withSentenceBeforeQuestion(greeting: string, sentence: string): string {
  const sentences = greeting
    .trim()
    .match(SENTENCE)
    ?.map(s => s.trim()) ?? [greeting.trim()]
  const question = sentences.length > 1 && /[?？]$/.test(sentences.at(-1) ?? '') ? sentences.pop() : undefined
  return [...sentences, sentence, ...(question ? [question] : [])].join(' ')
}

/**
 * The greeting with the recording notice in it (LIN-819: the sentence is part of the greeting text, the agent adds
 * nothing): `language`'s default sentence before the closing question, unless the greeting already says the call is
 * recorded. An empty greeting gets the fallback greeting first, as a call would open with it.
 */
export function withRecordingSentence(greeting: string, language: Language = 'en'): string {
  if (mentionsRecording(greeting)) return greeting
  const lines = spokenLines(language)
  return withSentenceBeforeQuestion(greeting.trim() || lines.fallbackGreeting, lines.recordingNotice)
}

/** The greeting without its sentences that say the call is recorded (recording turned off). */
export function withoutRecordingSentence(greeting: string): string {
  const sentences =
    greeting
      .trim()
      .match(SENTENCE)
      ?.map(s => s.trim()) ?? []
  return sentences.filter(s => !mentionsRecording(s)).join(' ')
}

/** Sentences, also with the full stops and question marks of Hindi and Japanese. */
const SENTENCE = /(?<![^.!?。！？।])[^.!?。！？।]+(?:[.!?。！？।]+|$)/g

/** A greeting in a language other than English with that language's AI sentence after its first sentence, unless it says it already. */
function withLocalDisclosure(greeting: string, name: string, language: Language): string {
  const lines = spokenLines(language)
  if (lines.aiNote.test(greeting)) return greeting
  const defaultGreeting = defaultGreetingWithAi(greeting, language)
  if (defaultGreeting) return defaultGreeting
  const sentence = lines.aiSentence(name.trim() || name)
  const firstEnd = greeting.search(/[.!?。！？।]/)
  if (firstEnd < 0 || firstEnd === greeting.length - 1) return `${greeting} ${sentence}`
  return `${greeting.slice(0, firstEnd + 1)} ${sentence} ${greeting.slice(firstEnd + 1).trim()}`
}

/**
 * The prompt's part about being an AI: when to mention it on its own (the setting); null for "only when asked". Asked,
 * it says it is an AI: that is a fixed rule (fixed.honesty), last in the prompt. In `never_confirm` the owner chose
 * otherwise: asked, it neither confirms nor denies it (ai.neverConfirm here), and the fixed rule is only that it never
 * claims to be human (fixed.notHuman; fixedRules).
 */
export function aiDisclosureInstructions(
  mode: AiDisclosure | null | undefined,
  pt: PromptTexts = defaultPromptTexts,
  /** transfer_call is on this call; without it the consent line names no transfer (LIN-514). */
  transfer = true,
): string | null {
  switch (mode ?? DEFAULT_AI_DISCLOSURE) {
    case 'never_confirm':
      return `${pt('ai.never')} ${pt('ai.neverConfirm')}`
    case 'never':
      return pt('ai.never')
    case 'when_asked':
      return null
    case 'at_start':
      // The greeting is the owner's own text, said as written: the model says it next if the greeting did not.
      return pt('ai.atStart')
    case 'at_start_consent':
      return `${pt('ai.atStartConsent')} ${pt(transfer ? 'ai.consent' : 'ai.consentNoTransfer')}`
  }
}

/** The tone the assistant uses (`assistants.communication_style`); each but `standard` adds one line to the instructions. */
export const COMMUNICATION_STYLES = ['standard', 'professional', 'casual', 'formal', 'empathetic'] as const
export type CommunicationStyle = (typeof COMMUNICATION_STYLES)[number]
export const DEFAULT_COMMUNICATION_STYLE: CommunicationStyle = 'standard'
export const COMMUNICATION_STYLE_LABELS: Record<CommunicationStyle, string> = {
  standard: 'Standard',
  professional: 'Professional and friendly',
  casual: 'Casual and relaxed',
  formal: 'Formal and factual',
  empathetic: 'Empathetic and warm',
}
const STYLE_LINES: Record<CommunicationStyle, PromptTextKey | null> = {
  standard: null,
  professional: 'tone.professional',
  casual: 'tone.casual',
  formal: 'tone.formal',
  empathetic: 'tone.empathetic',
}

/** The tone line for the instructions; null for the standard tone (or an API of an older version). */
export function communicationStyleInstructions(
  style: CommunicationStyle | null | undefined,
  pt: PromptTexts = defaultPromptTexts,
): string | null {
  const key = STYLE_LINES[style ?? DEFAULT_COMMUNICATION_STYLE]
  return key ? pt(key) : null
}
