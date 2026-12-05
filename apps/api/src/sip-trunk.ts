// A workspace's own phone system or SIP provider (Settings, Phone numbers, "Own phone system"): it sends the calls
// of a number straight to this server's SIP address and signs in with the workspace's user name and password
// (SIP digest). Each workspace has one LiveKit inbound trunk, "linedesk-sip-<workspace id>", that takes calls to
// exactly its own numbers with exactly its own credentials: LiveKit picks the trunk by the dialled number and then
// asks for that trunk's password, so no workspace's phone system reaches another workspace's assistant.
// The credentials are provider_settings rows of the workspace (provider `sip`), encrypted like its carrier
// credentials (workspace-carrier.ts); the password leaves the server once, in the answer that made it.
// The trunks are written with the other inbound numbers (inbound-trunk.ts); nothing here asks a carrier.
import type { SipOutboundData, SipTestCallData, SipTrunkData } from '@linedesk/actions'
import { CALL_MAX_MINUTES } from '@linedesk/actions'
import { phone_numbers, provider_settings, type Tx } from '@linedesk/db'
import { CARRIER_SIGNALING_ADDRESSES, sipTlsFromEnv, srtpRequiredFromEnv } from '@linedesk/telephony'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { createHash, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { db } from './db.ts'
import { Reject } from './handler-context.ts'
import { isLinkLocalAddress, isPrivateAddress } from './ip-address.ts'
import { createRateLimiter } from './rate-limit.ts'
import { decryptSecret, encryptSecret, hasSecretsKey, signWithSecretsKey } from './secrets.ts'
import { livekitDialer } from './forwarding-check.ts'
import { livekitSip } from './transfer-trunk.ts'
import { carrierSlot } from './workspace-carrier.ts'

type Env = Record<string, string | undefined>

/** provider_settings.provider of these rows; the slot is the carrier credentials' (rotate-secrets-key.ts reads both). */
export const SIP_PROVIDER = 'sip'
export const SIP_TRUNK_PREFIX = 'linedesk-sip-'
export const sipTrunkName = (workspaceId: string) => `${SIP_TRUNK_PREFIX}${workspaceId}`

/**
 * `trusted`: the addresses the provider sends calls from (sipTrunk.setTrusted); the trunk then takes calls from those
 * addresses without the password (providers that cannot sign in). Empty: by the user name and password.
 */
export type SipCredentials = { username: string; password: string; trusted?: readonly string[] }
type SipField = 'username' | 'password' | 'trusted' | 'out_host' | 'out_transport' | 'out_username' | 'out_password'

/** A workspace connects at most this many numbers of its own phone system, and this many in an hour. */
export const SIP_NUMBERS_MAX = 10
export const SIP_CONNECTS_PER_HOUR = 10
export const allowSipConnect = createRateLimiter({ max: SIP_CONNECTS_PER_HOUR, windowMs: 60 * 60_000 })

const newId = () => `ps_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`
/** 190 bits, letters and digits only: every phone system's form takes it. */
const newPassword = () => randomBytes(24).toString('base64url').replaceAll(/[-_]/g, 'x')
const newUsername = () => `ld${randomBytes(8).toString('hex')}`

/** Raised when sipTrunkBody's fixed settings change (headers, call length): every trunk is then written again once. */
const TRUNK_SETTINGS = 2
/** What the trunk's metadata says of the credentials it was written with, so a sync sees a password it has not got yet. */
export const credentialsMark = (c: SipCredentials) =>
  `linedesk:${TRUNK_SETTINGS}:${createHash('sha256')
    // The trusted addresses only when there are some: the trunks written before they existed keep their mark.
    .update(`${c.username}:${c.password}${c.trusted?.length ? `:${c.trusted.join(',')}` : ''}`)
    .digest('hex')
    .slice(0, 24)}`

/** Whether this server can take calls from a phone system: a SIP address and a key to store the password with. */
export const sipTrunkAvailable = (env: Env = process.env) => !!env.LIVEKIT_SIP_ENDPOINT?.trim() && hasSecretsKey()

/** The stored credentials of these workspaces in clear; a workspace whose rows cannot be read is left out. */
export async function sipCredentialsOf(tx: Tx, workspaceIds: string[]): Promise<Map<string, SipCredentials>> {
  const found = new Map<string, SipCredentials>()
  if (!workspaceIds.length) return found
  const rows = await tx
    .select()
    .from(provider_settings)
    .where(and(inArray(provider_settings.workspace_id, workspaceIds), eq(provider_settings.provider, SIP_PROVIDER)))
  for (const workspaceId of workspaceIds) {
    try {
      const value = (field: string) => {
        const row = rows.find(r => r.workspace_id === workspaceId && r.field === field)
        return row ? decryptSecret(row.value_encrypted, carrierSlot(workspaceId, SIP_PROVIDER, field)) : ''
      }
      const trusted = value('trusted')
      const credentials: SipCredentials = {
        username: value('username'),
        password: value('password'),
        ...(trusted ? { trusted: JSON.parse(trusted) as string[] } : {}),
      }
      if (credentials.username && credentials.password) found.set(workspaceId, credentials)
    } catch {
      // Another SECRETS_KEY: the trunk stays as it is until the owner makes a new password.
    }
  }
  return found
}

async function store(tx: Tx, workspaceId: string, field: SipField, value: string, actorId: string, now: string) {
  const values = {
    value_encrypted: encryptSecret(value, carrierSlot(workspaceId, SIP_PROVIDER, field)),
    last4: null,
    updated_at: now,
    updated_by: actorId,
  }
  await tx
    .insert(provider_settings)
    .values({ id: newId(), workspace_id: workspaceId, provider: SIP_PROVIDER, field, ...values })
    .onConflictDoUpdate({
      target: [provider_settings.workspace_id, provider_settings.provider, provider_settings.field],
      set: values,
    })
}

const refuseUnavailable = () => {
  if (!sipTrunkAvailable()) throw Reject.t('server.api.sipTrunkUnavailable')
}

/** The workspace's credentials, made now if it has none (its first number). `created`: the password is new. */
export async function ensureSipCredentials(tx: Tx, workspaceId: string, actorId: string, now: string) {
  refuseUnavailable()
  const existing = (await sipCredentialsOf(tx, [workspaceId])).get(workspaceId)
  if (existing) return { credentials: existing, created: false }
  const credentials = { username: newUsername(), password: newPassword() }
  await store(tx, workspaceId, 'username', credentials.username, actorId, now)
  await store(tx, workspaceId, 'password', credentials.password, actorId, now)
  return { credentials, created: true }
}

/** A new password for the same user name (a new user name too when the stored one cannot be read). */
export async function replaceSipPassword(
  tx: Tx,
  workspaceId: string,
  actorId: string,
  now: string,
): Promise<SipCredentials> {
  refuseUnavailable()
  const existing = (await sipCredentialsOf(tx, [workspaceId])).get(workspaceId)
  const credentials = { username: existing?.username ?? newUsername(), password: newPassword() }
  if (!existing) await store(tx, workspaceId, 'username', credentials.username, actorId, now)
  await store(tx, workspaceId, 'password', credentials.password, actorId, now)
  return credentials
}

/**
 * The addresses the provider sends calls from (null: the user name and password again). Kept with the credentials,
 * encrypted like them; the trunk is written again on the next sync. The user name and password stay, for the way back.
 */
export async function setSipTrusted(
  tx: Tx,
  workspaceId: string,
  addresses: string[] | null,
  actorId: string,
  now: string,
) {
  refuseUnavailable()
  await ensureSipCredentials(tx, workspaceId, actorId, now)
  if (addresses?.length) {
    await store(tx, workspaceId, 'trusted', JSON.stringify([...new Set(addresses)]), actorId, now)
    return
  }
  await tx
    .delete(provider_settings)
    .where(
      and(
        eq(provider_settings.workspace_id, workspaceId),
        eq(provider_settings.provider, SIP_PROVIDER),
        eq(provider_settings.field, 'trusted'),
      ),
    )
}
export const allowSipTrustedChange = createRateLimiter({ max: 10, windowMs: 10 * 60_000 })

/** What the settings page shows: the address to send calls to and the user name. Never the password. */
export async function sipTrunkStatus(
  tx: Tx,
  workspaceId: string,
  env: Env = process.env,
  /** `check`: ask the call service whether it has the numbers and password (not right after a change: it is written on commit). */
  { check = false, fetch: doFetch }: { check?: boolean; fetch?: typeof fetch } = {},
): Promise<SipTrunkData> {
  const secure = sipTlsFromEnv(env)
  const host = env.LIVEKIT_SIP_ENDPOINT?.trim() || null
  const credentials = hasSecretsKey() ? ((await sipCredentialsOf(tx, [workspaceId])).get(workspaceId) ?? null) : null
  const outbound = hasSecretsKey() ? await sipOutboundOf(tx, workspaceId).catch(() => null) : null
  return {
    available: sipTrunkAvailable(env),
    host,
    port: secure ? 5061 : 5060,
    transport: secure ? 'tls' : 'tcp',
    username: credentials?.username ?? null,
    // One LiveKit request each: a few a minute per workspace, beyond that it is not asked (null: not known).
    active:
      check && credentials && allowSipActiveCheck(workspaceId)
        ? await sipTrunkActive(tx, workspaceId, credentials, env, doFetch)
        : null,
    outbound: outbound && { host: outbound.host, transport: outbound.transport, username: outbound.username },
    trusted: credentials?.trusted?.length ? [...credentials.trusted] : null,
    providerAddresses: {
      twilio: [...CARRIER_SIGNALING_ADDRESSES.twilio.addresses],
      telnyx: [...CARRIER_SIGNALING_ADDRESSES.telnyx.addresses],
    },
  }
}

const allowSipActiveCheck = createRateLimiter({ max: 20, windowMs: 60_000 })

/** Whether LiveKit's trunk of the workspace has exactly its numbers and its stored credentials; null: no number, or LiveKit did not say. */
async function sipTrunkActive(
  tx: Tx,
  workspaceId: string,
  credentials: SipCredentials,
  env: Env,
  doFetch?: typeof fetch,
) {
  const numbers = await sipNumbersOf(tx, workspaceId)
  const sip = livekitSip(env, doFetch)
  if (!numbers.length || !sip) return null
  try {
    const trunk = (await sip.inboundTrunks()).find(t => t.name === sipTrunkName(workspaceId))
    return !!trunk && trunk.metadata === credentialsMark(credentials) && sameNumbers(trunk.numbers ?? [], numbers)
  } catch {
    return null
  }
}

/** The trunk LiveKit gets for a workspace: its numbers, its credentials, and the settings of the install's own trunk. */
export function sipTrunkBody(
  workspaceId: string,
  numbers: string[],
  credentials: SipCredentials,
  env: Env = process.env,
) {
  const encryption = srtpRequiredFromEnv(env)
    ? 'SIP_MEDIA_ENCRYPT_REQUIRE'
    : sipTlsFromEnv(env)
      ? 'SIP_MEDIA_ENCRYPT_ALLOW'
      : 'SIP_MEDIA_ENCRYPT_DISABLE'
  return {
    name: sipTrunkName(workspaceId),
    metadata: credentialsMark(credentials),
    numbers,
    // Trusted addresses: calls from them come in without the password (a provider cannot sign in); from no other.
    // Else the user name and password, from any address.
    ...(credentials.trusted?.length
      ? { authUsername: '', authPassword: '', allowedAddresses: [...credentials.trusted] }
      : { authUsername: credentials.username, authPassword: credentials.password }),
    // Only the INVITE's X- headers reach the call room, not every header as on the install's trunk: the phone
    // system's sign-in (Proxy-Authorization: user name, nonce, digest) would be among them.
    includeHeaders: 'SIP_X_HEADERS',
    // One harmless header always arrives, so the agent sees that headers are passed and does not warn that the
    // trunk lacks them (apps/agent/src/spam-screening.ts warnIfNoSipHeaders).
    headersToAttributes: { 'User-Agent': 'sip.h.user-agent' },
    // As the install's trunk (apps/agent/src/sip-trunks.ts): calls end after CALL_MAX_MINUTES.
    maxCallDuration: `${CALL_MAX_MINUTES * 60}s`,
    media: { encryption },
  }
}

// ─── Putting a call through: out through the business's phone system ─────────────────────────────────────────
// A call that came in from the business's phone system is put through to a person through that phone system too:
// LiveKit dials the transfer contact at the phone system's host, signed in with a user name and password the
// business made there. The business's own lines and its own bill; never the install's carrier account.

export type SipOutbound = SipOutboundData & { password: string }
const OUT_PREFIX = 'linedesk-sipout-'
const outPrefix = (workspaceId: string) => `${OUT_PREFIX}${workspaceId}-`
/**
 * The LiveKit outbound trunk's name: it carries a mark of the settings and of the address it dials, so a trunk of
 * older settings, or one made when the host's name pointed elsewhere, is never dialled through. Keyed with
 * SECRETS_KEY: the name shows in LiveKit's lists and logs and must not help anyone guess the password.
 */
export const sipOutboundTrunkName = (workspaceId: string, o: SipOutbound, address: string) =>
  `${outPrefix(workspaceId)}${signWithSecretsKey('sip-outbound-trunk', JSON.stringify([o.host, o.transport, o.username, o.password, address])).slice(0, 16)}`

/** The stored transfer settings in clear, or null when there are none. Throws when they cannot be read (another SECRETS_KEY). */
export async function sipOutboundOf(tx: Tx, workspaceId: string): Promise<SipOutbound | null> {
  const rows = await tx
    .select()
    .from(provider_settings)
    .where(and(eq(provider_settings.workspace_id, workspaceId), eq(provider_settings.provider, SIP_PROVIDER)))
  const value = (field: SipField) => {
    const row = rows.find(r => r.field === field)
    return row ? decryptSecret(row.value_encrypted, carrierSlot(workspaceId, SIP_PROVIDER, field)) : ''
  }
  const [host, transport, username, password] = [
    value('out_host'),
    value('out_transport'),
    value('out_username'),
    value('out_password'),
  ]
  if (!host || !username || !password || (transport !== 'udp' && transport !== 'tcp' && transport !== 'tls'))
    return null
  return { host, transport, username, password }
}

type Lookup = (host: string) => Promise<{ address: string }[]>
const LOOKUP_TIMEOUT_MS = 3000
/** The addresses behind a name, given up after 3 s: a slow name server never holds a request. */
const timedLookup: Lookup = host =>
  Promise.race([
    lookup(host, { all: true }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('lookup timed out')), LOOKUP_TIMEOUT_MS).unref(),
    ),
  ])

/** This server's own addresses (its SIP address, its web address, LiveKit's node address): never a phone system's host. */
async function ownAddresses(env: Env, resolve: Lookup): Promise<Set<string>> {
  const own = new Set<string>()
  const hosts = [
    env.LIVEKIT_SIP_ENDPOINT,
    env.LIVEKIT_NODE_IP,
    env.PUBLIC_URL && URL.canParse(env.PUBLIC_URL) ? new URL(env.PUBLIC_URL).hostname : '',
  ]
  for (const host of hosts.map(h => h?.trim()).filter((h): h is string => !!h)) {
    if (isIP(host)) own.add(host)
    else for (const a of await resolve(host).catch(() => [])) own.add(a.address)
  }
  return own
}

/**
 * Where LiveKit may dial for this host, or why it must not. Refused: a private, loopback or link-local address,
 * written as such or behind the name (one such address among several is enough), one of this server's own addresses
 * (ports its firewall closes to the outside are open from inside), and a name that does not resolve.
 * SIP_ALLOW_PRIVATE_HOSTS=true (a phone system in the same closed network) allows private addresses, never loopback
 * or link-local ones. `address`: the first address, which a UDP or TCP trunk dials instead of the name.
 */
export async function sipHostCheck(
  hostWithPort: string,
  env: Env = process.env,
  resolve: Lookup = timedLookup,
): Promise<{ problem: 'private' | 'unresolved' } | { problem: null; address: string }> {
  const host = hostWithPort.replace(/:\d+$/, '')
  const allowPrivate = env.SIP_ALLOW_PRIVATE_HOSTS === 'true'
  const loopback = (address: string) =>
    /^127\./.test(address) || address === '::1' || address === '0.0.0.0' || address === '::'
  const bad = (address: string) =>
    loopback(address) || isLinkLocalAddress(address) || (!allowPrivate && isPrivateAddress(address))
  if (
    !isIP(host) &&
    (host === 'localhost' ||
      host.endsWith('.localhost') ||
      (!allowPrivate && (host.endsWith('.internal') || host.endsWith('.local'))))
  )
    return { problem: 'private' }
  let addresses: string[]
  try {
    addresses = isIP(host) ? [host] : (await resolve(host)).map(a => a.address)
  } catch {
    return { problem: 'unresolved' }
  }
  if (!addresses.length || addresses.some(bad)) return { problem: 'private' }
  const own = await ownAddresses(env, resolve)
  if (addresses.some(address => own.has(address))) return { problem: 'private' }
  return { problem: null, address: addresses[0]! }
}
export const sipHostProblem = async (hostWithPort: string, env: Env = process.env, resolve: Lookup = timedLookup) =>
  (await sipHostCheck(hostWithPort, env, resolve)).problem

/**
 * What LiveKit dials: over UDP or TCP the address that was just checked (with the port), so a name that comes to
 * point elsewhere between the check and the call changes nothing; over TLS the name, which the certificate is for.
 */
const dialAddress = (o: SipOutbound, address: string) => {
  if (o.transport === 'tls') return o.host
  const port = o.host.match(/:\d+$/)?.[0] ?? ''
  return `${address.includes(':') ? `[${address}]` : address}${port}`
}

/** The trunk the workspace's transfers go out through, as stored settings and today's addresses make it; null: none (not set up, or the host is refused). */
export async function sipOutboundTrunk(
  tx: Tx,
  workspaceId: string,
  env: Env = process.env,
  resolve: Lookup = timedLookup,
) {
  const stored = await sipOutboundOf(tx, workspaceId)
  if (!stored) return null
  const checked = await sipHostCheck(stored.host, env, resolve)
  if (checked.problem) return null
  const address = dialAddress(stored, checked.address)
  return { stored, address, name: sipOutboundTrunkName(workspaceId, stored, address) }
}

/** A workspace changes its transfer settings at most this often: each change asks a name server and writes to LiveKit. */
export const allowSipOutboundChange = createRateLimiter({ max: 10, windowMs: 10 * 60_000 })

/**
 * Stores the transfer settings (null: removes them). The password is given every time: a change of the host with
 * the stored password would send that password's digest to the new host.
 */
export async function setSipOutbound(
  tx: Tx,
  workspaceId: string,
  outbound: SipOutbound | null,
  actorId: string,
  now: string,
  env: Env = process.env,
) {
  const fields: SipField[] = ['out_host', 'out_transport', 'out_username', 'out_password']
  if (!outbound) {
    await tx
      .delete(provider_settings)
      .where(
        and(
          eq(provider_settings.workspace_id, workspaceId),
          eq(provider_settings.provider, SIP_PROVIDER),
          inArray(provider_settings.field, fields),
        ),
      )
    return
  }
  refuseUnavailable()
  if (await sipHostProblem(outbound.host, env)) throw Reject.t('server.api.sipOutboundPrivate')
  await store(tx, workspaceId, 'out_host', outbound.host, actorId, now)
  await store(tx, workspaceId, 'out_transport', outbound.transport, actorId, now)
  await store(tx, workspaceId, 'out_username', outbound.username, actorId, now)
  await store(tx, workspaceId, 'out_password', outbound.password, actorId, now)
}

/** The workspace's numbers of its own phone system: the caller IDs its transfers may show. */
export const sipNumbersOf = async (tx: Tx, workspaceId: string) =>
  (
    await tx
      .select({ e164: phone_numbers.e164 })
      .from(phone_numbers)
      .where(and(eq(phone_numbers.workspace_id, workspaceId), eq(phone_numbers.carrier_account, 'sip')))
  ).map(n => n.e164)

type Deps = { env?: Env; fetch?: typeof fetch }
const sameNumbers = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(n => b.includes(n))

/**
 * Makes LiveKit's outbound trunk for the workspace's phone system match what is stored: one trunk named after the
 * settings and the address it dials, with the workspace's numbers as caller IDs; trunks of older settings go, and
 * all of them when nothing is stored, no number is left or the host is refused (checked again each time). One at a
 * time per workspace. Returns the trunk's id, null when there is none. Throws when LiveKit fails.
 */
export async function refreshSipOutboundTrunk(tx: Tx, workspaceId: string, deps: Deps = {}): Promise<string | null> {
  const sip = livekitSip(deps.env, deps.fetch)
  if (!sip) return null
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sip-outbound:${workspaceId}`}))`)
  const numbers = await sipNumbersOf(tx, workspaceId)
  const wanted = numbers.length
    ? await sipOutboundTrunk(tx, workspaceId, deps.env ?? process.env).catch(() => null)
    : null
  const existing = (await sip.outboundTrunks()).filter(trunk => trunk.name.startsWith(outPrefix(workspaceId)))
  let trunkId =
    existing.find(trunk => trunk.name === wanted?.name && sameNumbers(trunk.numbers ?? [], numbers))?.sipTrunkId ?? null
  if (wanted && !trunkId)
    trunkId = await sip.createOutboundTrunk(
      wanted.name,
      numbers,
      { address: wanted.address, username: wanted.stored.username, password: wanted.stored.password, headers: {} },
      wanted.stored.transport,
    )
  for (const trunk of existing) if (trunk.sipTrunkId !== trunkId) await sip.deleteTrunk(trunk.sipTrunkId)
  return trunkId
}

/**
 * A deleted workspace's trunks go at once, not with the next sync: the one its phone system calls in through (its
 * password would still let calls in) and the one through its phone system (which carries that system's password).
 */
export async function removeSipTrunks(workspaceId: string, deps: Deps = {}) {
  const sip = livekitSip(deps.env, deps.fetch)
  if (!sip) return
  // Each on its own: a failure with one kind never leaves the other in place. The first failure is thrown at the end.
  let failed: unknown = null
  try {
    for (const trunk of await sip.inboundTrunks())
      if (trunk.name === sipTrunkName(workspaceId)) await sip.deleteTrunk(trunk.sipTrunkId)
  } catch (e) {
    failed = e
  }
  try {
    for (const trunk of await sip.outboundTrunks())
      if (trunk.name.startsWith(outPrefix(workspaceId))) await sip.deleteTrunk(trunk.sipTrunkId)
  } catch (e) {
    failed ??= e
  }
  if (failed) throw failed
}

/** After a change that commits (settings, a number added or released): the trunk follows. Logged, never thrown. */
export async function requestSipOutboundRefresh(workspaceId: string, deps: Deps = {}): Promise<string | null> {
  try {
    return await db.transaction(tx => refreshSipOutboundTrunk(tx, workspaceId, deps))
  } catch (e) {
    console.error(
      `ALERT outbound trunk of the phone system of ${workspaceId} was not updated: ${e instanceof Error ? e.message : String(e)}`,
    )
    return null
  }
}

/**
 * A test call rings a real phone on the business's lines: a few per workspace, one at a time, and few on the server.
 * Counted in this process (several API processes each count their own).
 */
export const allowSipTestCall = createRateLimiter({ max: 5, windowMs: 10 * 60_000 })
export const allowSipTestCallOnInstall = createRateLimiter({ max: 30, windowMs: 10 * 60_000 })
export const SIP_TEST_RING_SECONDS = 20
const testing = new Set<string>()

/**
 * Rings `to` through the workspace's phone system and hangs up when it is answered. Holds no database transaction
 * while it rings. The phone system's refusal of the sign-in is not tried a second time.
 */
export async function runSipTestCall(
  workspaceId: string,
  from: string,
  to: string,
  deps: Deps = {},
): Promise<SipTestCallData> {
  if (testing.has(workspaceId) || allowSipTestCall.full(workspaceId) || allowSipTestCallOnInstall.full('install'))
    throw Reject.t('server.api.sipTestTooOften')
  testing.add(workspaceId)
  try {
    allowSipTestCall(workspaceId)
    allowSipTestCallOnInstall('install')
    const trunkId = await db.transaction(tx => refreshSipOutboundTrunk(tx, workspaceId, deps))
    if (!trunkId) throw Reject.t('server.api.sipTestNotSetUp')
    const room = `sip-test-${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`
    const refusedSignIn = new Error('last response 401')
    const dialer = livekitDialer(
      async () => trunkId,
      async () => {
        throw refusedSignIn
      },
      deps.env ?? process.env,
      deps.fetch,
    )
    const started = Date.now()
    try {
      const outcome = await dialer.dial({ to, from, room, linedeskNumber: from, ringSeconds: SIP_TEST_RING_SECONDS })
      if (outcome.kind === 'answered') return { ok: true }
      return sipTestFailure(outcome.sipStatus, outcome.message, Date.now() - started >= SIP_TEST_RING_SECONDS * 1000)
    } catch (e) {
      if (e === refusedSignIn) return { ok: false, reason: 'sign_in' }
      throw e
    } finally {
      await dialer.hangUp(room)
    }
  } finally {
    testing.delete(workspaceId)
  }
}

/** What a failed test call says of the setup, from the SIP status the phone system answered with (null: it did not answer). */
export function sipTestFailure(
  status: number | null,
  message: string,
  timedOut: boolean,
): Extract<SipTestCallData, { ok: false }> {
  // LiveKit names the phone system's last answer in its message when it gives no status ("last response 401: Unauthorized").
  const named = /last response (\d{3})/i.exec(message)
  const sipStatus = status ?? (named ? Number(named[1]) : null)
  const reason =
    sipStatus === 401 || sipStatus === 407
      ? 'sign_in'
      : sipStatus === 486 || sipStatus === 600
        ? 'busy'
        : sipStatus === 408 || sipStatus === 480 || sipStatus === 487 || (sipStatus === null && timedOut)
          ? 'no_answer'
          : sipStatus === null || sipStatus === 503
            ? 'unreachable'
            : 'refused'
  // Only the kind of failure: the phone system's exact answer would let a workspace probe other servers and numbers.
  return { ok: false, reason }
}
