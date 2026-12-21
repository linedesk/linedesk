// What Linedesk needs from a business's support mailbox: read access, nothing else (LIN-615). A mailbox connects by
// OAuth with read-only scopes; the adapters (Gmail API, Microsoft Graph) list and read messages with plain fetch.
// Tokens are not the adapter's business: it asks `accessToken()` for one per request and, after a 401, once more
// with `forceRefresh` before it gives up. No adapter sends, changes or deletes mail.

export type MailProviderName = 'google' | 'microsoft'
export const MAIL_PROVIDERS: readonly MailProviderName[] = ['google', 'microsoft']

/** Product names, as the member knows the mailbox. */
export const MAIL_PROVIDER_LABEL: Record<MailProviderName, string> = {
  google: 'Gmail',
  microsoft: 'Microsoft 365',
}

/** Gives the adapter an access token; `forceRefresh` after the provider refused the last one. */
export type AccessTokenSource = (forceRefresh?: boolean) => Promise<string>

/** A message in a listing: enough to read it later. */
export type MailMessageRef = { id: string; threadId: string }

export type MailPage = { messages: MailMessageRef[]; nextPageToken: string | null }

/** One message, its body as plain text. Untrusted text: whoever reads it fences it as data. */
export type MailMessage = {
  id: string
  /** Messages of one conversation share it (Gmail thread, Graph conversation). */
  threadId: string
  from: string
  to: string[]
  subject: string
  /** ISO 8601 in UTC. */
  sentAt: string
  /** The mailbox's own account sent it (a support answer), not a customer. */
  fromMailbox: boolean
  text: string
}

export type ListOptions = {
  /** Only messages received or sent after this instant (ISO 8601). */
  after?: string
  /** From the previous page's `nextPageToken`. */
  pageToken?: string
  /** Per page; the provider may return fewer. Default 100. */
  max?: number
}

export interface MailProvider {
  readonly name: MailProviderName
  /** Newest first, inbox and sent mail, without spam and trash. */
  listMessages(options?: ListOptions): Promise<MailPage>
  /** null when the message does not exist (any more). */
  getMessage(id: string): Promise<MailMessage | null>
  /**
   * All messages of a thread in one request, oldest first; [] when it does not exist. Optional: without it the thread
   * is read message by message (getMessage).
   */
  getThread?(threadId: string): Promise<MailMessage[]>
}

/**
 * - `auth`: the account's grant is gone or lacks the scope; someone has to connect it again.
 * - `not_found`: the message does not exist (for this account).
 * - `rate_limited`, `unavailable`: try later; `unavailable` covers timeouts and 5xx.
 * - `invalid`: the provider refused the request itself.
 */
export type MailErrorKind = 'auth' | 'not_found' | 'rate_limited' | 'unavailable' | 'invalid'

/** A provider failure. The message names the step and the provider's reason, never a token or a message's content. */
export class MailError extends Error {
  readonly provider: MailProviderName
  readonly kind: MailErrorKind
  readonly status: number | undefined
  /**
   * The provider's code when the app itself is refused, not one account: `invalid_client` and `unauthorized_client`
   * from the token endpoint, `api_disabled` (Google: the Gmail API is not enabled in the app's project).
   */
  readonly code: string | undefined

  constructor(provider: MailProviderName, kind: MailErrorKind, message: string, status?: number, code?: string) {
    super(`${MAIL_PROVIDER_LABEL[provider]}: ${message}`)
    this.provider = provider
    this.kind = kind
    this.status = status
    this.code = code
  }
}

export function errorKindOf(status: number): MailErrorKind {
  if (status === 401) return 'auth'
  if (status === 404 || status === 410) return 'not_found'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'unavailable'
  return 'invalid'
}

// biome-ignore lint/suspicious/noExplicitAny: provider JSON is read field by field
export type Json = Record<string, any>

export type HttpOptions = {
  provider: MailProviderName
  accessToken: AccessTokenSource
  fetch: typeof fetch
  timeoutMs: number
  reasonOf: (body: Json) => string | undefined
  /** A 403's kind (and optionally a clearer message and code) from the provider's body. */
  forbidden: (body: Json) => { kind: MailErrorKind; message?: string; code?: string }
  /** Waits between retries of a rate-limited request; tests pass one that does not wait. */
  sleep?: (ms: number) => Promise<void>
  /**
   * The least time between the starts of two requests of this adapter. Per-user quotas count per minute (Gmail:
   * 15,000 units, 5 per message read), so parallel readers must not start faster than the quota allows.
   */
  minIntervalMs?: number
  /** Requests in flight at most; more at once and Gmail answers 429 ("too many concurrent requests for user"). */
  maxConcurrent?: number
}

/** Retries of a rate-limited request (per-user quotas count per minute), then the request fails. */
const RATE_LIMIT_RETRIES = 4
const MAX_RETRY_WAIT_MS = 60_000

/**
 * The wait before retry `attempt` (0-based): the provider's Retry-After when it sends one, else 15, 30, 60, 60 s
 * (a per-minute quota frees up only when its minute is over).
 */
export function retryWaitMs(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter === null ? Number.NaN : Number(retryAfter)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_WAIT_MS)
  return Math.min(15_000 * 2 ** attempt, MAX_RETRY_WAIT_MS) + Math.floor(Math.random() * 1000)
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * One authorized GET for JSON with a timeout; a 401 refreshes the token once and repeats the request, and a
 * rate-limited answer is retried after a wait (Gmail's "Units per minute per user" quota, Graph's 429).
 * `what` names the step in errors ("list messages"). URLs and tokens never go into a message.
 */
export function createHttp({
  provider,
  accessToken,
  fetch: doFetch,
  timeoutMs,
  reasonOf,
  forbidden,
  sleep = wait,
  minIntervalMs = 0,
  maxConcurrent = Number.POSITIVE_INFINITY,
}: HttpOptions) {
  let inFlight = 0
  const waiting: (() => void)[] = []
  async function slot() {
    if (inFlight < maxConcurrent) {
      inFlight++
      return
    }
    await new Promise<void>(resolve => waiting.push(resolve))
  }
  function release() {
    const next = waiting.shift()
    if (next) next()
    else inFlight--
  }
  // The start time the next request may use: each request takes the next free slot, so parallel callers queue up.
  let nextStart = 0
  async function pace() {
    if (minIntervalMs <= 0) return
    const now = Date.now()
    const at = Math.max(now, nextStart)
    nextStart = at + minIntervalMs
    if (at > now) await wait(at - now)
  }
  async function send(what: string, url: string, headers: Record<string, string>, token: string) {
    try {
      return await doFetch(url, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
      throw new MailError(
        provider,
        'unavailable',
        `${what} ${timedOut ? `took longer than ${timeoutMs} ms` : 'could not reach the provider'}`,
      )
    }
  }
  return async function get(what: string, url: string, headers: Record<string, string> = {}): Promise<Json> {
    for (let attempt = 0; ; attempt++) {
      await slot()
      let res: Response
      let body: Json
      try {
        await pace()
        res = await send(what, url, headers, await accessToken())
        if (res.status === 401) res = await send(what, url, headers, await accessToken(true))
        body = (await res.json().catch(() => ({}))) as Json
      } finally {
        release()
      }
      if (res.ok) return body
      const classified = res.status === 403 ? forbidden(body) : { kind: errorKindOf(res.status) }
      if (classified.kind === 'rate_limited' && attempt < RATE_LIMIT_RETRIES) {
        await sleep(retryWaitMs(attempt, res.headers.get('retry-after')))
        continue
      }
      const reason = ('message' in classified ? classified.message : undefined) ?? reasonOf(body) ?? res.statusText
      const code = 'code' in classified ? classified.code : undefined
      throw new MailError(provider, classified.kind, `${what} failed${reason ? `: ${reason}` : ''}`, res.status, code)
    }
  }
}

/** OAuth tokens as a provider returns them, normalized. `refreshToken` is null when the provider kept the old one. */
export type OAuthTokens = { accessToken: string; refreshToken: string | null; expiresAt: string; scope: string | null }

export type OAuthClient = { clientId: string; clientSecret: string }

/** The OAuth side of a mailbox provider: consent URL, code exchange, refresh, revoke, and whose account it is. */
export interface MailOAuth {
  readonly name: MailProviderName
  readonly scopes: readonly string[]
  authorizeUrl(params: { redirectUri: string; state: string; codeChallenge: string }): string
  exchangeCode(params: { code: string; redirectUri: string; codeVerifier: string }): Promise<OAuthTokens>
  refresh(refreshToken: string): Promise<OAuthTokens>
  /** Withdraws the grant at the provider. Returns false when the provider has no way to (Microsoft). */
  revoke(token: string): Promise<boolean>
  accountEmail(accessToken: string): Promise<string>
  /** Whether the granted scopes allow reading mail (Google lets the member untick a scope). Null scope: trusted. */
  grantsMailRead(scope: string | null): boolean
}

/** POSTs a form to a token endpoint and normalizes the answer. */
export async function tokenRequest(
  provider: MailProviderName,
  what: string,
  url: string,
  form: Record<string, string>,
  doFetch: typeof fetch,
  timeoutMs: number,
): Promise<OAuthTokens> {
  let res: Response
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new MailError(provider, 'unavailable', `${what} could not reach the provider`)
  }
  const body = (await res.json().catch(() => ({}))) as Json
  if (!res.ok || typeof body.access_token !== 'string') {
    // invalid_grant: the refresh token was revoked or expired; the mailbox has to be connected again.
    const kind = body.error === 'invalid_grant' ? 'auth' : res.ok ? 'invalid' : errorKindOf(res.status)
    const reason = typeof body.error_description === 'string' ? body.error_description.split('\n')[0] : body.error
    const code = typeof body.error === 'string' ? body.error : undefined
    throw new MailError(provider, kind, `${what} failed${reason ? `: ${reason}` : ''}`, res.status, code)
  }
  const expiresIn = Number(body.expires_in) || 3600
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    scope: typeof body.scope === 'string' ? body.scope : null,
  }
}

/** PKCE (RFC 7636): a random verifier and its S256 challenge. */
export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return { verifier, challenge: base64url(new Uint8Array(digest)) }
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** The bare address of a header value ("Mike Brennan <mike@example.com>" → mike@example.com), lower case. */
export function addressOf(value: string): string {
  const angled = /<([^<>\s][^<>\s@]*@[^<>\s]+)>/.exec(value)
  // Without the brackets: the first word (between spaces, <>, commas, semicolons and quotes) with an @ inside it.
  const bare = angled?.[1] ?? value.split(/[\s<>,;"]+/).find(word => word.slice(1, -1).includes('@')) ?? value.trim()
  return bare.toLowerCase()
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
  eacute: 'é',
}

/** HTML character references in text. Unknown or invalid ones are left unchanged; one pass, so `&amp;lt;` stays `&lt;`. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
      const valid = Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
      return valid ? String.fromCodePoint(n) : entity
    }
    return ENTITIES[code.toLowerCase()] ?? entity
  })
}

const BLOCK_OPEN = /<(script|style|head)/gi
const BLOCK_CLOSE: Record<string, RegExp> = { script: /<\/script>/gi, style: /<\/style>/gi, head: /<\/head>/gi }

/** The HTML without its <script>, <style> and <head> blocks (an unclosed one stays). Linear: each end tag is looked for once past the last. */
function withoutBlocks(html: string): string {
  let out = ''
  let from = 0
  const unclosed = new Set<string>()
  const open = new RegExp(BLOCK_OPEN)
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1]!.toLowerCase()
    if (unclosed.has(name)) continue
    const close = new RegExp(BLOCK_CLOSE[name]!)
    close.lastIndex = open.lastIndex
    if (!close.exec(html)) {
      unclosed.add(name)
      continue
    }
    out += html.slice(from, m.index)
    from = close.lastIndex
    open.lastIndex = from
  }
  return out + html.slice(from)
}

function withoutComments(html: string): string {
  const out: string[] = []
  let from = 0
  let at = html.indexOf('<!--')
  while (at >= 0) {
    const close = html.indexOf('-->', at + 4)
    if (close < 0) break
    out.push(html.slice(from, at), ' ')
    from = close + 3
    at = html.indexOf('<!--', from)
  }
  out.push(html.slice(from))
  return out.join('')
}

/**
 * The text without its tags: each "<" up to the next ">" (with at least `minInside` characters between them) goes; a
 * "<" without a ">" after it stays. One pass, so a text full of "<" never takes long.
 */
export function withoutTags(text: string, minInside: 0 | 1 = 1): string {
  let out = ''
  let from = 0
  let at = text.indexOf('<')
  while (at >= 0) {
    const end = text.indexOf('>', at + 1)
    if (end < 0) break
    if (end - at - 1 >= minInside) {
      out += text.slice(from, at)
      from = end + 1
      at = text.indexOf('<', from)
    } else at = text.indexOf('<', at + 1)
  }
  return out + text.slice(from)
}

/** Plain text of an HTML body: no tags, scripts or styles; entities that matter decoded; blank runs collapsed. */
export function htmlToText(html: string): string {
  return decodeEntities(
    withoutTags(withoutBlocks(withoutComments(html)).replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, '\n')),
  )
    .replace(/(?<![ \t])[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
