// One call as the agent sees it: start, append transcript segments, finish.
import {
  BEHAVIOUR_IDS,
  type BookingContext,
  type CallerHistory,
  callAppendTranscript,
  callCorrectTranscript,
  callFinalize,
  type CallFinishData,
  callFinish,
  type CorrectTranscriptData,
  callRecordTimings,
  callReportVoiceFailure,
  providerReportOk,
  type ProviderName,
  type ReportVoiceFailureData,
  callStart,
  callStartTest,
  callStartOutbound,
  type OutboundDialMetadata,
  ASSISTANT_CALL_DEFAULT_MINUTES,
  type PromptOverrides,
  type KeySource,
  type KeySources,
  type UsageLevel,
  ASSISTANT_CALL_MAX_MINUTES,
  callLanguageOf,
  DEMO_CALL_MAX_SECONDS,
  demoLines,
  type SpokenLines,
  withSentenceBeforeQuestion,
  type Language,
  languageCodes,
  localizedDefault,
  mainLanguageOf,
  silenceClosingOf,
  spokenLines,
  VOICE_PIPELINES,
  type VoiceFailure,
  type VoicePipeline,
  type ShopifyCallSetup,
  type TextChoice,
} from '@linedesk/actions'
import {
  type Assistant,
  type Contact,
  DEFAULT_TRANSFERS,
  type ToolEvent,
  type TransferContact,
  type WebhookLookup,
} from '@linedesk/db/types'
import type { z } from 'zod'
import type { ApiClient } from './api-client.ts'
import { spamLikely, warnIfNoSipHeaders } from './spam-screening.ts'
import { type SimulatedAnswer, simulatedAnswers } from './on-call-dialer.ts'
import { type CallerContext, forHours } from './prompt.ts'

export type Speaker = z.input<typeof callAppendTranscript.input>['speaker']
export type CallResult = Omit<z.input<typeof callFinish.input>, 'callId'>
/** call.finalize without the call id: the summary of the corrected transcript and what it replaces. */
export type FinalResult = Omit<z.input<typeof callFinalize.input>, 'callId'>

/**
 * The business's hours as `call.start` reports them: `summary` is a ready sentence for the assistant.
 * `closure`: vacation or closure mode is on today (its greeting); nobody is put through then.
 */
import type { BusinessHours } from '@linedesk/actions/call-prompt'
export type { BusinessHours }

export interface CallSession {
  callId: string
  workspaceId: string
  /** The call token from `call.start` for every later request about this call; missing from an older API. */
  token?: string
  assistant: Assistant | null
  /** Linedesk Cloud: the call's usage level from call.start (`not_allowed`: not answered); null or missing: not billed. */
  usageLevel?: UsageLevel | null
  /** The speech recognition model of the call's level (Server admin › Calls › Call quality); null: the provider's default. */
  sttModel?: string | null
  /**
   * White-label own keys (S7): call.start forecast that the call runs on the partner's own provider keys; the agent
   * reads them for this call only (GET /v1/agent/call-provider-config).
   */
  partnerKeys?: boolean
  /**
   * Whose key served each stage, reported with call.finish (S7). Set by the worker once the call's config is known;
   * unset on a call that did not start on the partner's keys.
   */
  keySources?: KeySources
  /** null: the caller ID is withheld or not a number ("anonymous"), so the caller has no contact. */
  contact: Contact | null
  /**
   * Hang up without answering: the API filed the call already, in Spam (a blocked number) or as missed (`busy`,
   * the workspace has as many calls in progress as its assistant answers at once, or `overCap`, it reached its
   * monthly spending cap).
   */
  blocked: boolean
  /** Linedesk's own forwarding check arriving (blocked too): hang up at once, without a word; nothing is filed. */
  forwardingCheck: boolean
  busy: boolean
  overCap: boolean
  /**
   * Linedesk Cloud: why billing refused the call (`no_balance`, `too_many_calls`, `billing_inactive`, `billing_error`;
   * blocked too, filed as missed): the caller hears the same line as over the spending cap. null: not refused.
   */
  refused?: string | null
  /** null: the business has no hours set, and the assistant says nothing about them. */
  businessHours: BusinessHours | null
  /** What the assistant can book; null: no appointment type or no calendar, so it only takes messages. */
  booking: BookingContext | null
  /** The clock the booking tools take "today" from (the LLM test's fixed day); missing: the real clock. */
  now?: () => number
  /** What the assistant can ask the business's system during the call (its webhook's lookups); none: no such tools. */
  lookups: WebhookLookup[]
  /** The business's Shopify store: the changes the assistant may make and their checks; null: no store connected. */
  shopify?: ShopifyCallSetup | null
  /** The texts the assistant may send the caller (send_text, LIN-941); none or missing: no such tool. */
  texts?: TextChoice[]
  /** The business the texts come from (the workspace's name), named before a text is sent; null: no texts. */
  business?: string | null
  /** false: the workspace keeps no recordings (Settings, Recordings: Don't keep), so the call is not recorded. Missing: record. */
  keepRecording?: boolean
  /**
   * The matched contact with their last calls and upcoming bookings, and whether the greeting used their first
   * name (then it is not the cached greeting); null: no contact (withheld number).
   */
  caller: CallerContext | null
  /** The business's time zone, for the date and time the assistant is told; null from an older API (then booking's, if any). */
  timeZone: string | null
  /** The business's Linedesk number the caller dialled (a transfer shows it as caller ID); null for a test call. */
  businessNumber: string | null
  /** No-phone call test or a test call from the web app: a simulated on-call person answers transfers instead of a phone. */
  simulatedOnCall: SimulatedAnswer | null
  /** What the simulated person says once put through; missing: the call test's line (GREETING_LINE). */
  simulatedOnCallLine?: string
  /** A call test's realtime model instead of the install's (call-test --realtime-model); missing on every other call. */
  realtimeModel?: string
  /** A call test whose realtime model cannot be reached (call-test --realtime-unreachable, LIN-634); missing otherwise. */
  realtimeUnreachable?: boolean
  /**
   * A public demo call from a website (apps/api/src/demo-call.ts): it ends after DEMO_CALL_MAX_SECONDS with the demo's
   * limit line, and its opening says it is a demo (demoLines, in the call's main language). Missing on every other call.
   */
  demo?: boolean
  /** An outbound call call.dial started: whom the assistant phoned and why (buildOutboundInstructions). Missing otherwise. */
  outbound?: { to: string; goal: string }
  /** An outbound call: the longest it may last, the outbound minutes the API left it (call.startOutbound). */
  outboundMaxMinutes?: number
  /**
   * The workspace's country (ISO 3166-1 alpha-2): the region phone numbers the caller says are read in ("0151…" in
   * Germany). Missing: 'US'.
   */
  country?: string
  /**
   * The language the call is answered in (callLanguageOf: the assistant's main language, else the workspace language):
   * what the title, summary, next steps and messages for the team are written in. Missing: 'en'.
   */
  teamLanguage?: string
  /** The instance admin's wording for parts of the system prompt (Server admin › System prompt); missing: the defaults. */
  promptOverrides?: PromptOverrides
  append(speaker: Speaker, text: string, toolEvent?: ToolEvent): Promise<void>
  /** `{ held, named? }` (CallFinishData): `held` waits for call.finalize; `named` means call.finish named the contact so call.finalize may correct it. */
  finish(result: CallResult & { keySources?: KeySources }): Promise<unknown>
  /** The after-call transcript of a held call, made now (call.correctTranscript); missing on fakes. */
  correctTranscript?(): Promise<CorrectTranscriptData>
  /** The summary of the corrected transcript, and the news the call held (call.finalize); missing on fakes. */
  finalize?(result: FinalResult): Promise<void>
  /** Stores how long the replies took (call.recordTimings), for the admin overview. */
  recordTimings(timings: CallTimings): Promise<void>
  /**
   * Marks the call with a failed stage of the voice pipeline (call.reportVoiceFailure); the failure as kept, refined.
   * `keySource`: whose key served that stage (own keys, S7); only `partner` is booked to the partner's key.
   */
  reportVoiceFailure?(failure: VoiceFailure, keySource?: KeySource): Promise<VoiceFailure>
  /** Providers that worked on this call (provider.reportOk): a failure recorded for them before is over. */
  reportProvidersOk?(providers: ProviderName[]): Promise<void>
}

/** The replies' times of one call and who did each part (call.recordTimings without the call id). */
export type CallTimings = Omit<z.input<typeof callRecordTimings.input>, 'callId'>

type StartData = Pick<CallSession, 'callId' | 'workspaceId' | 'assistant' | 'contact'> & {
  callToken?: string
  /** call.startOutbound: the outbound minutes this call may use. */
  outboundMaxMinutes?: number
  /** `partner`: the call runs on the partner's own provider keys (S7); missing or null: the install's. */
  keys?: 'partner' | null
  blocked?: boolean
  forwardingCheck?: boolean
  busy?: boolean
  overCap?: boolean
  refused?: string | null
  businessHours?: BusinessHours | null
  booking?: BookingContext | null
  /** Missing (older API): recordings are kept. */
  keepRecording?: boolean
  /** A phone caller matched to a contact: their last calls and upcoming bookings; null or missing (older API): none. */
  callerHistory?: CallerHistory | null
  /** The workspace's time zone; missing from an older API. */
  timeZone?: string | null
  /** The webhook's during-call lookups; missing from an older API. */
  lookups?: WebhookLookup[]
  /** The business's Shopify store; missing from an older API. */
  shopify?: ShopifyCallSetup | null
  /** The texts the assistant may send the caller; missing from an older API: none. */
  texts?: TextChoice[]
  /** The business the texts come from; missing from an older API. */
  business?: string | null
  /** The workspace's country and language as they apply (workspace-locale.ts); missing from an older API: US, English. */
  workspaceCountry?: string
  workspaceLanguage?: string
  /** Linedesk Cloud: the call's usage level, decided at call start (usageLevel); null on an install without billing. */
  usageLevel?: UsageLevel | null
  /** The speech recognition model of the level that answers; null: the provider's default. */
  sttModel?: string | null
  /** The instance admin's wording for parts of the system prompt; missing from an older API. */
  promptOverrides?: PromptOverrides
}

/**
 * The assistant with its main language: the one it has; without one, the workspace language when calls can be answered
 * in it (a German workspace greets in German), else English as before.
 */
export function withWorkspaceLanguage(
  assistant: Assistant | null,
  workspaceLanguage: string | null | undefined,
): Assistant | null {
  if (!assistant || assistant.languages?.main) return assistant
  const main = mainLanguageOf(assistant.languages, workspaceLanguage)
  if (main === 'en') return assistant
  return { ...assistant, languages: { ...(assistant.languages ?? { mode: 'english', allowed: [] }), main } }
}

/**
 * The caller for the prompt: the matched contact's name and note, and their history when call.start sent it.
 * `nameConfirmed` (the team gave or confirmed the name) is only for what a person is told about the caller (a
 * transfer's briefing); the prompt has no name check.
 */
export function callerOf(
  contact: Contact | null,
  history: CallerHistory | null | undefined,
  { testCall = false }: { testCall?: boolean } = {},
): CallerContext | null {
  if (!contact) return null
  const nameConfirmed = !!contact.name?.trim() && contact.name_source === 'member'
  return {
    name: contact.name,
    note: contact.note,
    phone: contact.phone,
    nameConfirmed,
    history: history ?? null,
    ...(testCall ? { testCall } : {}),
  }
}

/**
 * The owner's texts as the call says them in the assistant's main language: a text that is still the English
 * default (greeting, closing line) becomes that language's default; written ones stay.
 */
export function inMainLanguage(assistant: Assistant | null): Assistant | null {
  const main = mainLanguageOf(assistant?.languages)
  if (!assistant || main === 'en') return assistant
  const local = (text: string) => localizedDefault(text, main)
  return {
    ...assistant,
    greeting: local(assistant.greeting),
    greeting_outside: assistant.greeting_outside ? local(assistant.greeting_outside) : assistant.greeting_outside,
    silence_closing: local(silenceClosingOf(assistant.silence_closing)),
  }
}

/** A test call from the web app ends by itself after this long, so a forgotten browser tab does not run up provider minutes. */
export const TEST_CALL_LIMIT_MS = 5 * 60_000

/**
 * How long the assistant stays on the call and what it says then: a public demo call DEMO_CALL_MAX_SECONDS, a test
 * call from the web app TEST_CALL_LIMIT_MS, a phone call the assistant's own limit (ASSISTANT_CALL_DEFAULT_MINUTES
 * without an assistant), never above ASSISTANT_CALL_MAX_MINUTES.
 */
export function callLimitOf(
  call: Pick<CallSession, 'demo' | 'businessNumber' | 'assistant'>,
  lines: Pick<SpokenLines, 'callLimit' | 'testCallLimit'>,
): { ms: number; line: string } {
  if (call.demo)
    return { ms: DEMO_CALL_MAX_SECONDS * 1000, line: demoLines(mainLanguageOf(call.assistant?.languages)).limit }
  if (call.businessNumber === null) return { ms: TEST_CALL_LIMIT_MS, line: lines.testCallLimit }
  const minutes = Math.min(
    call.assistant?.max_call_minutes ?? ASSISTANT_CALL_DEFAULT_MINUTES,
    ASSISTANT_CALL_MAX_MINUTES,
  )
  return { ms: minutes * 60_000, line: lines.callLimit }
}

/**
 * The greeting followed by the sentence that says this is a public demo call, in the assistant's main language (the
 * language the visitor picked, CallOrigin's mainLanguage), said and cached as one opening.
 */
export function withDemoOpening(assistant: Assistant | null): Assistant | null {
  if (!assistant) return assistant
  const greeting = assistant.greeting?.trim()
  const { opening } = demoLines(mainLanguageOf(assistant.languages))
  return { ...assistant, greeting: greeting ? `${greeting} ${opening}` : opening }
}

/**
 * Whether the call is to be recorded, given that this agent can record: not when its assistant does not record calls
 * or its workspace keeps no recordings (Settings, Recordings: Don't keep).
 */
export const callWantsRecording = (call: Pick<CallSession, 'assistant' | 'keepRecording'>): boolean =>
  call.assistant?.record_calls !== false && call.keepRecording !== false

/**
 * Where a call comes from. A test call may bring `businessHours` to use instead of the workspace's
 * (the call test sets "closed" for its after-hours scenario without touching the real settings).
 */
export type CallOrigin =
  | {
      kind: 'phone'
      from: string
      to: string
      room?: string
      simulated?: boolean
      spamLikely?: boolean
    }
  | ({ kind: 'test'; room: string } & TestMetadata)
  | ({ kind: 'outbound'; room: string } & OutboundDialMetadata)

/**
 * The call test's simulated on-call person and the number it stands in for (transfer is on for the test).
 * `for`: which calls go to it, urgent ones (default) or callers who ask for a person. `backup`: a second urgent
 * contact with the same condition, tried next (both answer as `answer`).
 */
export type SimulatedOnCall = { answer: SimulatedAnswer; number: string; for?: 'urgent' | 'person'; backup?: boolean }

/** The second contact of a `backup` test: Mike's condition, its own number, rings shorter so the test stays short. */
export const SIMULATED_BACKUP_NUMBER = '+15035550188'

/** The call test's transfer contacts: the simulated on-call person, and with `backup` a second one tried next. */
export function simulatedContacts({
  number,
  for: forCalls,
  backup,
}: Pick<SimulatedOnCall, 'number' | 'for' | 'backup'>): TransferContact[] {
  const first = simulatedContact(number, forCalls)
  if (!backup) return [first]
  return [
    { ...first, if_no_answer: 'next', ring_seconds: 15 },
    { ...first, id: 'backup', name: 'Sarah', number: SIMULATED_BACKUP_NUMBER, ring_seconds: 15 },
  ]
}

/** The call test's only transfer contact: the simulated on-call person, for urgent calls or for callers who ask for a person. */
export const simulatedContact = (number: string, forCalls: SimulatedOnCall['for'] = 'urgent'): TransferContact =>
  forCalls === 'person'
    ? { ...DEFAULT_TRANSFERS[0]!, name: 'Mike', number, hours_only: false }
    : {
        id: 'oncall',
        name: 'Mike',
        number,
        condition: 'Urgent: a burst pipe, flooding, a gas smell or no heat in freezing weather',
        hours_only: false,
        ring_seconds: 25,
        if_no_answer: 'message',
        enabled: true,
      }

/** What a test room's job metadata may carry: the workspace, and settings the call test uses instead of the assistant's. */
type TestMetadata = {
  workspaceId: string
  assistantId?: string
  businessHours?: BusinessHours
  outsideGreeting?: string
  onCall?: SimulatedOnCall
  /** A test call from the web app: transfers reach a simulated person who accepts (TEST_CALL_ON_CALL_LINE). */
  simulateTransfer?: boolean
  /** A public demo call from a website (CallSession.demo). */
  demo?: boolean
  /** Languages besides English the assistant speaks on this test call. */
  languages?: Language[]
  /** The one language the assistant speaks on this test call, instead of its own setting. */
  mainLanguage?: Language
  /** How this test call is answered instead of the assistant's own choice (call-test --pipeline). */
  pipeline?: VoicePipeline
  /** The realtime model this test call uses instead of the install's (call-test --realtime-model). */
  realtimeModel?: string
  /** The realtime model cannot be reached on this test call (call-test --realtime-unreachable). */
  realtimeUnreachable?: boolean
  /** A returning caller this test call plays (call-test returning-caller): a saved contact with a note and history. */
  caller?: TestCaller
  /** Behaviour switches this test call uses instead of the assistant's (a call-test scenario's `behaviours`). */
  behaviours?: Record<string, boolean>
}

/** The caller a call test plays: the contact's name, the team's note and the records call.start would send. */
export type TestCaller = { name: string; note?: string; phone: string; history?: CallerHistory }

/** Behaviour switches from job metadata: only known ids with true or false. */
function testBehaviours(value: unknown): Record<string, boolean> | undefined {
  if (!value || typeof value !== 'object') return undefined
  const entries = Object.entries(value).filter(
    ([id, on]) => (BEHAVIOUR_IDS as readonly string[]).includes(id) && typeof on === 'boolean',
  )
  return entries.length ? (Object.fromEntries(entries) as Record<string, boolean>) : undefined
}

/** A test caller from job metadata; only plain strings and the history's shape, else none. */
function parseTestCaller(value: unknown): TestCaller | undefined {
  const c = value as Partial<TestCaller> | undefined
  if (!c || typeof c.name !== 'string' || !c.name.trim() || typeof c.phone !== 'string') return undefined
  const h = c.history as Partial<CallerHistory> | undefined
  const history =
    h && Array.isArray(h.recentCalls) && Array.isArray(h.upcomingBookings) ? (h as CallerHistory) : undefined
  return {
    name: c.name,
    phone: c.phone,
    ...(typeof c.note === 'string' ? { note: c.note } : {}),
    ...(history ? { history } : {}),
  }
}

/** An OpenAI realtime model id a test call may ask for: gpt-realtime, gpt-realtime-mini, a dated one. */
export const isRealtimeModelId = (value: unknown): value is string =>
  typeof value === 'string' && /^gpt-realtime[a-z0-9.-]{0,40}$/.test(value)

export async function startCall(api: ApiClient, origin: CallOrigin): Promise<CallSession> {
  const { data } =
    origin.kind === 'phone'
      ? await api.run(callStart, {
          from: origin.from,
          to: origin.to,
          room: origin.room,
          ...(origin.simulated ? { source: 'simulated' as const } : {}),
          ...(origin.spamLikely ? { spamLikely: true } : {}),
        })
      : origin.kind === 'outbound'
        ? await api.run(
            callStartOutbound,
            { room: origin.room, assistantId: origin.assistantId, to: origin.to },
            { workspaceId: origin.workspaceId },
          )
        : await api.run(
            callStartTest,
            { room: origin.room, ...(origin.assistantId ? { assistantId: origin.assistantId } : {}) },
            { workspaceId: origin.workspaceId },
          )
  const started = data as StartData
  const {
    callId,
    workspaceId,
    contact,
    blocked = false,
    forwardingCheck = false,
    busy = false,
    overCap = false,
  } = started
  const scope = { workspaceId, ...(started.callToken ? { token: started.callToken } : {}) }
  if (started.usageLevel) console.log(`call ${callId}: usage level ${started.usageLevel}`)
  const businessHours = (origin.kind === 'test' && origin.businessHours) || started.businessHours || null
  // The call test may set an outside greeting to check without touching the real assistant.
  const outsideGreeting = origin.kind === 'test' ? origin.outsideGreeting : undefined
  const onCall = origin.kind === 'test' ? origin.onCall : undefined
  const languages = origin.kind === 'test' ? origin.languages : undefined
  const mainLanguage = origin.kind === 'test' ? origin.mainLanguage : undefined
  // A call test may pick the pipeline or the realtime model (call-test --pipeline / --realtime-model), but not on an
  // install that bills usage: the call's level was decided by the API for the assistant's own choice, and is its price.
  const billed = !!started.usageLevel
  if (billed && origin.kind === 'test' && (origin.pipeline || origin.realtimeModel))
    console.warn(
      `call ${callId}: the call test's pipeline or realtime model is ignored (usage level ${started.usageLevel})`,
    )
  const pipeline = origin.kind === 'test' && !billed ? origin.pipeline : undefined
  const behaviours = origin.kind === 'test' ? origin.behaviours : undefined
  const own = withWorkspaceLanguage(started.assistant, started.workspaceLanguage)
  const configured =
    own && (outsideGreeting || onCall || languages || mainLanguage || pipeline || behaviours)
      ? {
          ...own,
          ...(behaviours ? { behaviours: { ...(own.behaviours ?? {}), ...behaviours } } : {}),
          ...(outsideGreeting ? { greeting_outside: outsideGreeting } : {}),
          ...(onCall ? { transfers: simulatedContacts(onCall) } : {}),
          ...(languages
            ? {
                languages: {
                  ...(own.languages?.main ? { main: own.languages.main } : {}),
                  mode: 'allowed' as const,
                  allowed: languages,
                },
              }
            : {}),
          ...(mainLanguage ? { languages: { main: mainLanguage, mode: 'english' as const, allowed: [] } } : {}),
          ...(pipeline ? { call_quality: pipeline === 'realtime' ? ('ultra' as const) : ('standard' as const) } : {}),
        }
      : own
  // The greeting and instructions that apply now: outside business hours, the outside variants.
  // The greeting is said as the owner saved it; the prompt has the AI note said next if it does not say it.
  // The recording notice is part of the greeting text (LIN-819): the agent adds nothing.
  // A public demo call says that it is one right after the greeting.
  const demo = origin.kind === 'test' && origin.demo === true
  // An outbound call says the first sentence call.dial gave, in its language if it gave one, at any hour.
  const dialled =
    origin.kind === 'outbound' && configured
      ? {
          ...configured,
          greeting: origin.firstSentence,
          greeting_outside: null,
          ...(origin.language
            ? {
                languages: {
                  ...(configured.languages ?? { mode: 'english' as const, allowed: [] }),
                  main: origin.language,
                },
              }
            : {}),
        }
      : configured
  const greeted = forHours(inMainLanguage(dialled), businessHours)
  const assistant = demo ? withDemoOpening(greeted) : greeted
  // A test room (the web app's test call, a call test): there is no caller ID, and the prompt says so (B4).
  const played = origin.kind === 'test' ? origin.caller : undefined
  const caller = played
    ? { name: played.name, note: played.note ?? null, phone: played.phone, history: played.history ?? null }
    : callerOf(contact, started.callerHistory, { testCall: origin.kind === 'test' })
  const booking = started.booking ?? null
  const startedAt = Date.now()
  return {
    callId,
    ...scope,
    assistant,
    usageLevel: started.usageLevel ?? null,
    sttModel: started.sttModel ?? null,
    partnerKeys: started.keys === 'partner',
    contact,
    blocked,
    forwardingCheck,
    busy,
    overCap,
    refused: started.refused ?? null,
    businessHours,
    booking,
    caller,
    timeZone: started.timeZone ?? booking?.timeZone ?? null,
    keepRecording: started.keepRecording !== false,
    lookups: started.lookups ?? [],
    shopify: started.shopify ?? null,
    texts: started.texts ?? [],
    business: started.business ?? null,
    country: started.workspaceCountry ?? 'US',
    teamLanguage: callLanguageOf(assistant, started.workspaceLanguage),
    promptOverrides: started.promptOverrides ?? {},
    businessNumber: origin.kind === 'phone' ? origin.to : origin.kind === 'outbound' ? origin.from : null,
    ...(origin.kind === 'outbound'
      ? {
          outbound: { to: origin.to, goal: origin.goal },
          ...(started.outboundMaxMinutes ? { outboundMaxMinutes: started.outboundMaxMinutes } : {}),
        }
      : {}),
    ...(origin.kind === 'test' && origin.realtimeModel && !billed ? { realtimeModel: origin.realtimeModel } : {}),
    // Changes no price: the call keeps its level, only the model's connection never opens.
    ...(origin.kind === 'test' && origin.realtimeUnreachable ? { realtimeUnreachable: true } : {}),
    ...(demo ? { demo: true } : {}),
    ...simulatedOnCallOf(origin),
    async append(speaker, text, toolEvent) {
      await api.run(callAppendTranscript, { callId, speaker, text, atMs: Date.now() - startedAt, toolEvent }, scope)
    },
    async finish(result) {
      const done = await api.run(callFinish, { callId, ...result }, scope)
      // An older API holds nothing and omits `named`.
      const data = done.data as CallFinishData | undefined
      return { held: data?.held === true, ...(data?.named === true ? { named: true } : {}) } satisfies CallFinishData
    },
    async correctTranscript() {
      const done = await api.run(callCorrectTranscript, { callId }, scope)
      return (done.data as CorrectTranscriptData | undefined) ?? { status: 'skipped' }
    },
    async finalize(result) {
      await api.run(callFinalize, { callId, ...result }, scope)
    },
    async recordTimings(timings) {
      await api.run(callRecordTimings, { callId, ...timings }, scope)
    },
    async reportVoiceFailure(failure, keySource) {
      const input = { callId, failure, ...(keySource ? { keySource } : {}) }
      const result = await api.run(callReportVoiceFailure, input, scope)
      return (result.data as ReportVoiceFailureData | undefined)?.failure ?? failure
    },
    async reportProvidersOk(providers) {
      if (providers.length) await api.run(providerReportOk, { providers }, scope)
    },
  }
}

/** What the simulated person says on a test call from the web app, once put through. */
export const TEST_CALL_ON_CALL_LINE =
  'This is the simulated on-call person for your test call. On a real call, the person you set up would be talking to you now. Goodbye.'

/** Who answers a transfer on a test call: the call test's simulated person, or on a web app test call one who accepts. */
function simulatedOnCallOf(origin: CallOrigin): Pick<CallSession, 'simulatedOnCall' | 'simulatedOnCallLine'> {
  if (origin.kind !== 'test') return { simulatedOnCall: null }
  if (origin.onCall) return { simulatedOnCall: origin.onCall.answer }
  return origin.simulateTransfer
    ? { simulatedOnCall: 'accept', simulatedOnCallLine: TEST_CALL_ON_CALL_LINE }
    : { simulatedOnCall: null }
}

/**
 * Where the call comes from. A test room from the web app carries `{ source: 'test', workspaceId, assistantId? }`
 * in the job metadata the API signed into the browser's token; anything else is a phone call, with
 * caller and dialled number in the attributes LiveKit SIP sets (the talk page sets the same ones).
 */
export function callOrigin(jobMetadata: string, attributes: Record<string, string>, room: string): CallOrigin {
  const test = parseTestMetadata(jobMetadata)
  if (test) return { kind: 'test', room, ...test }
  const dialled = attributes['sip.trunkPhoneNumber']
  if (!dialled) throw new Error('participant has no sip.trunkPhoneNumber attribute')
  // A business's own phone system may dial its number without the "+" (LiveKit matches the trunk either way and
  // passes the number as dialled): the number is looked up as it is stored, with it.
  const to = /^[1-9]\d{6,14}$/.test(dialled) ? `+${dialled}` : dialled
  // A withheld number may come without any caller ID: it is registered as such, never as someone's number.
  const from = attributes['sip.phoneNumber'] || 'anonymous'
  warnIfNoSipHeaders(attributes)
  return {
    kind: 'phone',
    from,
    to,
    room,
    ...(spamLikely(attributes) ? { spamLikely: true } : {}),
  }
}

/** Whom to phone and why, from the dispatch call.dial signed (apps/api/src/outbound-call.ts); null for any other room. */
export function parseOutboundMetadata(metadata: string): OutboundDialMetadata | null {
  if (!metadata) return null
  try {
    const m = JSON.parse(metadata) as Partial<OutboundDialMetadata>
    if (m.source !== 'outbound') return null
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0
    if (!text(m.workspaceId) || !text(m.assistantId) || !text(m.to) || !text(m.from) || !text(m.goal)) return null
    if (!text(m.firstSentence)) return null
    return {
      source: 'outbound',
      workspaceId: m.workspaceId,
      assistantId: m.assistantId,
      to: m.to,
      from: m.from,
      goal: m.goal,
      firstSentence: m.firstSentence,
      ...(typeof m.language === 'string' && (languageCodes as string[]).includes(m.language)
        ? { language: m.language }
        : {}),
    }
  } catch {
    return null
  }
}

/** The workspace (and the assistant picked in the web app) of a test room the API signed, or null for any other room. */
export function parseTestMetadata(metadata: string): TestMetadata | null {
  if (!metadata) return null
  try {
    const parsed = JSON.parse(metadata) as {
      source?: unknown
      workspaceId?: unknown
      assistantId?: unknown
      businessHours?: unknown
      outsideGreeting?: unknown
      onCall?: unknown
      simulateTransfer?: unknown
      demo?: unknown
      languages?: unknown
      mainLanguage?: unknown
      pipeline?: unknown
      realtimeModel?: unknown
      realtimeUnreachable?: unknown
      caller?: unknown
      behaviours?: unknown
    }
    if (parsed.source !== 'test' || typeof parsed.workspaceId !== 'string' || !parsed.workspaceId) return null
    const hours = parsed.businessHours as Partial<BusinessHours> | undefined
    const businessHours =
      hours && typeof hours.openNow === 'boolean' && typeof hours.summary === 'string'
        ? { openNow: hours.openNow, summary: hours.summary }
        : undefined
    const assistantId = typeof parsed.assistantId === 'string' && parsed.assistantId ? parsed.assistantId : undefined
    const outsideGreeting =
      typeof parsed.outsideGreeting === 'string' && parsed.outsideGreeting ? parsed.outsideGreeting : undefined
    const onCall = parseSimulatedOnCall(parsed.onCall)
    const languages = Array.isArray(parsed.languages)
      ? languageCodes.filter(code => code !== 'en').filter(code => (parsed.languages as unknown[]).includes(code))
      : []
    return {
      workspaceId: parsed.workspaceId,
      ...(assistantId ? { assistantId } : {}),
      ...(businessHours ? { businessHours } : {}),
      ...(outsideGreeting ? { outsideGreeting } : {}),
      ...(onCall ? { onCall } : {}),
      ...(parsed.simulateTransfer === true ? { simulateTransfer: true } : {}),
      ...(parsed.demo === true ? { demo: true } : {}),
      ...(languages.length ? { languages } : {}),
      ...((languageCodes as readonly unknown[]).includes(parsed.mainLanguage)
        ? { mainLanguage: parsed.mainLanguage as Language }
        : {}),
      ...((VOICE_PIPELINES as readonly unknown[]).includes(parsed.pipeline)
        ? { pipeline: parsed.pipeline as VoicePipeline }
        : {}),
      ...(isRealtimeModelId(parsed.realtimeModel) ? { realtimeModel: parsed.realtimeModel } : {}),
      ...(parsed.realtimeUnreachable === true ? { realtimeUnreachable: true } : {}),
      ...(parseTestCaller(parsed.caller) ? { caller: parseTestCaller(parsed.caller) } : {}),
      ...(testBehaviours(parsed.behaviours) ? { behaviours: testBehaviours(parsed.behaviours) } : {}),
    }
  } catch {
    return null
  }
}

function parseSimulatedOnCall(value: unknown): SimulatedOnCall | undefined {
  const v = value as Partial<SimulatedOnCall> | undefined
  if (!v || typeof v.number !== 'string' || !/^\+\d{8,15}$/.test(v.number)) return undefined
  if (!simulatedAnswers.includes(v.answer as SimulatedAnswer)) return undefined
  return {
    answer: v.answer as SimulatedAnswer,
    number: v.number,
    ...(v.for === 'person' ? { for: 'person' as const } : {}),
    ...(v.backup === true ? { backup: true } : {}),
  }
}
