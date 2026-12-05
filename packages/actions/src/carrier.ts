// A workspace's own carrier account: by default a workspace uses the install's telephony provider
// (Server admin › Providers); an owner or admin can bring their own Telnyx or Twilio account instead. The
// credentials are stored encrypted per workspace and never come back to the browser.
import { msg } from '@linedesk/i18n'
import { z } from 'zod'
import { defineAction } from './define.ts'

export const workspaceCarriers = ['default', 'twilio', 'telnyx'] as const
export type WorkspaceCarrier = (typeof workspaceCarriers)[number]
export type OwnCarrier = Exclude<WorkspaceCarrier, 'default'>

type CarrierField = { label: string; secret: boolean; optional?: true }
/** The fields of each own carrier, in the order the form shows them. */
export const carrierFields: Record<OwnCarrier, Record<string, CarrierField>> = {
  twilio: {
    account_sid: { label: 'Account SID', secret: false },
    api_key_sid: { label: 'API key SID', secret: false },
    api_key_secret: { label: 'API key secret', secret: true },
    auth_token: { label: 'Auth token', secret: true },
  },
  telnyx: {
    api_key: { label: 'API key', secret: true },
    /** Verifies Telnyx's webhooks for this account (Telnyx signs with the account's own key pair). */
    public_key: { label: 'Webhook public key', secret: false, optional: true },
  },
}

const secret = z.string().trim().min(1).max(2000)
const sid = (prefix: string, what: string) =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^${prefix}[0-9a-fA-F]{32}$`), `${what} starts with ${prefix} followed by 32 letters and digits`)

const twilioValues = z
  .object({
    account_sid: sid('AC', 'The Account SID'),
    api_key_sid: sid('SK', 'The API key SID').optional(),
    api_key_secret: secret.optional(),
    auth_token: secret.optional(),
  })
  .strict()
  .refine(v => !!v.auth_token !== !!(v.api_key_sid && v.api_key_secret), {
    message: msg('server.input.carrier.keyOrToken'),
  })
  .refine(v => !!v.api_key_sid === !!v.api_key_secret, { message: msg('server.input.carrier.sidAndSecret') })

export const carrierSet = defineAction({
  name: 'carrier.set',
  description:
    "Choose the carrier account the workspace's phone numbers use: `default` (the install's), or the workspace's own Telnyx or Twilio account with its credentials. The credentials are replaced as a whole and stored encrypted.",
  input: z.discriminatedUnion('carrier', [
    z.object({ carrier: z.literal('default') }).strict(),
    z.object({ carrier: z.literal('twilio'), values: twilioValues }).strict(),
    z
      .object({
        carrier: z.literal('telnyx'),
        values: z
          .object({
            api_key: secret,
            public_key: z
              .string()
              .trim()
              .regex(/^[A-Za-z0-9+/]{43}=$/, msg('server.input.carrier.publicKey'))
              .optional(),
          })
          .strict(),
      })
      .strict(),
  ]),
  permission: 'settings:write',
  sensitive: ['values'],
})

export const carrierGet = defineAction({
  name: 'carrier.get',
  description:
    'Read which carrier account the workspace uses and which of its credentials are set. Secrets are never returned.',
  input: z.object({}).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const carrierTest = defineAction({
  name: 'carrier.test',
  description:
    "Check the workspace's own carrier credentials by listing the numbers of the account. Reads only: buys and changes nothing.",
  input: z.object({}).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export type CarrierFieldStatus = {
  field: string
  label: string
  secret: boolean
  set: boolean
  /** The value of a field that is not secret (the account SID). */
  value: string | null
  /** The last four characters of a stored secret of 12 characters or more. */
  last4: string | null
}
/** `data` of carrier.get. `fields` are those of the workspace's own carrier, empty for `default`. */
export type CarrierStatusData = {
  carrier: WorkspaceCarrier
  /** Whether the server can store credentials (SECRETS_KEY is set). */
  canStore: boolean
  /** Whether this server can route numbers to its SIP endpoint (LIVEKIT_SIP_ENDPOINT); without it no number can be connected. */
  sipReady: boolean
  fields: CarrierFieldStatus[]
  updatedAt: string | null
}
/** `data` of carrier.test. */
export type CarrierTestData = { ok: boolean; message: string }

const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/)

/**
 * For the voice agent: how a warm transfer from a call to `from` (the business's number that was called)
 * dials out. `default`: the number is in the install's account, so the install's `linedesk-outbound`
 * trunk. Else the LiveKit trunk of the workspace's own account (`trunkName`, which carries the account),
 * set up by the API when the carrier is set or a number is connected. No credential ever goes to the agent.
 */
export const carrierTransferTrunk = defineAction({
  name: 'carrier.transferTrunk',
  description:
    "Voice agent only: whether a warm transfer from the workspace's number `from` dials through the install's trunk or the workspace's own account's, and that trunk's name.",
  input: z.object({ from: e164 }).strict(),
  permission: 'agent',
  readOnly: true,
})
/** `sip`: the number comes from the workspace's own phone system, which also dials the transfer (sipTrunk.setOutbound). */
export type CarrierTransferTrunkData = { carrier: WorkspaceCarrier | 'sip'; trunkName: string | null }

/**
 * For the voice agent, when the workspace's trunk is missing or its carrier refused the credentials: sets
 * the carrier side up again (`linedesk-outbound-<workspace id>` in the workspace's account, a new SIP
 * password) and replaces the LiveKit trunk. Logged like any command, so the audit log shows it.
 */
export const carrierProvisionTransferTrunk = defineAction({
  name: 'carrier.provisionTransferTrunk',
  description:
    "Voice agent only: set up the outbound trunk of the workspace's own carrier account again; with `from`, a number of its own phone system, the trunk that dials through that phone system.",
  input: z.object({ from: e164.optional() }).strict(),
  permission: 'agent',
})
export type CarrierProvisionData = { trunkId: string | null }

// ─── Own phone system (SIP trunk) ────────────────────────────────────────────────────────────────────────────
// A workspace's own phone system or SIP provider sends calls for a number straight to Linedesk's SIP address, with
// the workspace's user name and password (digest). No carrier account is involved: the number stays where it is.

/** `data` of sipTrunk.get: where the phone system sends calls and how it signs in. Never the password. */
export type SipTrunkData = {
  /** Whether this server can take calls from a phone system: it has a SIP address and can store credentials. */
  available: boolean
  /** The server's SIP host (LIVEKIT_SIP_ENDPOINT), null when it has none. */
  host: string | null
  port: number
  /** `tls`: signalling over TLS with SRTP audio (LIVEKIT_SIP_TLS); else TCP and plain audio. */
  transport: 'tcp' | 'tls'
  /** The workspace's user name; null until its first number is connected. */
  username: string | null
  /**
   * Whether the call service has the workspace's numbers and its current password: false while a change has not
   * reached it yet (the server tries again within minutes). Null: not known (no number yet, or just changed).
   */
  active: boolean | null
  /** How calls are put through to a person: through the business's phone system, with these settings. Null: not set up. */
  outbound: SipOutboundData | null
  /**
   * How the phone system or provider is known: null, by the user name and password (digest); else by the address it
   * sends from, one of these addresses or ranges (providers that cannot sign in: Twilio, Telnyx, Zadarma, ...).
   */
  trusted: string[] | null
  /** The addresses Twilio and Telnyx publish for the calls they send, to fill in for a workspace that uses them. */
  providerAddresses: { twilio: string[]; telnyx: string[] }
}
export const sipOutboundTransports = ['udp', 'tcp', 'tls'] as const
/** Where Linedesk sends a call it puts through, as the business's phone system takes it. Never the password. */
export type SipOutboundData = {
  /** The phone system's SIP host, with a port when it is not the transport's usual one. */
  host: string
  transport: (typeof sipOutboundTransports)[number]
  username: string
}
/** `data` of sipTrunk.connectNumber and sipTrunk.newPassword: `password` only when a new one was made, shown once. */
export type SipTrunkSecretData = SipTrunkData & { password: string | null }

export const sipTrunkGet = defineAction({
  name: 'sipTrunk.get',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Read where the workspace's own phone system (SIP trunk) sends calls: this server's SIP address and the workspace's user name. The password is never returned.",
  input: z.object({}).strict(),
  permission: 'settings:write',
  readOnly: true,
})

export const sipTrunkConnectNumber = defineAction({
  name: 'sipTrunk.connectNumber',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Connect a number of the workspace's own phone system or SIP provider: the phone system sends its calls to this server's SIP address (`sip:<number>@<host>`), signed in with the workspace's user name and password. Buys nothing and asks no carrier. The first number makes the user name and password; the password is in the answer once.",
  input: z
    .object({
      e164: e164,
      /** The assistant that answers it (one of the workspace's). Default: the workspace's first. */
      assistantId: z.string().min(1).optional(),
    })
    .strict(),
  permission: 'settings:write',
  secretResult: ['password'],
})

export const sipTrunkNewPassword = defineAction({
  name: 'sipTrunk.newPassword',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Replace the password the workspace's own phone system signs in with. The old one stops working at once; the new one is in the answer once.",
  input: z.object({}).strict(),
  permission: 'settings:write',
  secretResult: ['password'],
})

/**
 * An address a provider sends calls from: IPv4 or IPv6, alone or as a range. No range wider than a /16 (IPv4) or a
 * /32 (IPv6): a whole network of strangers is not "trusted".
 */
const trustedAddress = z
  .string()
  .trim()
  .toLowerCase()
  .refine(value => {
    const [ip, prefix, ...rest] = value.split('/')
    if (rest.length || !ip) return false
    const bits = prefix === undefined ? null : /^\d{1,3}$/.test(prefix) ? Number(prefix) : -1
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip))
      return ip.split('.').every(part => Number(part) <= 255) && (bits === null || (bits >= 16 && bits <= 32))
    return /^[0-9a-f:]{2,39}$/.test(ip) && ip.includes(':') && (bits === null || (bits >= 32 && bits <= 128))
  }, msg('server.input.sip.address'))

export const sipTrunkSetTrusted = defineAction({
  name: 'sipTrunk.setTrusted',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set how the workspace's own phone system or SIP provider is known when it sends calls: `addresses` (IPv4/IPv6 addresses or ranges, at most a /16) for providers that cannot sign in with a user name and password (Twilio, Telnyx, Zadarma, ...); `null` for the user name and password again. Calls from other addresses are refused.",
  input: z.object({ addresses: z.array(trustedAddress).min(1).max(32).nullable() }).strict(),
  permission: 'settings:write',
})

/** A public host name or address with an optional port: "pbx.brightwater.example", "pbx.brightwater.example:5070". */
const sipHost = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}(:\d{2,5})?$|^\d{1,3}(\.\d{1,3}){3}(:\d{2,5})?$/,
    msg('server.input.sip.host'),
  )

export const sipTrunkSetOutbound = defineAction({
  name: 'sipTrunk.setOutbound',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Set how the assistant puts a call through to a person from a number of the workspace's own phone system: through that phone system, at `host` with a user name and password it accepts calls from. `outbound: null` removes it (the assistant then takes a message). The password is given with every change, stored encrypted and never returned.",
  input: z
    .object({
      outbound: z
        .object({
          host: sipHost,
          transport: z.enum(sipOutboundTransports),
          /** Only what a SIP user name is made of: it goes into the sign-in header as it is. */
          username: z
            .string()
            .trim()
            .regex(/^[A-Za-z0-9._@+-]{1,100}$/, msg('server.input.sip.username')),
          /**
           * Every time, also when only the host changes: with the stored password a new host would be sent that
           * password's digest. No line breaks or quotes (the sign-in header).
           */
          password: z.string().regex(/^[^\s"\\]{1,200}$/, msg('server.input.sip.password')),
        })
        .strict()
        .nullable(),
    })
    .strict(),
  permission: 'settings:write',
  // The whole of `outbound` is kept as `[redacted]` in the command log (a record field is redacted key by key).
  sensitive: ['outbound'],
})

/** `data` of sipTrunk.testCall: whether the phone system took the call and the phone was answered, else why not. */
export type SipTestCallData =
  | { ok: true }
  | {
      ok: false
      /**
       * `sign_in`: the phone system refused the user name or password. `refused`: it refused the call (the user may
       * not call out, or not this number). `no_answer`: the phone rang but nobody answered in time. `busy`: the line
       * was busy. `unreachable`: the phone system did not answer at that host and port.
       */
      reason: 'sign_in' | 'refused' | 'no_answer' | 'busy' | 'unreachable'
    }

export const sipTrunkTestCall = defineAction({
  name: 'sipTrunk.testCall',
  // i18n-ignore: API and MCP docs for agents and developers, not shown in the app
  description:
    "Check how calls are put through from the workspace's own phone system: rings `to` once through that phone system, with the stored settings, and hangs up when it is answered. A real call on the business's own lines. The answer says whether it was answered, else why not.",
  input: z.object({ to: e164 }).strict(),
  permission: 'settings:write',
  // Writes no rows: the runner holds no transaction while the phone rings.
  readOnly: true,
})
