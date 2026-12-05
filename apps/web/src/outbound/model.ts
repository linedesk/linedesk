// Outbound calls (LIN-873): the assistant phones someone towards a goal (call.dial) and takes instructions while the
// call runs (call.guide). Who sees the page, the list of outbound calls, the New call form's input and the log of
// the instructions sent to a call.
import { dialogOf } from '../shell/dialogAddress.ts'
import {
  DIAL_FIRST_SENTENCE_MAX,
  DIAL_GOAL_MAX,
  parseRetryDelay,
  phoneNumberProblem,
  RETRY_PRESETS,
  type RetryPreset,
  retryDelayMinutes,
  type WorkspaceSettingsData,
} from '@linedesk/actions'
import type { Call, TranscriptSegment } from '@linedesk/db/types'
import { i18n } from '../i18n/index.tsx'
import { readStoredJson, writeStoredJson } from '../safeStorage.ts'

/** The page's route and hash (`#outbound`, one call: `#outbound/<call id>`). */
export const OUTBOUND_ROUTE = 'outbound'
export const outboundHash = (callId?: string | null) => (callId ? `#outbound/${callId}` : '#outbound')
/** The call a `#outbound/<id>` hash opens, or null. */
export function outboundCallIdOf(hash: string): string | null {
  const [path = ''] = hash.replace(/^#/, '').split('?')
  const [page, id, ...rest] = path.split('/')
  // `#outbound/new` is the New call dialog (shell/dialogAddress.ts), not a call.
  return page === OUTBOUND_ROUTE && id && rest.length === 0 && !dialogOf(hash) ? id : null
}

/**
 * Whether this person gets the Outbound calls page: `on` with the permission to dial (owners and admins; also while
 * an instance admin is signed in as them, who sees the page but never dials) once a server admin turned outbound calls on for the workspace; `loading` while the
 * workspace's settings are not known yet; `off` otherwise.
 */
export type OutboundAccess = 'on' | 'off' | 'loading'
export function outboundAccess(
  me: { permissions: readonly string[] },
  settings: { data: Pick<WorkspaceSettingsData, 'outboundCallsEnabled'> | undefined; error: string | null },
): OutboundAccess {
  if (!me.permissions.includes('call:dial')) return 'off'
  if (!settings.data) return settings.error ? 'off' : 'loading'
  return settings.data.outboundCallsEnabled ? 'on' : 'off'
}

/** The workspace's outbound calls, newest first (test and sample calls left out). */
export const outboundCalls = (calls: readonly Call[]): Call[] =>
  calls
    .filter(c => c.direction === 'out' && !c.deleted_at && c.source === 'phone')
    .sort((a, b) => b.started_at.localeCompare(a.started_at))

export const isLive = (call: Pick<Call, 'status' | 'ended_at'>) => call.status === 'live' && !call.ended_at

/**
 * What New call holds. `assistantId` "" is the workspace's default assistant. `retry`: "If not reached, try again",
 * one of RETRY_PRESETS.
 */
export type DialForm = { to: string; goal: string; firstSentence: string; assistantId: string; retry: RetryPreset }
export type DialInput = { to: string; goal: string; first_sentence: string; assistantId?: string; retry?: string[] }
/** Where a problem with the form is shown. */
export type DialProblem = { field: 'to' | 'goal' | 'firstSentence'; text: string }

/** At least this long, as call.dial checks it. */
const GOAL_MIN = 10

/** call.dial's input from New call, or the first problem with it (shown under its field). */
export function dialInput(form: DialForm): { input: DialInput } | { problem: DialProblem } {
  const { t } = i18n()
  const to = form.to.trim()
  if (!to) return { problem: { field: 'to', text: t('call.outbound.new.enterNumber') } }
  const numberProblem = phoneNumberProblem(to, i18n())
  if (numberProblem) return { problem: { field: 'to', text: numberProblem } }
  const goal = form.goal.trim()
  if (goal.length < GOAL_MIN) return { problem: { field: 'goal', text: t('call.outbound.new.goalTooShort') } }
  if (goal.length > DIAL_GOAL_MAX) return { problem: { field: 'goal', text: t('call.outbound.new.tooLong') } }
  const first = form.firstSentence.trim()
  if (!first) return { problem: { field: 'firstSentence', text: t('call.outbound.new.enterFirstSentence') } }
  if (first.length > DIAL_FIRST_SENTENCE_MAX)
    return { problem: { field: 'firstSentence', text: t('call.outbound.new.tooLong') } }
  const retry = RETRY_PRESETS[form.retry]
  return {
    input: {
      to,
      goal,
      first_sentence: first,
      ...(form.assistantId ? { assistantId: form.assistantId } : {}),
      ...(retry.length ? { retry: [...retry] } : {}),
    },
  }
}

/** The order New call offers the retry presets in. */
export const RETRY_CHOICES: readonly RetryPreset[] = ['none', 'once', 'three']

/** One delay in words: "10 min later", "1 hr later", "next day, same time". */
function delayWords(delay: string): string {
  const { t, format } = i18n()
  const parsed = parseRetryDelay(delay)
  if (!parsed) return delay
  if (parsed.unit === 'd') return t('call.outbound.retry.daysLater', { count: parsed.amount })
  return t('call.outbound.retry.later', { duration: format.duration(retryDelayMinutes(parsed) * 60, 'short') })
}

/** A retry preset as New call names it: "Don't try again", "Once more, 10 min later", "3 more times: …". */
export function retryPresetLabel(preset: RetryPreset): string {
  const { t, format } = i18n()
  const delays = RETRY_PRESETS[preset]
  if (!delays.length) return t('call.outbound.retry.none')
  return t('call.outbound.retry.after', { count: delays.length, delays: format.list(delays.map(delayWords)) })
}

/** The goal of a call: the one this browser dialled it with, else the first call's of its tries (call.dial `retry`). */
export function goalOfChain(call: Pick<Call, 'room' | 'retry_chain_id'>, calls: readonly Call[]): string | null {
  const own = goalOf(call)
  if (own || !call.retry_chain_id) return own
  for (const other of calls) if (other.retry_chain_id === call.retry_chain_id && goalOf(other)) return goalOf(other)
  return null
}

/** call.dial's answer. */
export type DialResult = { room: string; to: string; from: string; assistantId: string }

// The goal is not stored with the call: this browser keeps the goals it dialled, by room, so the list and the call
// can show them (a call dialled elsewhere, over MCP or the API, shows its title instead).
const GOALS_KEY = 'linedesk.outbound.goals'
const GOALS_KEPT = 100
type Goals = Record<string, { goal: string; at: number }>

export function rememberGoal(room: string, goal: string, now = Date.now()) {
  const goals = readStoredJson<Goals>('local', GOALS_KEY) ?? {}
  goals[room] = { goal, at: now }
  const kept = Object.entries(goals)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, GOALS_KEPT)
  writeStoredJson('local', GOALS_KEY, Object.fromEntries(kept))
}

export function goalOf(call: Pick<Call, 'room'>): string | null {
  if (!call.room) return null
  return readStoredJson<Goals>('local', GOALS_KEY)?.[call.room]?.goal ?? null
}

/** An instruction sent from this page: `sending` until call.guide answers, then `sent` or `failed` (with why). */
export type SentInstruction = {
  id: string
  callId: string
  text: string
  at: number
  state: 'sending' | 'sent' | 'failed'
  error?: string
}

/** One line of a call's instruction log: from the transcript (the agent wrote it), or sent here and not in it yet. */
export type LogLine =
  | { kind: 'transcript'; id: string; text: string; atMs: number }
  | { kind: 'sent'; id: string; text: string; at: number; state: SentInstruction['state']; error?: string }

/** call.guide's lines in the transcript (system lines of the tool call.guide). */
export const guideSegments = (segments: readonly TranscriptSegment[]) =>
  segments.filter(s => s.speaker === 'system' && s.tool_event?.tool === 'call.guide')

/**
 * The instructions this call got, in the order sent: the transcript's lines first (every instruction the assistant
 * took, from anyone), then the ones sent from this page that the transcript does not show yet.
 */
export function instructionLog(segments: readonly TranscriptSegment[], sent: readonly SentInstruction[]): LogLine[] {
  const lines = guideSegments(segments)
  const fromTranscript: LogLine[] = lines.map(s => ({
    kind: 'transcript',
    id: s.id,
    text: s.tool_event?.label ?? s.text,
    atMs: s.at_ms,
  }))
  const waiting: LogLine[] = sent
    .filter(i => i.state !== 'sent' || !lines.some(s => (s.tool_event?.label ?? s.text).includes(i.text)))
    .map(i => ({ kind: 'sent', id: i.id, text: i.text, at: i.at, state: i.state, error: i.error }))
  return [...fromTranscript, ...waiting]
}
