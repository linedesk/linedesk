// In-call SMS (docs/architecture.md §20): during a call the assistant texts the caller one of the texts its
// business set up: a fixed text with its variables filled, or one the assistant wrote from the text's instruction. The
// install holds the provider (Server admin › Providers › In-call SMS, Telnyx); a server admin turns it on per
// workspace (workspace.setTexts). A text goes out from the workspace's number the call used, only when it is one of
// the numbers registered for SMS, to the call's caller ID; it always reads "<business>: <text> Reply STOP to opt out,
// HELP for help." (smsText), and every attempt is a text_messages row (the call view shows it, the limits count it).
// The send runs in the preparer, outside the action's transaction: first, under one advisory lock, the limits are
// counted and a `pending` row is stored (so sends at the same moment count each other); then the text goes out and
// the row gets its status, committed on its own (a failed action transaction never loses a sent text). The handler
// only returns the row.
import {
  callLanguageOf,
  customVariablesOf,
  fillText,
  isTextableNumber,
  type SendTextData,
  senderNumbersOf,
  TEXT_FINAL_MAX,
  type TextChoice,
  textContentProblem,
  type TextNotSentReason,
  TEXTS_PER_CALL,
  TEXTS_PER_INSTALL_PER_DAY,
  TEXTS_PER_NUMBER_PER_DAY,
  TEXTS_PER_WORKSPACE_PER_DAY,
  writtenText,
} from '@linedesk/actions'
import { assistants, calls, contacts, organization, text_messages, type Tx, workspace_settings } from '@linedesk/db'
import type { Assistant, Call, TextTemplate } from '@linedesk/db/types'
import { getT } from '@linedesk/i18n/server'
import {
  createDevTextProvider,
  createTelnyxTextProvider,
  TextMessageError,
  type TextMessageProvider,
} from '@linedesk/telephony'
import { and, eq, gt, inArray, type SQL, sql } from 'drizzle-orm'
import { db } from './db.ts'
import { type Handler, type Preparer, Reject } from './handler-context.ts'
import { serverEnv } from './instance-env.ts'
import { activeProvider } from './provider-settings.ts'
import { workspaceLocale } from './workspace-locale.ts'

type Env = Record<string, string | undefined>
type Reader = Pick<typeof db, 'select'>

/** A call the assistant may still text from: live, or ended at most this long ago (the agent's last tool turn). */
const RECENT_CALL_MS = 10 * 60_000
const DAY_MS = 24 * 3600_000
/**
 * The install's text message provider and the numbers it may send from (`registered`: the numbers registered for SMS,
 * each in an approved 10DLC campaign of its business; `any` for the dev provider, which only logs).
 */
export type TextSender = { provider: TextMessageProvider; registered: ReadonlySet<string> | 'any' }

/**
 * The install's text message sender: Telnyx from Server admin › Providers › In-call SMS once its key, profile and
 * numbers registered for SMS are stored; else, with TEXT_MESSAGES_TO_LOG=true (development, tests), the dev provider
 * that only logs, never when NODE_ENV=production (a text that only went to a log is a broken promise to a caller).
 * null: none, and the assistant offers no texts.
 */
export async function textSender(tx: Reader, env: Env = serverEnv()): Promise<TextSender | null> {
  const active = await activeProvider(tx as Tx, 'messaging', env).catch(e => {
    console.error('text messages: could not read the provider settings', e instanceof Error ? e.message : e)
    return null
  })
  if (active?.provider === 'telnyx_sms') {
    const value = (field: string) => active.config[field]?.value?.trim() || ''
    const registered = senderNumbersOf(value('sender_numbers'))
    if (registered.length)
      return {
        provider: createTelnyxTextProvider({
          apiKey: value('api_key'),
          messagingProfileId: value('messaging_profile_id'),
        }),
        registered: new Set(registered),
      }
  }
  if (env.TEXT_MESSAGES_TO_LOG !== 'true') return null
  if (env.NODE_ENV === 'production') {
    console.warn('text messages: TEXT_MESSAGES_TO_LOG is ignored with NODE_ENV=production; set up In-call SMS')
    return null
  }
  return { provider: createDevTextProvider(), registered: 'any' }
}

/** The workspace's own number on a call: the number called on an incoming call, the caller ID of an outgoing one. */
export const ownNumberOf = (call: Pick<Call, 'direction' | 'from_number' | 'to_number'>) =>
  call.direction === 'out' ? call.from_number : call.to_number

/** Whether the sender may text from this number of the workspace: one of the numbers registered for SMS. */
export const sendsFrom = (sender: TextSender, number: string | null | undefined): number is string =>
  !!number && (sender.registered === 'any' || sender.registered.has(number))

/** Whether a server admin turned In-call SMS on for the workspace (workspace_settings.texts_enabled). */
export async function textsEnabled(tx: Reader, workspaceId: string): Promise<boolean> {
  const [row] = await tx
    .select({ on: workspace_settings.texts_enabled })
    .from(workspace_settings)
    .where(eq(workspace_settings.workspace_id, workspaceId))
  return row?.on === true
}

/** What the agent learns about one text: a fixed text's variables it fills (caller_name only while unknown). */
export function textChoice(text: TextTemplate, callerName: string | null | undefined): TextChoice {
  if (text.mode === 'assistant') return { name: text.name, mode: 'assistant', instruction: text.instruction }
  const own = customVariablesOf(text.body)
  const needsName = !callerName?.trim() && text.body.includes('{caller_name}')
  return { name: text.name, mode: 'fixed', variables: needsName ? ['caller_name', ...own] : own }
}

/**
 * What call.start tells the agent it may text: the assistant's texts, when texts are on for the workspace, the install
 * has a sender, the workspace's number on the call (`own`) is registered for SMS and the caller's number can get a
 * text (US or Canada). Else none.
 */
export async function textsForCall(
  tx: Tx,
  workspaceId: string,
  assistant: Pick<Assistant, 'text_templates'> | null,
  call: { from: string; own: string; callerName?: string | null },
): Promise<TextChoice[]> {
  const texts = (assistant?.text_templates ?? []).filter(t => !textContentProblem(t))
  if (!texts.length || !isTextableNumber(call.from)) return []
  if (!(await textsEnabled(tx, workspaceId))) return []
  const sender = await textSender(tx)
  if (!sender || !sendsFrom(sender, call.own)) return []
  return texts.map(text => textChoice(text, call.callerName))
}

/**
 * The whole text a caller gets, in the call's language (the catalog's English where it has no translation): the
 * business's name, the text, and the opt-out line. The business sets neither the name before nor the line after.
 */
export const smsText = (business: string, body: string, locale: string | null | undefined) =>
  getT(locale).t('email.sms.text', { business, body })

/** The row of one attempt, without its id and time. */
type Attempt = Omit<typeof text_messages.$inferInsert, 'id' | 'created_at' | 'version'>
/** What the preparer did: the agent's answer, and the id of the row it stored (null: none, nothing could go out). */
type Prepared = { data: SendTextData; rowId: string | null }

const notSent = (reason: TextNotSentReason, rowId: string | null = null): Prepared => ({
  data: { status: 'not_sent', reason },
  rowId,
})

/** The text by the name the agent passed (any case), or null. */
const textNamed = (texts: readonly TextTemplate[], name: string) =>
  texts.find(t => t.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null

/** Every text decision of the install takes this lock: the counts below and the pending row are one step. */
const SEND_LOCK = 'text_messages:send'
/** Rows that count against a limit: sent, or on their way (a send that crashed half-way may have gone out). */
const COUNTED = ['sent', 'pending'] as const

/**
 * Whether the limits allow one more text: TEXTS_PER_CALL for the call; in the last 24 hours TEXTS_PER_NUMBER_PER_DAY
 * for the number, TEXTS_PER_WORKSPACE_PER_DAY for the workspace and TEXTS_PER_INSTALL_PER_DAY for the install.
 */
async function withinLimits(tx: Reader, workspaceId: string, callId: string, to: string, now: string) {
  const since = new Date(Date.parse(now) - DAY_MS).toISOString()
  const count = async (where: SQL | undefined) => {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(text_messages)
      .where(and(inArray(text_messages.status, [...COUNTED]), where))
    return row?.n ?? 0
  }
  const recent = gt(text_messages.created_at, since)
  return (
    (await count(eq(text_messages.call_id, callId))) < TEXTS_PER_CALL &&
    (await count(and(eq(text_messages.to_number, to), recent))) < TEXTS_PER_NUMBER_PER_DAY &&
    (await count(and(eq(text_messages.workspace_id, workspaceId), recent))) < TEXTS_PER_WORKSPACE_PER_DAY &&
    (await count(recent)) < TEXTS_PER_INSTALL_PER_DAY
  )
}

/**
 * Under the install's send lock: the limits, then a `pending` row for this text (committed when this returns). null:
 * a limit is reached, and a `limited` row is stored instead.
 */
async function reserveText(attempt: Attempt, now: string): Promise<string | null> {
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${SEND_LOCK}))`)
    const allowed = await withinLimits(tx, attempt.workspace_id, attempt.call_id, attempt.to_number, now)
    const id = newId()
    await tx
      .insert(text_messages)
      .values({ id, created_at: now, ...attempt, ...(allowed ? {} : { status: 'limited', error: 'limit' }) })
    return allowed ? id : null
  })
}

/** The outcome of a text on its row, committed on its own. */
const settleText = (id: string, set: Partial<Attempt>) =>
  db.update(text_messages).set(set).where(eq(text_messages.id, id))

/** The call of the workspace the agent may still text from, or a refusal. */
async function textableCall(workspaceId: string, callId: string, now: string) {
  const [call] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.workspace_id, workspaceId)))
  if (!call) throw Reject.t('server.api.callNotFound')
  const recent =
    call.status === 'live' || (!!call.ended_at && Date.parse(now) - Date.parse(call.ended_at) < RECENT_CALL_MS)
  if (!recent) throw Reject.t('server.api.callNotFound')
  return call
}

/** What the agent passes to message.sendText. */
export type SendTextInput = { callId: string; name: string; values?: Record<string, string>; text?: string }

/** The known name of the call's caller (their contact's name), or null. */
async function callerNameOf(call: Pick<Call, 'contact_id' | 'workspace_id'>): Promise<string | null> {
  if (!call.contact_id) return null
  const [contact] = await db
    .select({ name: contacts.name })
    .from(contacts)
    .where(and(eq(contacts.id, call.contact_id), eq(contacts.workspace_id, call.workspace_id)))
  return contact?.name?.trim() || null
}

/** Decides and sends one text (message.sendText); never throws for a text that cannot go out, only for a wrong call. */
export async function prepareSendText(
  workspaceId: string,
  input: SendTextInput,
  now: string,
  sender?: TextSender | null,
): Promise<Prepared> {
  const call = await textableCall(workspaceId, input.callId, now)
  const provider = sender === undefined ? await textSender(db) : sender
  // From the workspace's number the call used, only when it is registered for SMS (never another number of the pool).
  const from = ownNumberOf(call)
  if (!provider || !sendsFrom(provider, from) || !(await textsEnabled(db, workspaceId))) return notSent('off')
  const [assistant] = call.assistant_id
    ? await db
        .select()
        .from(assistants)
        .where(and(eq(assistants.id, call.assistant_id), eq(assistants.workspace_id, workspaceId)))
    : []
  // A stored text that no longer passes the checks is not sent.
  const template = textNamed(assistant?.text_templates ?? [], input.name)
  if (!assistant || !template || textContentProblem(template)) return notSent('no_text')
  // Only the caller of an incoming phone call, by the caller ID the call was filed with: never a number from the agent.
  const to = call.direction === 'in' && call.source === 'phone' ? call.from_number : null
  if (!isTextableNumber(to)) return notSent('number')
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, workspaceId))
  const business = org?.name ?? ''
  const body =
    template.mode === 'fixed'
      ? fillText(template.body, { business, caller_name: (await callerNameOf(call)) ?? undefined }, input.values)
      : writtenText(input.text, template.instruction)
  if (body === null) return notSent(template.mode === 'fixed' ? 'bad_values' : 'bad_text')
  const locale = await workspaceLocale(db as unknown as Tx, workspaceId)
  const text = smsText(business, body, callLanguageOf(assistant, locale.resolvedLanguage))
  if (text.length > TEXT_FINAL_MAX) return notSent('bad_text')
  const rowId = await reserveText(
    {
      workspace_id: workspaceId,
      call_id: call.id,
      to_number: to,
      template_name: template.name,
      body: text,
      status: 'pending',
    },
    now,
  )
  if (!rowId) return notSent('limit')
  try {
    const sent = await provider.provider.send({ from, to, text })
    await settleText(rowId, { status: 'sent', provider_message_id: sent.id })
    return { data: { status: 'sent' }, rowId }
  } catch (e) {
    const code = e instanceof TextMessageError ? e.code : 'failed'
    console.warn(`call ${call.id}: text not sent (${code}): ${e instanceof Error ? e.message : String(e)}`)
    const status = code === 'opted_out' ? 'opted_out' : 'failed'
    await settleText(rowId, { status, error: status })
    return notSent(status, rowId)
  }
}

const newId = () => `txt_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`

export const textPreparers: Record<string, Preparer> = {
  'message.sendText': async ({ actor, now }, input: SendTextInput) => {
    if (!actor.workspaceId) throw new Reject('no workspace (send x-workspace-id)')
    return prepareSendText(actor.workspaceId, input, now)
  },
}

export const textHandlers: Record<string, Handler> = {
  // A server admin turns In-call SMS on or off for one workspace (the setting row exists for every workspace).
  'workspace.setTexts': async ({ tx }, input: { workspaceId: string; enabled: boolean }) => {
    const [row] = await tx
      .update(workspace_settings)
      .set({ texts_enabled: input.enabled })
      .where(eq(workspace_settings.workspace_id, input.workspaceId))
      .returning({ id: workspace_settings.workspace_id })
    if (!row) throw Reject.t('server.api.noSuchWorkspace')
    return { rows: {}, data: { workspaceId: input.workspaceId, enabled: input.enabled } }
  },
  // The text went out (or not) in the preparer, which stored its row; here the row is returned.
  'message.sendText': async ({ tx, prepared }) => {
    const { data, rowId } = prepared as Prepared
    const [row] = rowId ? await tx.select().from(text_messages).where(eq(text_messages.id, rowId)) : []
    return { rows: row ? { text_messages: [row] } : {}, data }
  },
}
