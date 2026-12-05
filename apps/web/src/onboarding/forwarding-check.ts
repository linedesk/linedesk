// What the owner sees after a forwarding check (onboarding concept, 6c): one line on what happened and the one
// next thing to try. The check itself runs on the server (phoneNumber.checkForwarding).
import { type ForwardingCheckView, forwardingGuideById, isFallbackGuide, type LineLookupData } from '@linedesk/actions'
import type { PhoneNumber } from '@linedesk/db/types'
import { type MessageKey, msg } from '@linedesk/i18n'
import { brandName } from '../brand.ts'
import { i18n } from '../i18n/index.tsx'

/**
 * `fixes`: what the owner can switch to in one click when forwarding the missed calls doesn't work on their line:
 * forward every call (forward_all), or give out the Linedesk number itself (new). `tone`: the Note it shows as
 * (success only for a real check that worked; warning for a problem on the line; neutral while it rings, for a
 * simulated result and when it could not be checked).
 */
export type CheckResultText = {
  title: string
  next: string | null
  ok: boolean
  tone: 'success' | 'warning' | 'neutral'
  fixes?: ('forward_all' | 'new')[]
}

/**
 * `forwardsAll`: the number is set up to forward every call (forward_all), not only the ones nobody answers, so the
 * texts speak of every call.
 */
export function checkResultText(
  check: Pick<ForwardingCheckView, 'status' | 'ringSeconds' | 'detail'> & { simulated?: boolean },
  assistant: string,
  forwardsAll = false,
): CheckResultText {
  const { t } = i18n()
  // Which calls the texts speak of: every call to the business number, or the ones nobody answers.
  const calls = forwardsAll ? 'all' : 'missed'
  switch (check.status) {
    case 'dialing':
      return { title: t('onboarding.forwardingCheck.dialing'), next: null, ok: false, tone: 'neutral' }
    case 'works':
      // Nothing was dialled (development carrier): never "verified", never the green of a real result.
      if (check.simulated)
        return {
          title: t('onboarding.forwardingCheck.simulated', { calls, assistant }),
          next: null,
          ok: false,
          tone: 'neutral',
        }
      return {
        title: check.ringSeconds
          ? t('onboarding.forwardingCheck.verifiedAfter', { calls, assistant, seconds: check.ringSeconds })
          : t('onboarding.forwardingCheck.verified', { calls, assistant }),
        next: null,
        ok: true,
        tone: 'success',
      }
    case 'rang_through':
      return {
        title: t('onboarding.forwardingCheck.rangThrough'),
        next: forwardsAll
          ? t('onboarding.forwardingCheck.rangThroughNextAll')
          : t('onboarding.forwardingCheck.rangThroughTry', { assistant }),
        ok: false,
        tone: 'warning',
        fixes: forwardsAll ? undefined : ['forward_all', 'new'],
      }
    case 'answered':
      return {
        title: t('onboarding.forwardingCheck.answered'),
        next: t('onboarding.forwardingCheck.answeredNext'),
        ok: false,
        tone: 'warning',
      }
    case 'busy':
      return {
        title: t('onboarding.forwardingCheck.busy'),
        next: t('onboarding.forwardingCheck.busyNext'),
        ok: false,
        tone: 'warning',
      }
    case 'forwards_elsewhere':
      return {
        title: t('onboarding.forwardingCheck.forwardsElsewhere'),
        next: check.detail
          ? t('onboarding.forwardingCheck.forwardsElsewhereNextDetail', { detail: check.detail })
          : t('onboarding.forwardingCheck.forwardsElsewhereNext'),
        ok: false,
        tone: 'warning',
      }
    case 'no_assistant':
      return {
        title: t('onboarding.forwardingCheck.noAssistant', { assistant }),
        next: t('onboarding.forwardingCheck.noAssistantNext', { brand: brandName() }),
        ok: false,
        tone: 'warning',
      }
    case 'unreachable':
      return {
        title: t('onboarding.forwardingCheck.unreachable'),
        next: t('onboarding.forwardingCheck.unreachableNext'),
        ok: false,
        tone: 'warning',
      }
    default:
      return {
        title: t('onboarding.forwardingCheck.notChecked'),
        next: check.detail
          ? t('onboarding.forwardingCheck.notCheckedNextDetail', { detail: check.detail, assistant })
          : t('onboarding.forwardingCheck.notCheckedNext', { assistant }),
        ok: false,
        tone: 'neutral',
      }
  }
}

/** What the owner sees instead of "Check forwarding" when this server cannot run a check. */
export const noCheckText = (assistant: string) => i18n().t('onboarding.forwardingCheck.noCheck', { assistant })

/** The quiet grey word next to a carrier lookup or a check result made up by the development carrier. */
export const simulatedMark = () => i18n().t('onboarding.forwardingCheck.simulatedMark')

/** The same after a simulated check that "worked": nothing was dialled. */
export const simulatedNothingDialed = () => i18n().t('onboarding.forwardingCheck.simulatedNothingDialed')

const lineTypeText: Record<LineLookupData['lineType'], MessageKey | null> = {
  mobile: msg('onboarding.forwardingCheck.lineType.mobile'),
  landline: msg('onboarding.forwardingCheck.lineType.landline'),
  voip: msg('onboarding.forwardingCheck.lineType.voip'),
  toll_free: msg('onboarding.forwardingCheck.lineType.tollFree'),
  unknown: null,
}

/**
 * A carrier's name as the lookup gives it, readable: "QWEST CORPORATION" → "Qwest Corporation", "T-MOBILE USA, INC."
 * → "T-Mobile USA, INC.". Only a name all in capitals is changed, and only its words of four letters or more: short
 * ones are mostly initials (LLC, USA), and a word with a sign ("AT&T") keeps its own.
 */
export function carrierWords(raw: string): string {
  const name = raw.trim()
  if (name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name
  return name
    .split(/([\s-]+)/)
    .map(word =>
      word.replace(
        /^([A-Z])([A-Z]{3,})([.,]*)$/,
        (_, first: string, rest: string, end: string) => first + rest.toLowerCase() + end,
      ),
    )
    .join('')
}

/**
 * "Verizon · mobile", or null when the lookup found nothing worth showing. A carrier with a forwarding guide is named
 * as the guide names it (the lookup's "QWEST CORPORATION" is "CenturyLink (Lumen)", the guide that shows); another
 * one by its looked-up name (carrierWords).
 */
export function lineText(found: LineLookupData): string | null {
  const type = lineTypeText[found.lineType]
  const guide = forwardingGuideById(found.carrierId)
  const carrier = guide && !isFallbackGuide(guide) ? guide.name : found.carrier && carrierWords(found.carrier)
  const parts = [carrier, type && i18n().t(type)].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** Who picked the guide remembered for a number: the owner in the picker, or a carrier lookup. */
export type GuidePickedBy = 'owner' | 'lookup'

/**
 * The guide picked by hand, from what this browser remembers for a number: the guide id and who picked it. A pick
 * saved without a source was made in the picker. null when nothing is remembered or a lookup picked it.
 */
export function ownerPick(saved: string | null, by: string | null): string | null {
  return saved && by !== 'lookup' ? saved : null
}

/**
 * What a carrier lookup does with the guide: preselect its carrier while the owner has not picked one by hand, or
 * suggest it when it differs from the owner's pick. Nothing when the lookup found no guide or agrees with the pick.
 */
export function lookupGuide(
  found: string | null,
  pickedByOwner: string | null,
): { preselect: string } | { suggest: string } | null {
  if (!found || found === pickedByOwner) return null
  return pickedByOwner ? { suggest: found } : { preselect: found }
}

/**
 * A number the business phone forwards to, whose forwarding nobody has seen work yet: no real check verified it
 * (`verified_at`, set with the forwarding_verified milestone; a simulated check never sets it). A call to the number
 * proves nothing: nothing in it tells a forwarded call from one dialled straight to the Linedesk number. The same rule
 * as the go-live checklist's forwarding row (apps/api/src/go-live-checklist.ts, forwardingVerifiedFor); until then
 * Settings › Phone numbers doesn't say "Answering" for it.
 */
export function forwardingUnverified(number: Pick<PhoneNumber, 'mode' | 'verified_at'>): boolean {
  if (number.mode !== 'forward_conditional' && number.mode !== 'forward_all') return false
  return !number.verified_at
}
