// The phone step: connect a number the assistant answers, then (for a number the business keeps) the forwarding code.
// It leads with keeping the business's number: a new number to give out reaches the assistant only when dialled.

import {
  buyableAreaCode,
  buyOfferIn,
  FOREIGN_NUMBER_DEFAULT_COUNTRY,
  offerAreaCodes,
  offerHasAreaCode,
} from '@linedesk/actions'
import type { PhoneNumber } from '@linedesk/db/types'
import { T, useT } from '@linedesk/i18n/react'
import { useEffect, useState } from 'react'
import type { PhoneSetupStatus } from '../auth.ts'
import { isNativeApp } from '../native/mobile/platform.ts'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { AreaCodeInput } from '../settings/AreaCodeInput.tsx'
import { CarrierNumberInput } from '../settings/CarrierNumberInput.tsx'
import { ConnectOwnCarrier } from '../settings/Carrier.tsx'
import { NearbyAreaCodes } from '../settings/NearbyAreaCodes.tsx'
import { useWorkspaceSettings, useWriteAction } from '../settings/settings-api.ts'
import { useAssistant, useAssistantName, useRows, useRun } from '../store.tsx'
import { appLink, LinkButton } from '../ui/AppLink.tsx'
import { RadioCard } from '../ui/controls.tsx'
import { FormField } from '../ui/form.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { useWorkspaceCountry } from '../workspaceLocale.ts'
import { useClientWord } from './clientWords.tsx'
import { ForwardingCheck } from './ForwardingCheck.tsx'
import { AbroadWarning, ForwardingSteps, GuidePickers, useForwardingPick } from './ForwardingGuide.tsx'
import { Foot, StepHead } from './Frame.tsx'
import {
  areaCodeIn,
  areaCodeOf,
  beingSetUpText,
  billedNumberNote,
  freeNumberNote,
  numbersFreeHere,
  billedNumberPrice,
  buyingCountry,
  foreignNumberChoice,
  foreignNumberLinkText,
  foreignNumberText,
  ownCarrierLinkText,
  ownCarrierText,
  billedSurchargeText,
  withSpace,
  buyOffersOf,
  buyUnavailableText,
  carrierName,
  existingLinkText,
  firstPickup,
  formatNumber,
  forwardingOffer,
  isNoneFreeText,
  numbersBeingSetUp,
  offersBuying,
  type PhoneOption,
  phoneOptionSetup,
  phoneOptions,
  phoneOptionText,
  pickupNumberMode,
  priceCountry,
  priceNote,
  turnOffFirst,
  URGENT_CONTACT_ID,
} from './flow.ts'
import { useSetupKeys } from './setup-keys.ts'

type Props = {
  status: PhoneSetupStatus
  /** How the number forwarded before the pick-up step changed it this session: its off code is shown first. */
  oldForwarding: 'forward_conditional' | 'forward_all' | null
  /** The business phone given in the first step: prefills the business number of the forwarding check. */
  businessNumber?: string
  setupError: string | null
  clearError: () => void
  /** An instance admin: hints about the server link to Server admin › Providers; everyone else is told whom to ask. */
  admin: boolean
  /** On a bill: what each number beyond the included one costs a month (`me.workspace.includedNumberMaxCents`); null off
   * billing and on a comped bill. A white-label client passes `partnerManaged`: its people see no prices. */
  includedNumberMaxCents?: number | null
  partnerManaged?: boolean
  onBack: () => void
  onNext: () => void
}

/** A number is never skipped, only connected later: it stays in the go-live checklist. */
function useLater() {
  const t = useT()
  return {
    laterLabel: t('onboarding.phone.later'),
    laterTitle: t('onboarding.phone.laterTitle'),
  }
}

export function PhoneStep(p: Props) {
  const number = useRows('phone_numbers')[0]
  const assistant = useAssistant()
  // The business phone from step 1 (#491 saves it in the profile) and the owner's mobile from step 4.
  const businessPhone = (assistant?.business_profile as { phone?: string } | undefined)?.phone ?? null
  const mobile = assistant?.transfers.find(c => c.id === URGENT_CONTACT_ID)?.number ?? null
  if (number)
    return (
      <Connected
        number={number}
        oldForwarding={p.oldForwarding}
        // The business phone from step 1 prefills the forwarding check's business-number field.
        businessNumber={p.businessNumber ?? businessPhone ?? undefined}
        onBack={p.onBack}
        onNext={p.onNext}
      />
    )
  if (!p.status.available)
    return <Unavailable detail={p.status.detail} admin={p.admin} onBack={p.onBack} onNext={p.onNext} />
  return <Choose {...p} firstAreaCode={areaCodeOf(null, businessPhone, mobile)} />
}

function Unavailable({
  detail,
  admin,
  onBack,
  onNext,
}: {
  detail: string | null
  admin: boolean
  onBack: () => void
  onNext: () => void
}) {
  const t = useT()
  const later = useLater()
  // Nothing to connect: Enter does nothing (no primary), Esc goes back.
  useSetupKeys({ onEscape: onBack })
  return (
    <>
      <div className="ob-body">
        {/* The same as Settings › Phone numbers: admins get the place to fix it, everyone else whom to ask. */}
        <StepHead
          title={t('onboarding.phone.unavailable.title')}
          lede={
            admin ? (
              <T
                k="onboarding.phone.unavailable.ledeAdmin"
                values={{
                  link: appLink('#admin/providers/telephony', {
                    title: detail ?? undefined,
                  }),
                }}
              />
            ) : (
              t('onboarding.phone.unavailable.lede')
            )
          }
        />
      </div>
      <Foot onBack={onBack} onContinue={onNext} canContinue={false} onSkipStep={onNext} {...later} />
    </>
  )
}

function Choose({
  status,
  setupError,
  clearError,
  onBack,
  onNext,
  firstAreaCode,
  includedNumberMaxCents = null,
  partnerManaged = false,
}: Props & { firstAreaCode: string }) {
  const t = useT()
  const word = useClientWord()
  const later = useLater()
  const run = useRun()
  const name = useAssistantName()
  // Numbers already in the install's carrier account (any carrier) are for instance admins only: only they see the link.
  const canAttach = status?.canAttach === true
  // Outside the countries numbers can be bought in (the install's buy offers), only a number the business already has
  // (offersBuying). Unknown yet: every buyable area code, and the one picked names the country (buyingCountry).
  const offers = buyOffersOf(status)
  const place = useWorkspaceCountry()
  // No local numbers for the business's country (or a dearer one): a number of another country (the US) to forward
  // its line to (global rollout). Required where nothing local can be bought; else the owner may switch to it.
  const foreign = foreignNumberChoice(place, offers, includedNumberMaxCents)
  const [pickedAbroad, setPickedAbroad] = useState(false)
  const abroad = !!foreign && (foreign.required || pickedAbroad)
  // The country the owner was shown (picked, the listing's, the workspace's, else its hint) when it has a buy offer;
  // the other country's when the number is bought there.
  const country = abroad ? FOREIGN_NUMBER_DEFAULT_COUNTRY : buyingCountry(place, offers)
  const offer = buyOfferIn(offers, country)
  const boughtNumbers = useRows('phone_numbers').filter(n => n.purchased && n.carrier_account === 'install').length
  // The iOS and Android app buys nothing (LIN-874): a number the plan does not include (paid from the balance) is not
  // offered there; the plan's own first number still is.
  const paidInApp =
    isNativeApp() &&
    !partnerManaged &&
    billedNumberPrice(includedNumberMaxCents, status.provider, boughtNumbers, country) !== null
  const buyable = offersBuying(country, offers) && !paidInApp
  const settingUp = numbersBeingSetUp(country, offers)
  const noAreaCode = !offerHasAreaCode(offer)
  const [chosen, setOption] = useState<PhoneOption>(phoneOptions[0]!)
  // A number abroad is only one the business forwards its own line to (no number to give out abroad).
  const options = abroad ? phoneOptions.filter(o => o === 'forward') : phoneOptions
  const option: PhoneOption = buyable ? (options.includes(chosen) ? chosen : options[0]!) : 'existing'
  // Nothing to connect here: no buying, and the install's carrier account is for instance admins only.
  const nothingToConnect = !buyable && !canAttach
  // E.164 as far as typed (PhoneInput). No number is connected yet, so no forwarding guide has picked a country.
  const [typed, setTyped] = useState('')
  const phoneCountry = useDefaultPhoneCountry()
  // Prefilled from a number the owner already gave, else the country's first offered code (Germany: one by default);
  // empty otherwise (no example that looks filled in).
  const [picked, setAreaCode] = useState(firstAreaCode)
  // Only a code of the workspace's country (its list): a prefilled one of another country is dropped.
  const areaCode = areaCodeIn(picked, country, offers) ? picked : (offer?.areaCodes?.[0] ?? '')
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const carrier = carrierName(status.provider)
  // The business's number forwards as chosen on the pick-up step; until the settings are loaded, the calls it misses
  // (the default choice).
  const workspaceSettings = useWorkspaceSettings().data ?? null
  const pickup = firstPickup(workspaceSettings)
  // Linedesk Cloud with no bill (or a comped one): the number costs the workspace nothing, so no carrier price shows.
  const free = numbersFreeHere(workspaceSettings?.numbersFree, status)
  const forwarding = pickupNumberMode(pickup)
  const buying = option !== 'existing'
  const dev = status.provider === 'dev'

  // A rejection ends the wait; success shows up as the new phone_numbers row (this screen then unmounts).
  useEffect(() => {
    if (setupError) {
      setSending(false)
    }
  }, [setupError])

  function send(confirmed: boolean) {
    const result = phoneOptionSetup(
      option,
      {
        number: typed,
        areaCode,
        confirmed,
        noAreaCode,
        offered: offer?.areaCodes,
        foreignNumber: abroad,
      },
      forwarding,
    )
    if ('problem' in result) return setProblem(result.problem)
    setProblem(null)
    clearError()
    setSending(true)
    void run('phoneNumber.setup', result.input)
  }
  function primary() {
    if (sending || nothingToConnect) return
    // Buying needs no second question here: the note under the choice already says what the number costs.
    // Settings › Phone numbers keeps its own question.
    send(buying)
  }
  function pick(next: PhoneOption) {
    setOption(next)
    setProblem(null)
  }
  const toChoices = () => pick(phoneOptions[0]!)
  useSetupKeys({
    onEnter: () => (nothingToConnect ? onNext() : primary()),
    onEscape: () => (option === 'existing' && buyable ? toChoices() : onBack()),
  })

  const error = problem ?? setupError
  const existing = phoneOptionText('existing', name, carrier, word)
  return (
    <>
      <div className="ob-body">
        <StepHead title={t('onboarding.phone.choose.title', { name })} lede={t('onboarding.phone.choose.lede')} />
        {nothingToConnect ? (
          // Nothing this member can connect here: only why (numbers are being set up, or where they can be bought)
          // and "Connect later"; no carrier name, no button that cannot do anything.
          <p className="help" role="status">
            {paidInApp
              ? t('common.plan.managedOnWeb')
              : settingUp
                ? beingSetUpText()
                : buyUnavailableText(carrier, canAttach, offers)}
          </p>
        ) : option === 'existing' ? (
          <div className="ob-existing">
            <b>{existing.title}</b>
            <span className="help">
              {buyable
                ? existing.description
                : paidInApp
                  ? t('common.plan.managedOnWeb')
                  : settingUp
                    ? beingSetUpText()
                    : buyUnavailableText(carrier, canAttach, offers)}
            </span>
          </div>
        ) : (
          <>
            {foreign && abroad && (
              <Note tone="info" role="status">
                {foreignNumberText(foreign.home, foreign.why)}
              </Note>
            )}
            {/* The second way where nothing local can be bought: the business's own carrier account. */}
            {foreign?.required && !partnerManaged && canAttach && (
              <p className="help">
                {ownCarrierText(foreign.home, 'suggest')} <ConnectOwnCarrier label={ownCarrierLinkText()} />
              </p>
            )}
            <div className="k-radios ob-choices" role="radiogroup" aria-label={t('onboarding.phone.choose.label')}>
              {options.map(o => (
                <RadioCard
                  key={o}
                  name="ob-mode"
                  checked={option === o}
                  onPick={() => pick(o)}
                  {...phoneOptionText(o, name, carrier, word, forwarding)}
                />
              ))}
            </div>
            {foreign && !foreign.required && (
              <p className="help">
                <LinkButton onClick={() => setPickedAbroad(!pickedAbroad)}>
                  {pickedAbroad ? t('onboarding.flow.foreignNumber.local') : foreignNumberLinkText()}
                </LinkButton>
              </p>
            )}
            {canAttach && (
              <p className="help">
                <LinkButton onClick={() => pick('existing')}>{existingLinkText(carrier)}</LinkButton>
              </p>
            )}
          </>
        )}
        {dev && option === 'existing' && <p className="help">{t('onboarding.phone.choose.dev')}</p>}
        {nothingToConnect ? null : option === 'existing' ? (
          <>
            <FormField
              id="ob-number"
              label={carrier ? t('onboarding.phone.choose.numberIn', { carrier }) : t('onboarding.phone.choose.number')}
            >
              <CarrierNumberInput
                id="ob-number"
                value={typed}
                onChange={v => {
                  setTyped(v)
                  setProblem(null)
                  clearError()
                }}
                defaultCountry={phoneCountry}
              />
            </FormField>
            {buyable && (
              <p className="help">
                <LinkButton
                  onClick={toChoices}
                  title={t('onboarding.phone.choose.backToChoicesTip', {
                    key: 'Esc',
                  })}
                >
                  {t('onboarding.phone.choose.backToChoices')}
                </LinkButton>
              </p>
            )}
          </>
        ) : (
          <>
            {!noAreaCode && (
              <FormField
                id="ob-area"
                label={
                  option === 'forward'
                    ? t('onboarding.phone.choose.areaCodeFor', { name })
                    : t('onboarding.phone.choose.areaCode')
                }
              >
                <AreaCodeInput
                  id="ob-area"
                  country={country}
                  codes={offer?.areaCodes ? offerAreaCodes(offer) : undefined}
                  value={areaCode}
                  onChange={v => {
                    setAreaCode(v)
                    setProblem(null)
                    clearError()
                  }}
                />
              </FormField>
            )}
            {!partnerManaged && (
              <p className="help">
                {/* The same note as Settings › Phone numbers: on a bill the first number is in the plan. */}
                {free ? (
                  freeNumberNote()
                ) : (
                  <>
                    {billedNumberNote(
                      includedNumberMaxCents,
                      status.provider,
                      boughtNumbers,
                      priceCountry(areaCode, country),
                    ) ?? priceNote(status.provider, priceCountry(areaCode, country))}
                    {withSpace(
                      billedSurchargeText(includedNumberMaxCents, status.provider, priceCountry(areaCode, country)),
                    )}
                  </>
                )}
              </p>
            )}
          </>
        )}
        {error && buying && buyableAreaCode(areaCode) && isNoneFreeText(error) ? (
          <NearbyAreaCodes
            areaCode={areaCode}
            message={error}
            onPick={code => {
              setAreaCode(code)
              setProblem(null)
              clearError()
            }}
          />
        ) : (
          error && <Note tone="danger">{error}</Note>
        )}
      </div>
      {nothingToConnect ? (
        // Nothing to connect here: "Connect later" is the step's only way on.
        <Foot onBack={onBack} onContinue={onNext} label={later.laterLabel} />
      ) : (
        <Foot
          onBack={onBack}
          onContinue={primary}
          onSkipStep={onNext}
          {...later}
          busy={sending}
          label={buying ? t('onboarding.action.continue') : t('onboarding.phone.choose.connectNumber')}
        />
      )}
    </>
  )
}

/** Whether this page load already told the server the forwarding code was shown. */
let forwardingShownSent = false

function Connected({
  number,
  oldForwarding,
  businessNumber,
  onBack,
  onNext,
}: {
  number: PhoneNumber
  oldForwarding: Props['oldForwarding']
  businessNumber?: string
  onBack: () => void
  onNext: () => void
}) {
  const t = useT()
  const word = useClientWord()
  // No carrier is assumed: until the owner picks one or the lookup finds it, the picker is empty and no codes show.
  const {
    country,
    setCountry,
    guide: carrier,
    guideId: carrierId,
    setGuide: setCarrierId,
    pickedByOwner,
  } = useForwardingPick(number)
  const all = number.mode === 'forward_all'
  const forwards = all || number.mode === 'forward_conditional'
  // The pick-up choice changed after the code was shown: an old forwarding that is still on must go first.
  const oldOff =
    carrier && oldForwarding && oldForwarding !== number.mode
      ? turnOffFirst(carrier, oldForwarding, number.e164, country)
      : null
  const name = useAssistantName()
  const run = useRun()
  const write = useWriteAction()
  // A new number given out: calls to the business's current number don't reach the assistant unless it forwards too.
  const offer = forwardingOffer(number.mode, firstPickup(useWorkspaceSettings().data ?? null))
  const [forwardProblem, setForwardProblem] = useState<string | null>(null)
  function forwardToo() {
    if (!offer) return
    setForwardProblem(null)
    // The mode change syncs back as the row's mode: this screen then shows the forwarding code.
    write('phoneNumber.update', {
      phoneNumberId: number.id,
      mode: offer,
    }).catch(() => setForwardProblem(t('onboarding.phone.connected.forwardFailed')))
  }
  // For the setup funnel: how many reach the forwarding code. The server keeps only the first time, so once per page load is enough.
  useEffect(() => {
    if (!forwards || forwardingShownSent) return
    forwardingShownSent = true
    void run('onboarding.recordEvent', {
      event: 'forwarding_instructions_shown',
    })
  }, [forwards, run])
  useSetupKeys({ onEnter: onNext, onEscape: onBack })
  return (
    <>
      <div className="ob-body">
        <StepHead
          title={
            all
              ? t(word('onboarding.phone.connected.titleAll'))
              : forwards
                ? t(word('onboarding.phone.connected.titleMissed'))
                : t(word('onboarding.phone.connected.titleReady'))
          }
        />
        {/* Forwarding shows the assistant's number as a row of the number card (ForwardingCheck); said once. */}
        {!forwards && (
          <Note tone="success">
            {t('onboarding.phone.connected.answers', {
              name,
              number: formatNumber(number.e164),
            })}
          </Note>
        )}
        {offer && (
          <>
            <p className="ob-lede">
              {t(word('onboarding.phone.connected.onlyNew'), {
                name,
                number: formatNumber(number.e164),
              })}
            </p>
            <div className="ob2-row">
              <Button size="lg" variant="secondary" onClick={forwardToo}>
                {offer === 'forward_all'
                  ? t(word('onboarding.phone.connected.forwardAllToo'))
                  : t(word('onboarding.phone.connected.forwardMissedToo'))}
              </Button>
            </div>
            {forwardProblem && <Note tone="danger">{forwardProblem}</Note>}
          </>
        )}
        {forwards && (
          <>
            <p className="ob-lede">
              {all
                ? t(word('onboarding.phone.connected.keepAll'), { name })
                : t(word('onboarding.phone.connected.keepMissed'), { name })}
            </p>
            <ForwardingCheck
              number={number}
              businessNumber={businessNumber}
              onCarrier={setCarrierId}
              pickedByOwner={pickedByOwner}
              lookupOnOpen
              rows
              carrierName={carrier?.name ?? null}
              pickers={
                <div className="field">
                  <label htmlFor="ob-carrier" className="ob-label">
                    {t(word('onboarding.phone.connected.carrier'))}
                  </label>
                  <GuidePickers
                    id="ob-carrier"
                    country={country}
                    onCountry={setCountry}
                    guideId={carrierId}
                    onGuide={setCarrierId}
                  />
                </div>
              }
            >
              {/* Outside the Change area: a carrier that can't forward abroad must be read by everyone. */}
              <AbroadWarning e164={number.e164} country={country} guide={carrier} />
              {oldOff && (
                <p className="help" role="status">
                  {oldOff}
                </p>
              )}
              {carrier ? (
                <ForwardingSteps
                  guide={carrier}
                  mode={all ? 'forward_all' : 'forward_conditional'}
                  e164={number.e164}
                  country={country}
                />
              ) : (
                <p className="help">{t(word('onboarding.phone.connected.pickCarrier'))}</p>
              )}
            </ForwardingCheck>
          </>
        )}
      </div>
      <Foot onBack={onBack} onContinue={onNext} canContinue />
    </>
  )
}
