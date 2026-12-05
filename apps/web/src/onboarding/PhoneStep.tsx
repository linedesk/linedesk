// The phone step: connect a number the assistant answers, then (for a number the business keeps) the forwarding code.
// It leads with keeping the business's number: a new number to give out reaches the assistant only when dialled.

import {
  areaCodeNear,
  buyableAreaCode,
  exampleNumberNear,
  buyOfferIn,
  type CoverageNumberType,
  FOREIGN_NUMBER_DEFAULT_COUNTRY,
  type NumberChoice,
  localNumberHow,
  numberChoices,
  offerAreaCodes,
  offerHasAreaCode,
  preselectedChoice,
  surchargeShownCents,
} from '@linedesk/actions'
import type { PhoneNumber } from '@linedesk/db/types'
import { T, useT } from '@linedesk/i18n/react'
import { useEffect, useMemo, useState } from 'react'
import type { PhoneSetupStatus } from '../auth.ts'
import { i18n } from '../i18n/index.tsx'
import { isNativeApp } from '../native/mobile/platform.ts'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { AreaCodeInput, areaCodeText } from '../settings/AreaCodeInput.tsx'
import { CarrierNumberInput } from '../settings/CarrierNumberInput.tsx'
import { ConnectOwnCarrier } from '../settings/Carrier.tsx'
import { NearbyAreaCodes, useAreaCodeStock } from '../settings/NearbyAreaCodes.tsx'
import { NumberChoiceTable } from '../settings/NumberChoiceTable.tsx'
import { NumberRequestForm } from '../settings/NumberRequest.tsx'
import { useSipTrunkAvailable } from '../settings/OwnPhoneSystem.tsx'
import { useWorkspaceSettings, useWriteAction } from '../settings/settings-api.ts'
import { useAssistant, useAssistantName, useRows, useRun } from '../store.tsx'
import { appLink, LinkButton } from '../ui/AppLink.tsx'
import { RadioCard } from '../ui/controls.tsx'
import { FormField } from '../ui/form.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { usePhoneFormat, useWorkspaceCountry } from '../workspaceLocale.ts'
import { useClientWord } from './clientWords.tsx'
import { ForwardingCheck } from './ForwardingCheck.tsx'
import { AbroadWarning, ForwardingSteps, GuidePickers, useForwardingPick } from './ForwardingGuide.tsx'
import { Foot, StepHead } from './Frame.tsx'
import { useImportNumber } from './ImportNumber.tsx'
import { choiceNote, dollars } from './numberChoiceText.ts'
import { type NumberWay, NumberWays } from './NumberWays.tsx'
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
  forwardingOffer,
  isNoneFreeText,
  numbersBeingSetUp,
  offersBuying,
  type PhoneOption,
  otherTypeOfRow,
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
  // A number connected from the business's phone system stays on this screen: the import panel shows its address,
  // user name and the password (once), and whether calls arrive.
  const sipNumber = number?.carrier_account === 'sip' ? number : undefined
  if (number && !sipNumber)
    return <Connected number={number} oldForwarding={p.oldForwarding} onBack={p.onBack} onNext={p.onNext} />
  if (!p.status.available)
    return <Unavailable detail={p.status.detail} admin={p.admin} onBack={p.onBack} onNext={p.onNext} />
  return (
    <Choose
      {...p}
      firstAreaCode={areaCodeOf(null, businessPhone, mobile)}
      ownNumbers={[businessPhone, mobile]}
      sipNumber={sipNumber}
    />
  )
}

/**
 * The price on the card "Give out a new number": the cheapest a month, with its price a minute where it has one (a
 * toll-free number in Honduras is $25 a month but $0.49 a minute; "From $25" alone read cheaper than it is).
 */
export function newFrom(rows: readonly NumberChoice[]): string | null {
  if (!rows.length) return null
  const { t } = i18n()
  const least = Math.min(...rows.map(r => r.monthlyCents))
  // Of the cheapest a month, the one with the least on top a minute.
  const cheapest = rows
    .filter(r => r.monthlyCents === least)
    .reduce((a, b) => (surchargeShownCents(b) < surchargeShownCents(a) ? b : a))
  const minute = surchargeShownCents(cheapest)
  return minute > 0
    ? t('onboarding.phone.way.new.fromPerMinute', { price: dollars(least), minute: dollars(minute) })
    : t('onboarding.phone.way.new.from', { price: dollars(least) })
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
  ownNumbers,
  sipNumber,
  includedNumberMaxCents = null,
  partnerManaged = false,
}: Props & { firstAreaCode: string; ownNumbers: readonly (string | null)[]; sipNumber?: PhoneNumber }) {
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
  const boughtNumbers = useRows('phone_numbers').filter(n => n.purchased && n.carrier_account === 'install').length
  // Every number type of the business's country and the US number, with what each costs (LIN-958). Shown as a table
  // where there is more than one; the US number is picked for the owner only where the local one is unreasonably dear.
  const home = place && place.source !== 'default' ? place.country.toUpperCase() : null
  const rows = useMemo(
    () =>
      numberChoices(home, { includedMaxCents: includedNumberMaxCents, firstNumber: boughtNumbers < 1 }, c =>
        ['buy', 'held'].includes(localNumberHow(c, offers)),
      ),
    [home, includedNumberMaxCents, boughtNumbers, offers],
  )
  // The questions (LIN-958, Janik 2026-12-04), where this server takes calls from a phone system: first which number the
  // customers call (keep theirs, or give out a new one); when they keep it, how the calls get to the assistant
  // (forwarded to a number of its own, or over SIP); when forwarded, which calls. A number already connected over SIP
  // keeps the import open.
  const sipAvailable = useSipTrunkAvailable() === true
  const showWays = sipAvailable && !sipNumber
  const [pickedWay, setWay] = useState<NumberWay>('keep')
  // A number to give out is one of the business's own country: none where only a number abroad is offered.
  const newOffered = !rows.length || rows.some(r => !r.foreign)
  const way: NumberWay = showWays && newOffered ? pickedWay : 'keep'
  const [route, setRoute] = useState<Route>('forward')
  const importing = !!sipNumber || (showWays && way === 'keep' && route === 'sip')
  const shownRows = useMemo(() => (way === 'new' ? rows.filter(r => !r.foreign) : rows), [rows, way])
  const table = shownRows.length > 1
  const [pickedRow, setPickedRow] = useState<number | null>(null)
  const rowIndex = pickedRow !== null && pickedRow < shownRows.length ? pickedRow : preselectedChoice(shownRows)
  const row = table ? shownRows[rowIndex] : undefined
  // A type ordered after a business check: Continue opens the request form for it.
  const [requesting, setRequesting] = useState<CoverageNumberType | null>(null)
  const abroad = table ? !!row?.foreign : !!foreign && (foreign.required || pickedAbroad)
  // The number to connect over SIP is asked here, never taken from the first step (often a main or cell number).
  const imported = useImportNumber(sipNumber?.e164 ?? null, name)
  // The country the owner was shown (picked, the listing's, the workspace's, else its hint) when it has a buy offer;
  // the other country's when the number is bought there.
  const country = abroad ? FOREIGN_NUMBER_DEFAULT_COUNTRY : buyingCountry(place, offers)
  const offer = buyOfferIn(offers, country)
  // The iOS and Android app buys nothing (LIN-874): a number the plan does not include (paid from the balance) is not
  // offered there; the plan's own first number still is.
  const paidInApp =
    isNativeApp() &&
    !partnerManaged &&
    billedNumberPrice(includedNumberMaxCents, status.provider, boughtNumbers, country) !== null
  // A row ordered with a request needs no buy offer: the request form checks whether this server can order it.
  const byRequest = row?.ready === 'days'
  const buyable = (byRequest || offersBuying(country, offers)) && !paidInApp
  const settingUp = numbersBeingSetUp(country, offers)
  // A row of the country's own, ready now, of another type than the buy offer's (LIN-963: a US toll-free number):
  // bought at once with that type, without an area code.
  const otherType = otherTypeOfRow(row, offer)
  const noAreaCode = !!otherType || !offerHasAreaCode(offer)
  const [chosen, setOption] = useState<PhoneOption>(phoneOptions[0]!)
  // The business's number forwards as chosen on the pick-up step; until the settings are loaded, the calls it misses
  // (the default choice).
  const workspaceSettings = useWorkspaceSettings().data ?? null
  const pickup = firstPickup(workspaceSettings)
  // A number abroad is only one the business forwards its own line to (no number to give out abroad).
  const options = abroad ? phoneOptions.filter(o => o === 'forward') : phoneOptions
  // Which calls the business's phone forwards; the pick-up step's choice until one is picked here.
  const [calls, setCalls] = useState<Calls | null>(null)
  const pickedCalls: Calls = calls ?? (pickupNumberMode(pickup) === 'forward_all' ? 'all' : 'missed')
  const option: PhoneOption = !buyable
    ? 'existing'
    : showWays && chosen !== 'existing'
      ? way === 'new'
        ? 'new'
        : 'forward'
      : options.includes(chosen)
        ? chosen
        : options[0]!
  // Nothing to connect here: no buying, and the install's carrier account is for instance admins only.
  const nothingToConnect = !buyable && !canAttach
  // E.164 as far as typed (PhoneInput). No number is connected yet, so no forwarding guide has picked a country.
  const [typed, setTyped] = useState('')
  const phoneCountry = useDefaultPhoneCountry()
  // Prefilled from a number the owner already gave, else the country's first offered code (Germany: one by default);
  // empty otherwise (no example that looks filled in).
  // No number gave a code of the country: the business address of step 1 suggests one (its city's, else its state's).
  const businessAddress = useAssistant()?.business_profile.address ?? null
  const [picked, setAreaCode] = useState(() => firstAreaCode || areaCodeNear(businessAddress, country))
  // The example on the Keep card: in the business's own area code (its step-1 address, else its number's), on a
  // fictional line, never one of its own numbers (LIN-1020: not New Jersey's 201 for a Portland business).
  const exampleCountry = home ?? phoneCountry
  const wayExample = exampleNumberNear(
    exampleCountry,
    areaCodeNear(businessAddress, exampleCountry) || areaCodeOf(exampleCountry, ...ownNumbers),
    ownNumbers,
  )
  // Only a code of the workspace's country (its list): a prefilled one of another country is dropped.
  const areaCode = areaCodeIn(picked, country, offers) ? picked : (offer?.areaCodes?.[0] ?? '')
  // Whether the owner picked the code (else it is the prefilled one, which a nearby code with stock may replace).
  const [ownCode, setOwnCode] = useState(false)
  // The prefilled code had no free number, and the closest code with one was picked instead: said under the field.
  const [movedFrom, setMovedFrom] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const carrier = carrierName(status.provider)
  // Linedesk Cloud with no bill (or a comped one): the number costs the workspace nothing, so no carrier price shows.
  const free = numbersFreeHere(workspaceSettings?.numbersFree, status)
  const forwarding = showWays
    ? pickedCalls === 'all'
      ? 'forward_all'
      : 'forward_conditional'
    : pickupNumberMode(pickup)
  const buying = option !== 'existing'
  const dev = status.provider === 'dev'
  // The code is checked at the carrier before Continue buys there: one without a free number says so at once.
  const checksStock = buying && !noAreaCode && !byRequest && !otherType && !!buyableAreaCode(areaCode)
  const stock = useAreaCodeStock(checksStock ? areaCode : null)
  const noStock = checksStock && stock === false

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
        numberType: otherType,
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
    if (importing) return sipNumber ? onNext() : void imported.connect()
    if (byRequest && row) return setRequesting(row.numberType)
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
    onEnter: () => (requesting ? undefined : nothingToConnect ? onNext() : primary()),
  })

  const error = problem ?? setupError
  const existing = phoneOptionText('existing', name, carrier, word)
  const showPrices = !partnerManaged && !free
  // The card "Give out a new number" names the price of a number of the business's own country (none abroad is given out).
  const ownRows = rows.filter(r => !r.foreign)
  const newFoot = !showPrices
    ? null
    : ownRows.some(r => r.included)
      ? t('onboarding.phone.way.new.included')
      : newFrom(ownRows)
  const optionText = (o: PhoneOption) => phoneOptionText(o, name, carrier, word, forwarding)

  if (requesting && home)
    return (
      <div className="ob-body">
        {/* The request for the number picked: its own heading, and only what is true for it (no note about a number
            abroad, which is not what is requested here). */}
        <StepHead
          title={t('onboarding.phone.request.title', { name })}
          lede={choiceNote(row ? [row] : [], row, name) ?? undefined}
        />
        <NumberRequestForm
          country={home}
          numberType={requesting}
          onDone={onNext}
          onCancel={() => setRequesting(null)}
        />
      </div>
    )

  return (
    <>
      <div className="ob-body">
        <StepHead title={t('onboarding.phone.choose.title', { name })} lede={t('onboarding.phone.choose.lede')} />
        {showWays && (
          <NumberWays
            way={way}
            onWay={w => {
              setWay(w)
              setPickedRow(null)
              setProblem(null)
            }}
            assistantName={name}
            example={wayExample}
            newFoot={newFoot}
            newOffered={newOffered}
          />
        )}
        {showWays && way === 'keep' && (
          <div className="ob-group">
            <p className="ob-label">{t('onboarding.phone.route.question', { name })}</p>
            <div
              className="k-radios ob-choices"
              role="radiogroup"
              aria-label={t('onboarding.phone.route.question', { name })}
            >
              {routes.map(r => (
                <RadioCard
                  key={r}
                  name="ob-route"
                  checked={route === r}
                  onPick={() => {
                    setRoute(r)
                    setProblem(null)
                  }}
                  title={t('onboarding.phone.route.title', { route: r })}
                  description={t('onboarding.phone.route.description', { route: r, name })}
                />
              ))}
            </div>
          </div>
        )}
        {importing ? (
          <>{imported.body}</>
        ) : nothingToConnect ? (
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
            {foreign && abroad && !table && (
              <Note tone="info" role="status">
                {foreignNumberText(foreign.home, foreign.why)}
              </Note>
            )}

            {showWays ? (
              way === 'keep' && (
                <div className="ob-group">
                  <p className="ob-label">{t('onboarding.phone.calls.question', { name })}</p>
                  <div
                    className="k-radios ob-choices"
                    role="radiogroup"
                    aria-label={t('onboarding.phone.calls.question', { name })}
                  >
                    {callsChoices.map(c => (
                      <RadioCard
                        key={c}
                        name="ob-calls"
                        checked={pickedCalls === c}
                        onPick={() => {
                          setCalls(c)
                          setProblem(null)
                        }}
                        title={t('onboarding.phone.calls.title', { calls: c })}
                        description={t('onboarding.phone.calls.description', { calls: c, name })}
                      />
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="k-radios ob-choices" role="radiogroup" aria-label={t('onboarding.phone.choose.label')}>
                {options.map(o => (
                  <RadioCard key={o} name="ob-mode" checked={option === o} onPick={() => pick(o)} {...optionText(o)} />
                ))}
              </div>
            )}
            {table && (
              <div className="ob-group">
                <p className="ob-label">{t('onboarding.phone.newWay.numberLabel', { name })}</p>
                <NumberChoiceTable
                  rows={shownRows}
                  picked={rowIndex}
                  onPick={i => {
                    setPickedRow(i)
                    setProblem(null)
                    clearError()
                  }}
                  prices={showPrices}
                />
                {choiceNote(shownRows, row, name) && <p className="help">{choiceNote(shownRows, row, name)}</p>}
              </div>
            )}
            {foreign && !foreign.required && !table && (
              <p className="help">
                <LinkButton onClick={() => setPickedAbroad(!pickedAbroad)}>
                  {pickedAbroad ? t('onboarding.flow.foreignNumber.local') : foreignNumberLinkText()}
                </LinkButton>
              </p>
            )}
            {/* The second way where nothing local can be bought: the business's own carrier account. */}
            {!showWays && foreign?.required && !partnerManaged && canAttach && (
              <p className="help">
                {ownCarrierText(foreign.home, 'suggest')} <ConnectOwnCarrier label={ownCarrierLinkText()} />
              </p>
            )}
            {canAttach && !showWays && (
              <p className="help">
                <LinkButton onClick={() => pick('existing')}>{existingLinkText(carrier)}</LinkButton>
              </p>
            )}
          </>
        )}
        {dev && option === 'existing' && !importing && <p className="help">{t('onboarding.phone.choose.dev')}</p>}
        {importing || nothingToConnect ? null : option === 'existing' ? (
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
                <LinkButton onClick={toChoices}>{t('onboarding.phone.choose.backToChoices')}</LinkButton>
              </p>
            )}
          </>
        ) : (
          <>
            {!noAreaCode && !byRequest && (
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
                    setOwnCode(true)
                    setMovedFrom(null)
                    setProblem(null)
                    clearError()
                  }}
                />
                {movedFrom && !noStock && (
                  <p className="help">
                    {t('settings.areaCode.moved', { from: areaCodeText(movedFrom), to: areaCodeText(areaCode) })}
                  </p>
                )}
              </FormField>
            )}
            {!table && !partnerManaged && (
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
        {noStock && !error ? (
          <NearbyAreaCodes
            key={areaCode}
            areaCode={areaCode}
            message={t('settings.areaCode.noStock', { code: areaCodeText(areaCode) })}
            autoSearch
            onFound={data => {
              // A code the owner did not pick: the closest one with a free number takes its place.
              const first = data.free[0]
              if (ownCode || !first) return
              setMovedFrom(areaCode)
              setAreaCode(first.code)
            }}
            onPick={code => {
              setAreaCode(code)
              setOwnCode(true)
              setMovedFrom(null)
              setProblem(null)
            }}
          />
        ) : error && buying && !otherType && buyableAreaCode(areaCode) && isNoneFreeText(error) ? (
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
      {importing ? (
        <Foot
          onBack={onBack}
          onContinue={primary}
          canContinue={!!sipNumber || imported.canConnect}
          busy={imported.busy}
          label={sipNumber ? undefined : t('onboarding.phone.choose.connectNumber')}
          onSkipStep={onNext}
          {...later}
        />
      ) : nothingToConnect ? (
        // Nothing to connect here: "Connect later" is the step's only way on.
        <Foot onBack={onBack} onContinue={onNext} label={later.laterLabel} />
      ) : (
        <Foot
          onBack={onBack}
          onContinue={primary}
          onSkipStep={onNext}
          {...later}
          busy={sending}
          // A code without a free number: the note above says so and lists the nearby ones to pick.
          canContinue={!noStock}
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
  onBack,
  onNext,
}: {
  number: PhoneNumber
  oldForwarding: Props['oldForwarding']
  onBack: () => void
  onNext: () => void
}) {
  const t = useT()
  const word = useClientWord()
  const phone = usePhoneFormat()
  // No carrier is assumed: until the owner picks one or the lookup finds it, the picker is empty and no codes show.
  const {
    country,
    setCountry,
    guide: carrier,
    guideId: carrierId,
    setGuide: setCarrierId,
    pickedByOwner,
    lineType,
    setLineType,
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
  // The guide offers the other way when the carrier has no code for this one (forwardingPath): the row's mode follows,
  // and this screen shows that way's codes (or the number to give out).
  function switchMode(mode: 'forward_conditional' | 'forward_all' | 'new') {
    setForwardProblem(null)
    write('phoneNumber.update', { phoneNumberId: number.id, mode }).catch(() =>
      setForwardProblem(t('onboarding.phone.connected.forwardFailed')),
    )
  }
  // For the setup funnel: how many reach the forwarding code. The server keeps only the first time, so once per page load is enough.
  useEffect(() => {
    if (!forwards || forwardingShownSent) return
    forwardingShownSent = true
    void run('onboarding.recordEvent', {
      event: 'forwarding_instructions_shown',
    })
  }, [forwards, run])
  useSetupKeys({ onEnter: onNext })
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
              number: phone(number.e164),
            })}
          </Note>
        )}
        {offer && (
          <>
            <p className="ob-lede">
              {t(word('onboarding.phone.connected.onlyNew'), {
                name,
                number: phone(number.e164),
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
              onCarrier={setCarrierId}
              onLineType={setLineType}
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
                    lineType={lineType}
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
                  lineType={lineType}
                  onMode={switchMode}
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

/** How the calls of the business's own number get to the assistant (LIN-958): forwarded to a number of its own, or over SIP. */
type Route = 'forward' | 'sip'
const routes: readonly Route[] = ['forward', 'sip']

/** Which calls the business's phone forwards to the assistant's number. */
type Calls = 'missed' | 'all'
const callsChoices: readonly Calls[] = ['missed', 'all']
