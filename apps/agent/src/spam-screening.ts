// What the caller's carrier said about the call, read from the SIP INVITE headers LiveKit SIP copies into the caller's
// participant attributes as `sip.h.<header>` (the inbound trunk passes all headers: sip-trunks.ts).
// Spam screening: Telnyx inbound call screening in flag mode adds `X-Telnyx-Call-Screening: SPAM LIKELY`.

type Attributes = Record<string, string>

/** Whether LiveKit SIP passed the INVITE's headers at all; without them the carrier's spam flag cannot be read. */
export const hasSipHeaders = (attributes: Attributes): boolean =>
  Object.keys(attributes).some(key => key.startsWith('sip.h.'))

let warnedNoHeaders = false
/**
 * Warns once per worker when a phone call arrives without SIP headers: the inbound trunk does not pass them (run
 * setup-sip, which sets it), so the carrier's spam flag cannot be read.
 */
export function warnIfNoSipHeaders(attributes: Attributes) {
  if (warnedNoHeaders || hasSipHeaders(attributes)) return
  warnedNoHeaders = true
  console.warn(
    "spam screening: this call came without SIP headers, so the carrier's spam flag cannot be read. Run `pnpm --filter @linedesk/agent setup-sip <numbers>` so the inbound trunk passes all headers.",
  )
}

/** Whether the carrier's spam screening flagged the call. */
export const spamLikely = (attributes: Attributes): boolean =>
  /spam/i.test(attributes['sip.h.x-telnyx-call-screening'] ?? '')
