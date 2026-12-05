// What the assistant reads on a call (LIN-964, the template model): the prompt builder of @linedesk/actions
// (buildAssistantPrompt, the same one the Full prompt view shows) with this call's values, then the business's live
// instructions for this call. Nothing else: no fixed rules, no language rule added later, no call notes.
import { buildAssistantPrompt, type BuiltPrompt, type PromptAssistant, TEMPLATE_TEXTS } from '@linedesk/actions'
import { shopifyContextText } from '@linedesk/actions/shopify-call-text'
import type { Assistant, CallerDetails } from '@linedesk/db/types'
import type { ShopifyCallContextData } from '@linedesk/actions'
import type { CallSession } from './call-session.ts'
import { callerIdOf } from './callback-number.ts'
import { callerMemoryText, displayNumber } from './prompt.ts'

/** What arrives during the call: the call-start webhook's answer, the store's, the business's live instructions. */
export type CallExtras = {
  details?: CallerDetails | null
  store?: ShopifyCallContextData | null
  /** The live instructions block (live-guide.ts), null when there is none. */
  guide?: string | null
  now?: number
}

const USES_CALL_GOAL = /\{\{\s*call_goal\s*\}\}/

/** "Dana Ortiz" → first "Dana", last "Ortiz"; one word is the first name. */
export function splitName(name: string | null | undefined): { first: string; last: string } {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? []
  return { first: words[0] ?? '', last: words.slice(1).join(' ') }
}

/**
 * The assistant as the builder reads it. An outbound call needs its goal: when the assistant's prompt has no
 * `{{call_goal}}` (it was written for calls it answers), the Outbound call template is used for this call instead.
 */
export function promptAssistantOf(assistant: Assistant | null, outbound: boolean): PromptAssistant {
  const base: PromptAssistant = assistant ?? {
    prompt: null,
    presets: {},
    variables: [],
    contact_memory: true,
    languages: { mode: 'english', allowed: [] },
  }
  if (outbound && !USES_CALL_GOAL.test(base.prompt ?? '')) return { ...base, prompt: TEMPLATE_TEXTS.outbound.text }
  return base
}

/** The prompt for this call, and the variables it uses without a value. */
export function callPrompt(call: CallSession, extras: CallExtras = {}): BuiltPrompt {
  const callerId = callerIdOf(call)
  const name = splitName(call.caller?.name)
  return buildAssistantPrompt({
    assistant: promptAssistantOf(call.assistant, !!call.outbound),
    context: {
      now: extras.now ?? call.now?.() ?? Date.now(),
      timeZone: call.timeZone ?? call.booking?.timeZone ?? null,
      workspaceLanguage: call.teamLanguage,
      callerNumber: callerId ? displayNumber(callerId) : null,
      assistantNumber: call.businessNumber ? displayNumber(call.businessNumber) : null,
      direction: call.outbound ? 'outbound' : 'inbound',
      callId: call.callId,
      callerFirstName: name.first,
      callerLastName: name.last,
      callGoal: call.outbound?.goal ?? null,
      memory: callerMemoryText(call.caller),
      callerDetails: extras.details ?? null,
      store: extras.store ? shopifyContextText(extras.store) : null,
    },
  })
}

/** Everything the model reads as its instructions on this call: the built prompt, then the live instructions. */
export function callInstructions(call: CallSession, extras: CallExtras = {}): string {
  return [callPrompt(call, extras).text, extras.guide].filter(Boolean).join('\n\n')
}
