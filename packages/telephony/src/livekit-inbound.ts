// The install's inbound SIP trunk on LiveKit ("linedesk-inbound"): the settings both writers give it, the API
// (apps/api/src/inbound-trunk.ts, which makes it when it is missing) and the agent's setup-sip (by hand, with
// --outbound). Protobuf JSON, as LiveKit's Twirp API and SIPInboundTrunkInfo.fromJson read it.
import { sipTlsFromEnv, srtpRequiredFromEnv } from './provider.ts'

export const INBOUND_TRUNK_NAME = 'linedesk-inbound'
/** The rooms inbound calls land in: one per call, named by the dispatch rule. */
export const INBOUND_ROOM_PREFIX = 'call-'

/** The inbound trunk's audio encryption: off (plain RTP), on (SRTP when the carrier offers it), require (SRTP only). */
export type SrtpPolicy = 'off' | 'on' | 'require'
export const SRTP_SETTING = {
  off: 'SIP_MEDIA_ENCRYPT_DISABLE',
  on: 'SIP_MEDIA_ENCRYPT_ALLOW',
  require: 'SIP_MEDIA_ENCRYPT_REQUIRE',
} as const

/** What LIVEKIT_SIP_TLS asks of the inbound trunk (sipTlsFromEnv). */
export const srtpPolicyFromEnv = (env: Record<string, string | undefined> = process.env): SrtpPolicy =>
  srtpRequiredFromEnv(env) ? 'require' : sipTlsFromEnv(env) ? 'on' : 'off'

/**
 * Whether LIVEKIT_URL is LiveKit Cloud (wss://<project>.livekit.cloud) rather than a LiveKit server of the install.
 * Cloud has no local disk for egress, no ports to open, and applies a trunk's address list only once LiveKit
 * support enabled it for the project.
 */
export function isLivekitCloud(url: string | undefined | null): boolean {
  if (!url) return false
  try {
    const host = new URL(url.trim()).hostname.toLowerCase()
    return host === 'livekit.cloud' || host.endsWith('.livekit.cloud')
  } catch {
    return false
  }
}

/**
 * Whether a trunk's address list keeps other callers out: always on a LiveKit server of the install; on LiveKit
 * Cloud only once LiveKit support enabled lists for the project, which no API tells, so the operator says so with
 * LIVEKIT_CLOUD_ALLOWLIST=enabled after support confirmed it.
 */
export const addressListsApply = (env: Record<string, string | undefined> = process.env): boolean =>
  !isLivekitCloud(env.LIVEKIT_URL) || env.LIVEKIT_CLOUD_ALLOWLIST?.trim() === 'enabled'

/**
 * The inbound trunk's settings besides its name: exactly these numbers from exactly these addresses (empty: any),
 * every SIP header of the INVITE copied into the caller's attributes (`sip.h.*`: the carrier's spam flag), the
 * longest call, and the audio encryption.
 */
export function inboundTrunkSettings({
  numbers,
  allowedAddresses,
  maxCallMinutes,
  encryption = 'off',
}: {
  numbers: string[]
  allowedAddresses: string[]
  maxCallMinutes?: number
  encryption?: SrtpPolicy
}) {
  return {
    numbers,
    allowedAddresses,
    includeHeaders: 'SIP_ALL_HEADERS',
    ...(maxCallMinutes ? { maxCallDuration: `${maxCallMinutes * 60}s` } : {}),
    media: { encryption: SRTP_SETTING[encryption] },
  }
}
