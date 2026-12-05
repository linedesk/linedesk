// Settings › Phone numbers and the Settings overview, built around how calls reach the assistant (LIN-852, mockups C and
// B): one plain sentence per number and mode ("Calls you miss on +1 503 555 0100 go to Maya."), the number customers
// dial, whether its forwarding was seen to work, and the overview's state per assistant. Pure, so it is tested alone.
import type { ForwardingCheckView } from '@linedesk/actions'
import type { PhoneNumber } from '@linedesk/db/types'
import { brandName } from '../brand.ts'
import { i18n } from '../i18n/index.tsx'
import { goLiveDate } from '../inbox/goLive.ts'
import { formatNumber } from '../onboarding/flow.ts'

type NumberRow = Pick<PhoneNumber, 'e164' | 'mode' | 'carrier_account' | 'forwarded_from'>

/** How calls reach the assistant on a number: the number's mode, or the business's own phone system. */
export type NumberWay = PhoneNumber['mode'] | 'sip'

export const numberWay = (number: Pick<PhoneNumber, 'mode' | 'carrier_account'>): NumberWay =>
  number.carrier_account === 'sip' ? 'sip' : number.mode

/** The business phone forwards to this number (calls it misses, or every call). */
export const forwards = (number: Pick<PhoneNumber, 'mode' | 'carrier_account'>): boolean => {
  const way = numberWay(number)
  return way === 'forward_conditional' || way === 'forward_all'
}

/** How a sentence writes a number: the workspace's way (usePhoneFormat); with the country code when left out. */
type Format = (e164: string) => string

/**
 * A number card's title and the grey line under it: who answers what, then how. The business number is only the one
 * a forwarding check saw (`forwarded_from`), never the phone from onboarding's first step (often a main or cell number
 * that does not forward); until then "your number", and Test forwarding asks for it.
 */
export function numberSentence(
  number: NumberRow,
  assistant: string,
  format: Format = formatNumber,
): { title: string; how: string } {
  const { t } = i18n()
  const own = format(number.e164)
  const business = number.forwarded_from ? format(number.forwarded_from) : null
  switch (numberWay(number)) {
    case 'forward_conditional':
      return {
        title: business
          ? t('settings.phone.card.title.forwardConditional', { business, assistant })
          : t('settings.phone.card.title.forwardConditionalUnknown', { assistant }),
        how: t('settings.phone.card.how.forwardConditional', { number: own, assistant }),
      }
    case 'forward_all':
      return {
        title: business
          ? t('settings.phone.card.title.forwardAll', { business, assistant })
          : t('settings.phone.card.title.forwardAllUnknown', { assistant }),
        how: t('settings.phone.card.how.forwardAll', { number: own, assistant }),
      }
    case 'new':
      return {
        title: t('settings.phone.card.title.dial', { number: own, assistant }),
        how: t('settings.phone.card.how.new'),
      }
    case 'ported':
      return {
        title: t('settings.phone.card.title.dial', { number: own, assistant }),
        how: t('settings.phone.card.how.ported', { brand: brandName() }),
      }
    case 'sip':
      return {
        title: t('settings.phone.card.title.sip', { number: own, assistant }),
        how: t('settings.phone.card.how.sip'),
      }
  }
}

/** The "How calls come in" row's value: the way in a few words. */
export function wayValue(number: Pick<PhoneNumber, 'mode' | 'carrier_account'>): string {
  const { t } = i18n()
  const words: Record<NumberWay, () => string> = {
    forward_conditional: () => t('settings.phone.card.way.forwardConditional'),
    forward_all: () => t('settings.phone.card.way.forwardAll'),
    new: () => t('settings.phone.card.way.new'),
    ported: () => t('settings.phone.card.way.ported', { brand: brandName() }),
    sip: () => t('settings.phone.card.way.sip'),
  }
  return words[numberWay(number)]()
}

/** The Settings overview's line under an assistant: the number customers dial, and how. */
export function dialLine(number: NumberRow, format: Format = formatNumber): string {
  const { t } = i18n()
  const business = number.forwarded_from ? format(number.forwarded_from) : null
  switch (numberWay(number)) {
    case 'forward_conditional':
      return business
        ? t('settings.home.assistant.dial.forwardConditional', { number: business })
        : t('settings.home.assistant.dial.forwardConditionalUnknown')
    case 'forward_all':
      return business
        ? t('settings.home.assistant.dial.forwardAll', { number: business })
        : t('settings.home.assistant.dial.forwardAllUnknown')
    default:
      return t('settings.home.assistant.dial.direct', { number: format(number.e164) })
  }
}

/**
 * Whether a number's forwarding was seen to work. `none`: the number doesn't forward. `testing`: a check is calling the
 * business number now. `works`: a real check verified it, at `at`. `failed`: the last check, newer than the proof,
 * didn't reach the assistant. `unchecked`: nothing proved it yet. A simulated check never proves it, and neither does
 * a call to the number: nothing in a call tells a forwarded one from one dialled straight to the Linedesk number
 * (forwarding-check.ts, forwardingUnverified).
 */
export type ForwardingState =
  | { kind: 'none' }
  | { kind: 'testing' }
  | { kind: 'works'; at: string }
  | { kind: 'failed'; check: ForwardingCheckView }
  | { kind: 'unchecked' }

export function forwardingState(
  number: Pick<PhoneNumber, 'mode' | 'carrier_account' | 'verified_at'>,
  check: ForwardingCheckView | null,
): ForwardingState {
  if (!forwards(number)) return { kind: 'none' }
  if (check?.status === 'dialing') return { kind: 'testing' }
  const checked =
    check?.status === 'works' && !check.simulated ? (check.finishedAt ?? check.startedAt) : number.verified_at
  const failed = check && check.status !== 'works' && !(checked && checked > check.startedAt)
  if (failed) return { kind: 'failed', check }
  return checked ? { kind: 'works', at: checked } : { kind: 'unchecked' }
}

/** "Works · checked Nov 24". */
export function worksText(state: Extract<ForwardingState, { kind: 'works' }>): string {
  return i18n().t('settings.phone.card.forwarding.checked', { date: goLiveDate(new Date(state.at)) })
}

/**
 * The Settings overview's state for one assistant: no number yet; "Forwarding not checked" (with the number it is
 * about) while one of its forwarding numbers has no proof that forwarding works; else whether calls are answered.
 */
export type AssistantCallState =
  | { kind: 'noNumber' }
  | { kind: 'unchecked'; numberId: string }
  | { kind: 'answering' }
  | { kind: 'cannotAnswer'; failing: boolean }
  | { kind: 'unknown' }

export function assistantCallState(
  numbers: readonly Pick<PhoneNumber, 'id' | 'mode' | 'carrier_account' | 'verified_at'>[],
  answering: 'answering' | 'notAnswering' | 'failing' | 'unknown',
): AssistantCallState {
  if (!numbers.length) return { kind: 'noNumber' }
  const unchecked = numbers.find(n => forwardingState(n, null).kind === 'unchecked')
  if (unchecked) return { kind: 'unchecked', numberId: unchecked.id }
  if (answering === 'answering') return { kind: 'answering' }
  if (answering === 'unknown') return { kind: 'unknown' }
  return { kind: 'cannotAnswer', failing: answering === 'failing' }
}
