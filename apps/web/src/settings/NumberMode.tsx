// How calls reach a connected number's assistant (Settings › Phone numbers: the number card's dialog, Manage, and the
// step after Add number), asked the way the phone step asks it (LIN-958): which number the customers call (keep your
// own, or give out this one); kept: how the calls get here (forwarding, or the number itself moved here); forwarded:
// which calls. The answers set the number's mode. The mode only labels the number and picks which forwarding steps
// show; it never reroutes calls, so the field says that once.
import type { PhoneNumber } from '@linedesk/db/types'
import { useT } from '@linedesk/i18n/react'
import { brandName } from '../brand.ts'
import { formatNumber } from '../onboarding/flow.ts'
import { RadioCard } from '../ui/controls.tsx'

type PhoneNumberMode = PhoneNumber['mode']
type Way = 'keep' | 'this'
type Route = 'forward' | 'ported'
type Calls = 'missed' | 'all'

const wayOf = (mode: PhoneNumberMode): Way => (mode === 'new' ? 'this' : 'keep')
const routeOf = (mode: PhoneNumberMode): Route => (mode === 'ported' ? 'ported' : 'forward')
const callsOf = (mode: PhoneNumberMode): Calls => (mode === 'forward_all' ? 'all' : 'missed')

/**
 * The mode for one changed answer, the others as they are; a forwarding mode not set yet takes `forwarding` (the
 * workspace's pick-up choice).
 */
export function modeFor(
  mode: PhoneNumberMode,
  change: { way?: Way; route?: Route; calls?: Calls },
  forwarding: 'forward_conditional' | 'forward_all' = 'forward_conditional',
): PhoneNumberMode {
  const way = change.way ?? wayOf(mode)
  if (way === 'this') return 'new'
  const route = change.route ?? (mode === 'new' ? 'forward' : routeOf(mode))
  if (route === 'ported') return 'ported'
  const forwarded = mode === 'forward_all' || mode === 'forward_conditional'
  const calls = change.calls ?? (forwarded ? callsOf(mode) : forwarding === 'forward_all' ? 'all' : 'missed')
  return calls === 'all' ? 'forward_all' : 'forward_conditional'
}

type Props = {
  mode: PhoneNumberMode
  /** The number itself, named in the answers. */
  e164: string
  /** The assistant that answers the number. */
  name: string
  disabled: boolean
  onChange: (mode: PhoneNumberMode) => void
  /** The workspace's pick-up choice: which calls forward when a forwarding is picked for the first time. */
  forwarding?: 'forward_conditional' | 'forward_all'
  /** Off for a number just bought: it cannot be the business's own number moved here, so "How" is not asked. */
  ported?: boolean
}

export function NumberModeField({ mode, e164, name, disabled, onChange, forwarding, ported = true }: Props) {
  const t = useT()
  const number = formatNumber(e164)
  const way = wayOf(mode)
  const pick = (change: Parameters<typeof modeFor>[1]) => {
    const next = modeFor(mode, change, forwarding)
    if (next !== mode) onChange(next)
  }
  const group = (label: string, children: React.ReactNode) => (
    <div className="pn-ways-group">
      <p className="pn-ways-label">{label}</p>
      <div className="k-radios" role="radiogroup" aria-label={label}>
        {children}
      </div>
    </div>
  )
  return (
    <div className="pn-ways">
      {group(
        t('onboarding.phone.way.label'),
        <>
          <RadioCard
            name="pn-way"
            checked={way === 'keep'}
            disabled={disabled}
            onPick={() => pick({ way: 'keep' })}
            title={t('onboarding.phone.way.keep.title')}
            description={t('settings.phone.manage.way.keep', { name })}
          />
          <RadioCard
            name="pn-way"
            checked={way === 'this'}
            disabled={disabled}
            onPick={() => pick({ way: 'this' })}
            title={t('settings.phone.manage.way.this.title')}
            description={t('settings.phone.manage.way.this.description', { number })}
          />
        </>,
      )}
      {way === 'keep' &&
        (ported || mode === 'ported') &&
        group(
          t('onboarding.phone.route.question', { name }),
          <>
            <RadioCard
              name="pn-route"
              checked={routeOf(mode) === 'forward'}
              disabled={disabled}
              onPick={() => pick({ route: 'forward' })}
              title={t('onboarding.phone.route.title', { route: 'forward' })}
              description={t('settings.phone.manage.route.forward', { number })}
            />
            <RadioCard
              name="pn-route"
              checked={routeOf(mode) === 'ported'}
              disabled={disabled}
              onPick={() => pick({ route: 'ported' })}
              title={t('settings.phone.manage.route.ported.title')}
              description={t('settings.phone.manage.route.ported.description', { name, brand: brandName() })}
            />
          </>,
        )}
      {way === 'keep' &&
        routeOf(mode) === 'forward' &&
        group(
          t('onboarding.phone.calls.question', { name }),
          (['missed', 'all'] as const).map(c => (
            <RadioCard
              key={c}
              name="pn-calls"
              checked={callsOf(mode) === c}
              disabled={disabled}
              onPick={() => pick({ calls: c })}
              title={t('onboarding.phone.calls.title', { calls: c })}
              description={t('onboarding.phone.calls.description', { calls: c, name, phone: 'none' })}
            />
          )),
        )}
      {/* Not right after Add number: the forwarding steps follow there at once. */}
      {ported && <p className="help">{t('settings.phone.manage.modeHelp.change')}</p>}
    </div>
  )
}
