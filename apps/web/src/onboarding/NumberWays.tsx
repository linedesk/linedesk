// The phone step's first question (LIN-958, Janik 2026-12-04): which number the business's customers call. Keep the
// number they know (most businesses; the next question is how the calls reach the assistant: forwarded to a number of
// its own, or over SIP), or give them a new number. Two cards with a picture each, so the difference shows at a glance.

import { countryOfNumber, formatPhoneIn } from '@linedesk/actions'
import { useT } from '@linedesk/i18n/react'
import { useId } from 'react'
import type { IconName } from '../ui/icons.ts'
import { cx, Icon as UiIcon } from '../ui/kit.tsx'

/** Which number the customers call: the business's own (`keep`), or a new one (`new`). */
export type NumberWay = 'keep' | 'new'

/** The business phone as E.164 (spaces and dashes as typed dropped), or null when it is none. */
export const e164Of = (phone: string | null | undefined): string | null => {
  const plain = phone?.replace(/[\s().-]/g, '') ?? ''
  return /^\+[1-9]\d{6,14}$/.test(plain) ? plain : null
}

/** The business phone as people write it at home ("020 7946 0142"), or null when it is no full number. */
export function localPhone(phone: string | null | undefined): string | null {
  const e164 = e164Of(phone)
  return e164 ? formatPhoneIn(e164, countryOfNumber(e164)) : null
}

const HANDSET =
  'M6.5 3.5h3l1.5 4.5-2.2 1.4a11 11 0 0 0 5.8 5.8l1.4-2.2 4.5 1.5v3a2 2 0 0 1-2 2C10.6 19.5 4.5 13.4 4.5 5.5a2 2 0 0 1 2-2z'
const WAVE = 'M6 10v4M9 7v10M12 9v6M15 6v12M18 10v4'
const PERSON = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0'

/** An icon of 24×24 units at (x, y), `size` wide. */
const Icon = ({ d, x, y, size, className }: { d: string; x: number; y: number; size: number; className?: string }) => (
  <g transform={`translate(${x},${y}) scale(${size / 24})`} className={cx('obw-icon', className)}>
    <path d={d} />
  </g>
)

/** The assistant: a dark circle with a sound wave. */
const Assistant = ({ cx: x, cy: y, r }: { cx: number; cy: number; r: number }) => (
  <>
    <circle cx={x} cy={y} r={r} className="obw-assistant" />
    <Icon d={WAVE} x={x - r * 0.6} y={y - r * 0.6} size={r * 1.2} className="obw-wave" />
  </>
)

/** A phone number as a pill: the number and a small line under it. `kind`: the business's own (dashed when it stays where it is), or the new one. */
function Pill({
  x,
  w,
  number,
  sub,
  kind,
}: {
  x: number
  w: number
  number: string
  sub: string
  kind: 'own' | 'old' | 'new'
}) {
  return (
    <g className={cx('obw-pill', `obw-pill-${kind}`)}>
      <rect x={x} y={22} width={w} height={40} rx={20} />
      <Icon d={HANDSET} x={x + 12} y={33} size={18} />
      <text x={x + 36} y={40} className="obw-pill-number">
        {number}
      </text>
      <text x={x + 36} y={53} className="obw-pill-sub">
        {sub}
      </text>
    </g>
  )
}

/** A caller: a person, then an arrow to what they dial. */
const Caller = ({ x2 }: { x2: number }) => (
  <>
    <Icon d={PERSON} x={2} y={28} size={28} className="obw-person" />
    <line x1={34} y1={42} x2={x2 - 6} y2={42} className="obw-forward" />
    <path d={`M${x2 - 10},38 L${x2 - 4},42 L${x2 - 10},46`} className="obw-head" />
  </>
)

function KeepPicture({ number, name }: { number: string; name: string }) {
  const t = useT()
  return (
    <svg viewBox="0 0 340 100" className="obw-picture" aria-hidden="true">
      <Caller x2={64} />
      <Pill x={64} w={150} number={number} sub={t('onboarding.phone.way.picture.yours')} kind="own" />
      <line x1={214} y1={42} x2={268} y2={42} className="obw-line" />
      <Assistant cx={298} cy={42} r={28} />
      <text x={170} y={92} textAnchor="middle" className="obw-caption">
        {t('onboarding.phone.way.picture.keep', { name })}
      </text>
    </svg>
  )
}

function NewPicture({ number, name }: { number: string; name: string }) {
  const t = useT()
  return (
    <svg viewBox="0 0 340 100" className="obw-picture" aria-hidden="true">
      <Caller x2={64} />
      <Pill
        x={64}
        w={150}
        number={t('onboarding.phone.way.picture.newNumber')}
        sub={t('onboarding.phone.way.picture.own', { name })}
        kind="new"
      />
      <line x1={214} y1={42} x2={268} y2={42} className="obw-line" />
      <Assistant cx={298} cy={42} r={28} />
      <text x={170} y={92} textAnchor="middle" className="obw-caption">
        {t('onboarding.phone.way.picture.new', { number })}
      </text>
    </svg>
  )
}

function WayCard({
  name,
  checked,
  onPick,
  title,
  icon,
  picture,
  description,
  foot,
}: {
  name: string
  checked: boolean
  onPick: () => void
  title: string
  icon: IconName
  picture: React.ReactNode
  description: string
  foot: string | null
}) {
  const id = useId()
  return (
    <label className={cx('obw-card', checked && 'on')} htmlFor={id}>
      <span className="obw-head-row">
        <input id={id} type="radio" className="k-radio-input" name={name} checked={checked} onChange={onPick} />
        <span className="k-radio-dot" aria-hidden="true" />
        <UiIcon name={icon} size={20} className="obw-title-icon" />
        <b>{title}</b>
      </span>
      <span className="obw-panel">{picture}</span>
      <span className="obw-desc">{description}</span>
      {foot && <span className="obw-foot">{foot}</span>}
    </label>
  )
}

/**
 * The two cards. Never the business phone from the first step: the number Google lists (or the one typed there) is
 * often a main or cell number, not the line that forwards (staging run 2026-12-05: a stranger's number). The pictures
 * show `example` (exampleNumberNear: one in the business's area code, never its own number), or "your number" without
 * one; the texts say "your number". `newFoot`: what a new number costs (the cheapest
 * row of the number choice), or null. `newOffered`: false where no number of the business's own country can be given
 * out (only a number abroad to forward to).
 */
export function NumberWays({
  way,
  onWay,
  assistantName,
  example,
  newFoot,
  newOffered = true,
}: {
  way: NumberWay
  onWay: (way: NumberWay) => void
  assistantName: string
  example: string
  newFoot: string | null
  newOffered?: boolean
}) {
  const t = useT()
  const yours = t('onboarding.phone.way.picture.yourNumber')
  return (
    <div className="obw-cards" role="radiogroup" aria-label={t('onboarding.phone.way.label')}>
      <WayCard
        name="ob-way"
        checked={way === 'keep'}
        onPick={() => onWay('keep')}
        title={t('onboarding.phone.way.keep.title')}
        icon="phone"
        picture={<KeepPicture number={example || yours} name={assistantName} />}
        description={t('onboarding.phone.way.keep.description', { name: assistantName })}
        foot={t('onboarding.phone.way.keep.foot')}
      />
      {newOffered && (
        <WayCard
          name="ob-way"
          checked={way === 'new'}
          onPick={() => onWay('new')}
          title={t('onboarding.phone.way.new.title')}
          icon="plus"
          picture={<NewPicture number={yours} name={assistantName} />}
          description={t('onboarding.phone.way.new.description', { name: assistantName })}
          foot={newFoot}
        />
      )}
    </div>
  )
}
