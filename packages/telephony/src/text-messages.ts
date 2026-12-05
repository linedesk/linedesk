// Text messages (LIN-941): the assistant texts a caller a link the business set up. The API talks to
// TextMessageProvider only; Telnyx's messaging API lives here. https://developers.telnyx.com/api/messaging/send-message

/** `opted_out`: the recipient sent STOP to this sender, the carrier blocks the text. `failed`: anything else. */
export type TextMessageErrorCode = 'opted_out' | 'failed'

export class TextMessageError extends Error {
  readonly code: TextMessageErrorCode
  readonly status?: number

  constructor(code: TextMessageErrorCode, message: string, status?: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface TextMessageProvider {
  readonly name: 'telnyx' | 'dev'
  /** Sends one text; the provider's message id. Throws TextMessageError. */
  send(message: { from: string; to: string; text: string }): Promise<{ id: string }>
}

const API = 'https://api.telnyx.com/v2'
/** Telnyx's error code for a recipient who sent STOP to the sending number. */
const TELNYX_OPTED_OUT = '40300'
/** Longest one send may take: the assistant waits for it during the call. */
export const TEXT_SEND_TIMEOUT_MS = 10_000

export interface TelnyxTextOptions {
  apiKey: string
  messagingProfileId: string
  fetch?: typeof fetch
  timeoutMs?: number
}

type TelnyxError = { code?: string; title?: string; detail?: string }

/** The error Telnyx answered with, as a TextMessageError; its own words stay out of the message (they can quote the number). */
function telnyxError(status: number, body: unknown): TextMessageError {
  const errors = ((body as { errors?: TelnyxError[] } | null)?.errors ?? []) as TelnyxError[]
  if (errors.some(e => String(e.code) === TELNYX_OPTED_OUT))
    return new TextMessageError('opted_out', 'telnyx: recipient opted out', status)
  const codes = errors
    .map(e => e.code)
    .filter(Boolean)
    .join(',')
  return new TextMessageError('failed', `telnyx: HTTP ${status}${codes ? ` (${codes})` : ''}`, status)
}

export function createTelnyxTextProvider(options: TelnyxTextOptions): TextMessageProvider {
  const doFetch = options.fetch ?? fetch
  const timeoutMs = options.timeoutMs ?? TEXT_SEND_TIMEOUT_MS
  return {
    name: 'telnyx',
    async send({ from, to, text }) {
      let res: Response
      try {
        res = await doFetch(`${API}/messages`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            accept: 'application/json',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ from, to, text, messaging_profile_id: options.messagingProfileId }),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (e) {
        throw new TextMessageError('failed', `telnyx: ${e instanceof Error ? e.name : 'request failed'}`)
      }
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) throw telnyxError(res.status, body)
      const id = (body as { data?: { id?: unknown } } | null)?.data?.id
      if (typeof id !== 'string' || !id) throw new TextMessageError('failed', 'telnyx: no message id', res.status)
      return { id }
    },
  }
}

/** Development and tests: nothing leaves the server, the text goes to the log. */
export function createDevTextProvider(log: (line: string) => void = console.log): TextMessageProvider {
  let sent = 0
  return {
    name: 'dev',
    async send({ from, to, text }) {
      sent += 1
      log(`[text message] from ${from} to ${to}: ${text}`)
      return { id: `dev_${Date.now()}_${sent}` }
    },
  }
}
