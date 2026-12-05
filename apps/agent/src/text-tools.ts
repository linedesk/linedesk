// In-call SMS (LIN-941): the send_text tool texts the caller one of the texts the business set up on the
// assistant, by its name, through message.sendText: a fixed text with the values of its variables, or a text the
// assistant writes from the text's instruction. The API picks the number (the call's caller ID), builds the whole text
// and checks it. Offered only when call.start named texts (`texts`).
//
// Every word the model reads about it is in TEXT_WORDS below: a change there needs a maintainer's OK on the exact text
// (core rule 11).
import { messageSendText, type SendTextData, type TextChoice, type TextNotSentReason } from '@linedesk/actions'
import { llm } from '@livekit/agents'
import { z } from 'zod'
import type { ApiClient } from './api-client.ts'
import type { CallLog } from './call-log.ts'
import type { CallSession } from './call-session.ts'
import { nudgeIfQuiet } from './collect/collect-tools.ts'

/** What the model reads: the tool, its texts, its parameters and the results. */
export const TEXT_WORDS = {
  description:
    "Text the caller one of the business's prepared texts, to the number they are calling from. Before you send, ask exactly: \"Can I text that to you? It's one text from {business}. Message and data rates may apply; reply STOP to opt out or HELP for help. We don't share your number for marketing.\" Send only after a clear yes. Never read out a link. The texts:",
  /** One line per text in the description: `- "<name>": <fixed or fixedWithValues or written>`. */
  fixed: 'a fixed text, nothing to fill in.',
  fixedWithValues: 'a fixed text. Give "values" for: {variables}.',
  written: 'you write it in "text", as this instruction says: {instruction}',
  nameParameter: 'Which text to send, by its name.',
  valuesParameter:
    'Only for a fixed text: a value for each of its variables. Use what the caller said or what was booked on this call; ask the caller for any you do not know. Plain words, at most 100 characters each, no links.',
  textParameter:
    'Only for a text you write: the whole text, at most 300 characters. Only links that are in its instruction, written exactly so. Do not add the business name or an opt-out line; they are added.',
  sent: 'Sent. Tell the caller the text is on its way to the number they are calling from.',
  notSent: {
    off: 'Texting is not available. Do not offer it again on this call; offer another way to help.',
    no_text: 'That text does not exist. Do not offer it again on this call; offer another way to help.',
    number: 'Their number cannot get texts. Tell the caller you cannot text them, and offer another way to help.',
    bad_values:
      'A value is missing or not allowed. Each value: plain words, at most 100 characters, no links. Fix it, or ask the caller, and try once more.',
    bad_text:
      'The text is missing, too long, or has a link that is not in its instruction. Write it shorter, with only the links of its instruction, and try once more.',
    limit: 'No more texts can be sent on this call. Tell the caller, and offer another way to help.',
    opted_out:
      'Their number has opted out of texts from us. Tell the caller you cannot text them, and offer another way to help.',
    failed: 'The text could not be sent. Tell the caller, and offer another way to help.',
  } satisfies Record<TextNotSentReason, string>,
} as const

export const SEND_TEXT_TOOL = 'send_text'

/** The tool's description: the rules with the business's name, then one line per text. */
export function sendTextDescription(texts: readonly TextChoice[], business: string): string {
  const lines = texts.map(text => {
    const what =
      text.mode === 'assistant'
        ? TEXT_WORDS.written.replace('{instruction}', () => text.instruction)
        : text.variables.length
          ? TEXT_WORDS.fixedWithValues.replace('{variables}', () => text.variables.join(', '))
          : TEXT_WORDS.fixed
    return `- "${text.name}": ${what}`
  })
  return [TEXT_WORDS.description.replace('{business}', () => business), ...lines].join('\n')
}

/** What the model gets back after a send. */
export function sendTextReply(data: SendTextData | null): string {
  if (data?.status === 'sent') return TEXT_WORDS.sent
  return TEXT_WORDS.notSent[data?.status === 'not_sent' ? data.reason : 'failed']
}

export type SendTextArgs = { name: string; values?: Record<string, string | undefined>; text?: string }

/** Sends one text; never throws, so a failed request is something the assistant can say. */
export async function sendText(api: ApiClient, call: CallSession, log: CallLog, args: SendTextArgs): Promise<string> {
  const values = Object.fromEntries(
    Object.entries(args.values ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  const input = {
    callId: call.callId,
    name: args.name,
    ...(Object.keys(values).length ? { values } : {}),
    ...(args.text !== undefined ? { text: args.text } : {}),
  }
  let data: SendTextData | null = null
  try {
    data = (await api.run(messageSendText, input, call)).data as SendTextData
  } catch (e) {
    console.warn(`call ${call.callId}: send_text failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  log.record(
    'system',
    log.words.t(data?.status === 'sent' ? 'call.event.sentText' : 'call.event.textFailed', { name: args.name }),
    messageSendText.name,
  )
  return sendTextReply(data)
}

// biome-ignore lint/suspicious/noExplicitAny: tools of different parameter types in one map
type Tools = Record<string, llm.AnonFunctionTool<any, any, any>>

/**
 * The send_text tool: the text names as its choices; `values` (one optional field per variable) only when a fixed text
 * has variables, `text` only when the assistant writes one. None without texts.
 */
export function textTools(api: ApiClient, call: CallSession, log: CallLog): Tools {
  const texts = call.texts ?? []
  if (!texts.length) return {}
  const names = texts.map(t => t.name) as [string, ...string[]]
  const variables = [...new Set(texts.flatMap(t => (t.mode === 'fixed' ? t.variables : [])))]
  const written = texts.some(t => t.mode === 'assistant')
  const parameters = z.object({
    name: z.enum(names).describe(TEXT_WORDS.nameParameter),
    ...(variables.length
      ? {
          values: z
            .object(Object.fromEntries(variables.map(v => [v, z.string().optional()])))
            .optional()
            .describe(TEXT_WORDS.valuesParameter),
        }
      : {}),
    ...(written ? { text: z.string().optional().describe(TEXT_WORDS.textParameter) } : {}),
  })
  return {
    [SEND_TEXT_TOOL]: llm.tool({
      description: sendTextDescription(texts, call.business ?? ''),
      parameters,
      execute: async (args, opts: llm.ToolOptions) => {
        const reply = await sendText(api, call, log, args as SendTextArgs)
        nudgeIfQuiet(opts.ctx.session)
        return reply
      },
    }),
  }
}
