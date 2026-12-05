// The forwarding check (onboarding concept, 6a and 6c): the carrier and codes (`children`), then "Check forwarding":
// Linedesk calls the business's own number and watches whether the call reaches the assistant. The number is asked
// where it is needed: in the phone step only when the owner checks (LIN-1015: never the phone from the first step,
// often a main or cell number that does not forward); in Settings › Phone numbers as the dialog's first field. A typed
// number is looked up, and its carrier's guide preselected or suggested. Used in the phone step and in Settings.
import {
  type ForwardingCheckView,
  forwardingGuideById,
  type LineLookupData,
  onCallNumberProblem,
  phoneChecklist,
} from '@linedesk/actions'
import type { PhoneNumber } from '@linedesk/db/types'
import { T, useT } from '@linedesk/i18n/react'
import { i18n } from '../i18n/index.tsx'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { callAction, readAction, useWriteAction } from '../settings/settings-api.ts'
import { refreshGoLiveChecklist } from '../inbox/GoLiveChecklist.tsx'
import { codeOf, rejectionText } from '../shell/rejections.ts'
import { useAssistantName, useOptionalStore, useRun } from '../store.tsx'
import { LinkButton } from '../ui/AppLink.tsx'
import { ListLine } from '../ui/FeatureLine.tsx'
import { HelpTip } from '../ui/HelpTip.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { SettingRow, SettingRows } from '../ui/SettingRow.tsx'
import { PhoneInput } from '../ui/PhoneInput.tsx'
import {
  checkResultText,
  type GuidePickedBy,
  lineText,
  lookupGuide,
  noCheckText,
  simulatedMark,
} from './forwarding-check.ts'
import { formatNumber, outboundE164 } from './flow.ts'
import { useClientWord } from './clientWords.tsx'
import { useOutboundCountries } from './outbound-number.ts'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { usePhoneFormat } from '../workspaceLocale.ts'
import { CopyButton } from './Frame.tsx'
import { Card, FormField } from '../ui/form.tsx'

const POLL_MS = 2000
/** Reads that fail in a row before the check says so and offers to try again; until then it backs off. */
const POLL_FAILURES = 3
const POLL_MAX_MS = 15_000

/** Lookups already answered in this tab, by number: opening the dialog again does not ask the carrier again. */
const lookedUp = new Map<string, LineLookupData>()

type Props = {
  number: PhoneNumber
  /** The carrier picker and the codes: shown after the number and its lookup, before "Check forwarding". */
  children?: ReactNode
  /**
   * The carrier lookup found a carrier with a forwarding guide: preselect it (by: lookup) while the owner has not
   * picked one by hand, else offer it; the owner taking the offer is their pick (by: owner).
   */
  onCarrier?: (guideId: string, by: GuidePickedBy) => void
  /** The guide the owner picked by hand for this number, or null. A lookup never replaces it. */
  pickedByOwner?: string | null
  /** The lookup told the line's type (landline, mobile …): the carrier list and the codes follow it. */
  onLineType?: (lineType: LineLookupData['lineType'] | null) => void
  /** Look up the saved business number on opening too (the phone step), not only a number the owner types. */
  lookupOnOpen?: boolean
  /** Owners and admins only (settings:write); others see the last result. */
  canCheck?: boolean
  /**
   * The phone step: the assistant's number as a row of a card, and the business number as a row above it once known
   * (a check saw it, or the owner typed it here), with Change opening the number field and `pickers` in place. Not
   * known yet: the carrier pickers under the card, and the number is asked when the owner presses Check forwarding.
   */
  rows?: boolean
  /** The carrier and phone system pickers: in the Change area of `rows`, or under the field. */
  pickers?: ReactNode
  /** The name of the guide picked (Verizon): the number row says it when the lookup found no carrier. */
  carrierName?: string | null
}

export function ForwardingCheck({
  number,
  children,
  onCarrier,
  pickedByOwner = null,
  onLineType,
  lookupOnOpen = false,
  canCheck = true,
  rows = false,
  pickers,
  carrierName = null,
}: Props) {
  const t = useT()
  const word = useClientWord()
  const name = useAssistantName()
  const phone = usePhoneFormat()
  const write = useWriteAction()
  const run = useRun()
  const [typed, setTyped] = useState(() => (number.forwarded_from ? formatNumber(number.forwarded_from) : ''))
  const [edited, setEdited] = useState(false)
  // `rows`: the number row's Change area is open; or Check forwarding asked for the number (the field stays below).
  const [changing, setChanging] = useState(false)
  const [asking, setAsking] = useState(false)
  // A carrier lookup is on its way: the pickers wait for it instead of showing and then going away.
  const [looking, setLooking] = useState(false)
  const [check, setCheck] = useState<ForwardingCheckView | null>(null)
  // Whether this server can run a check (null until known): when it cannot, no button, only how to test by hand.
  const [available, setAvailable] = useState<boolean | null>(null)
  const [line, setLine] = useState<{ text: string; simulated: boolean } | null>(null)
  const [found, setFound] = useState<string | null>(null)
  // A lookup that failed: one quiet line, and no carrier picked from it.
  const [lookupNote, setLookupNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  // Reading the check failed several times in a row: say so, with "Check again" (bumps `reread`).
  const [lost, setLost] = useState(false)
  const [reread, setReread] = useState(0)
  const looked = useRef<string | null>(null)
  const editedRef = useRef(edited)
  editedRef.current = edited
  const countries = useOutboundCountries()
  const phoneCountry = useDefaultPhoneCountry()
  const typedNumber = outboundE164(typed)
  // The destination policy, said under the field at once: a country this workspace may not call, a toll-free number.
  const policyProblem = typedNumber ? onCallNumberProblem(typedNumber, countries, 'check', i18n()) : null
  const businessNumber = policyProblem ? null : typedNumber
  const dialing = check?.status === 'dialing'

  // The last check of this number, then again every few seconds while one runs. A failed read is tried again, later
  // each time; after a few in a row the owner sees it, with "Check again".
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reread` only starts the reading again
  useEffect(() => {
    let stop = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      const data = await readAction<{ check: ForwardingCheckView | null; available: boolean }>(
        'phoneNumber.forwardingCheck',
        { phoneNumberId: number.id },
      ).catch(() => null)
      if (stop) return
      if (!data) {
        failures += 1
        if (failures >= POLL_FAILURES) return setLost(true)
        timer = setTimeout(load, Math.min(POLL_MS * 2 ** failures, POLL_MAX_MS))
        return
      }
      failures = 0
      setLost(false)
      setCheck(data.check)
      setAvailable(data.available)
      // Nothing saved yet (it is saved once a check works): show the number checked last, unless the owner typed one.
      if (data.check && !number.forwarded_from && !editedRef.current) setTyped(formatNumber(data.check.businessNumber))
      if (data.check?.status === 'dialing') timer = setTimeout(load, POLL_MS)
    }
    // Once at first, and again when a check starts or ends; every few seconds while one runs.
    if (canCheck) timer = setTimeout(load, dialing ? POLL_MS : 0)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [number.id, dialing, canCheck, reread])

  // A check that just worked verified the number: the go-live checklist's forwarding row ticks at once.
  // The number's row too (its `verified_at`): the done step and Settings count forwarding as on without a reload.
  const store = useOptionalStore()
  const lastStatus = useRef(check?.status)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the check's status changes, not on a new store
  useEffect(() => {
    const status = check?.status
    if (status === 'works' && lastStatus.current === 'dialing' && !check?.simulated) {
      void refreshGoLiveChecklist()
      void store?.refresh(['phone_numbers'])
    }
    lastStatus.current = status
  }, [check?.status, check?.simulated])

  // The number's use changed (one of the fixes below, or the field above): the last result was about the old one.
  const mode = useRef(number.mode)
  useEffect(() => {
    if (mode.current === number.mode) return
    mode.current = number.mode
    setCheck(current => (current?.status === 'dialing' ? current : null))
  }, [number.mode])

  // Know the line (6a): carrier and line type of the business number, once per number; a known carrier picks its
  // guide. The phone step also looks up the saved number; elsewhere only a number the owner typed, not on every opening.
  async function lookUp(e164: string) {
    if (!canCheck || looked.current === e164) return
    looked.current = e164
    setLookupNote(null)
    let found = lookedUp.get(e164)
    if (!found) {
      setLooking(true)
      try {
        found = await callAction<LineLookupData>('phoneNumber.lookupLine', { number: e164 })
      } catch (e) {
        if (looked.current !== e164) return
        setLooking(false)
        // Nothing from a failed lookup: no line, no carrier picked. The owner picks it from the list.
        setLine(null)
        setFound(null)
        onLineType?.(null)
        setLookupNote(rejectionText('phoneNumber.lookupLine', e instanceof Error ? e.message : String(e), codeOf(e)))
        return
      }
    }
    if (looked.current !== e164) return
    setLooking(false)
    lookedUp.set(e164, found)
    const text = lineText(found)
    setLine(text ? { text, simulated: found.simulated } : null)
    setFound(found.carrierId)
    onLineType?.(found.lineType)
    const guide = lookupGuide(found.carrierId, pickedByOwner)
    if (guide && 'preselect' in guide) onCarrier?.(guide.preselect, 'lookup')
  }
  const wantsLookup = edited || Boolean(lookupOnOpen)
  // biome-ignore lint/correctness/useExhaustiveDependencies: looks up each complete number once, after typing stops
  useEffect(() => {
    if (!businessNumber || !wantsLookup) return
    const timer = setTimeout(() => void lookUp(businessNumber), 600)
    return () => clearTimeout(timer)
  }, [businessNumber, wantsLookup])

  async function start() {
    if (starting || dialing || !available) return
    if (policyProblem) return setProblem(policyProblem)
    if (!businessNumber) {
      // The phone step asks for the number here, the first time it is needed.
      if (rows && !asRows) {
        setAsking(true)
        if (asking) setProblem(t(word('onboarding.forwardingCheck.enterNumber')))
        requestAnimationFrame(() => document.getElementById(fieldId)?.focus())
        return
      }
      return setProblem(t(word('onboarding.forwardingCheck.enterNumber')))
    }
    setProblem(null)
    setStarting(true)
    try {
      setCheck(
        await write<ForwardingCheckView>('phoneNumber.checkForwarding', { phoneNumberId: number.id, businessNumber }),
      )
    } catch (e) {
      setProblem(rejectionText('phoneNumber.checkForwarding', e instanceof Error ? e.message : String(e), codeOf(e)))
    } finally {
      setStarting(false)
    }
  }

  /** A fix offered with a failed check: forward every call, or give out the assistant's own number. */
  function switchTo(mode: 'forward_all' | 'new') {
    void run('phoneNumber.update', { phoneNumberId: number.id, mode })
  }

  const result = check && checkResultText(check, name, number.mode === 'forward_all')
  // The lookup disagrees with the carrier the owner picked: say so, and leave the pick to them.
  const suggest = onCarrier ? lookupGuide(found, pickedByOwner) : null
  const suggested = suggest && 'suggest' in suggest ? forwardingGuideById(suggest.suggest) : undefined
  const fieldId = `fc-number-${number.id}`
  // The phone step with a number known (a check saw it, or typed in the Change area): its row above the assistant's.
  const asRows = rows && canCheck && !asking && (changing || Boolean(typed))
  // In the number row's Change area the row above already says "Your number": the field's label is for screen
  // readers only there, not a second visible "Your number".
  const numberField = canCheck && (
    <FormField
      className={asRows ? 'fc-number-in-row' : undefined}
      id={fieldId}
      label={t(word('onboarding.forwardingCheck.numberLabel'))}
      help={asRows ? undefined : t(word('onboarding.forwardingCheck.numberTip'))}
    >
      <PhoneInput
        id={fieldId}
        value={typed}
        defaultCountry={phoneCountry}
        invalid={!!policyProblem}
        autoComplete="off"
        onChange={value => {
          setTyped(value)
          setEdited(true)
          setProblem(null)
        }}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          // Enter here looks the number up at once; it does not also go on to the next step.
          e.preventDefault()
          if (businessNumber) void lookUp(businessNumber)
        }}
      />
    </FormField>
  )
  const policyNote = canCheck && policyProblem && <Note tone="danger">{policyProblem}</Note>
  const lookupLine = lookupNote && <p className="help">{lookupNote}</p>
  const suggestion = suggested && (
    <p className="help fc-suggest">
      {t('onboarding.forwardingCheck.suggestCarrier', { carrier: suggested.name })}{' '}
      <LinkButton onClick={() => onCarrier?.(suggested.id, 'owner')}>
        {t('onboarding.forwardingCheck.switchGuide')}
      </LinkButton>
    </p>
  )
  // "(503) 555-0177 · Verizon Wireless · mobile · Simulated": the number with what the lookup (or the pick) says.
  const detail = line?.text ?? carrierName
  const numberLine = (
    <>
      {businessNumber ? phone(businessNumber) : typed}
      {detail && ` · ${detail}`}
      {line?.simulated && <span className="k-value"> · {simulatedMark()}</span>}
    </>
  )
  // A simulated "works" proves nothing about the line (the server does not verify the number): said here, so the done
  // step's "Turn on call forwarding" that stays open is no surprise.
  const simulatedText = check?.simulated
    ? check.status === 'works'
      ? t('onboarding.forwardingCheck.simulatedNotCounted')
      : simulatedMark()
    : null
  return (
    <div className="fc">
      {rows ? (
        <>
          <Card className="fc-known">
            <SettingRows>
              {asRows && (
                <ListLine
                  title={t(word('onboarding.forwardingCheck.numberLabel'))}
                  description={numberLine}
                  open={changing}
                  onToggle={() => setChanging(open => !open)}
                >
                  <div className="fc-change">
                    {numberField}
                    {policyNote}
                    {lookupLine}
                    {suggestion}
                    {pickers}
                  </div>
                </ListLine>
              )}
              <SettingRow
                title={t('onboarding.forwardingCheck.assistantNumber', { name })}
                description={phone(number.e164)}
                // The number the business's phone forwards to: copied into a carrier's app or portal.
                control={<CopyButton text={phone(number.e164)} />}
              />
            </SettingRows>
          </Card>
          {asRows && !changing && policyNote}
          {asRows && !changing && lookupLine}
          {/* The carrier first: under the card while no number row holds the pickers, or none is picked yet. */}
          {!changing && (!asRows || !carrierName) && !looking && pickers}
        </>
      ) : (
        <>
          {numberField}
          {policyNote}
          {line && (
            <p className="help">
              {line.text}
              {line.simulated && <span className="k-value"> · {simulatedMark()}</span>}
            </p>
          )}
          {lookupLine}
          {suggestion}
          {pickers}
        </>
      )}
      {children}
      {/* Check forwarding asked for the number: the field above the button, the lookup's line and suggestion with it. */}
      {rows && !asRows && asking && (
        <div className="fc-ask">
          {numberField}
          {policyNote}
          {line && (
            <p className="help">
              {line.text}
              {line.simulated && <span className="k-value"> · {simulatedMark()}</span>}
            </p>
          )}
          {lookupLine}
          {suggestion}
        </div>
      )}
      {canCheck && available === false && !dialing && <p className="help">{noCheckText(name)}</p>}
      {canCheck && available && (
        <div className="ob2-row fc-check">
          <Button
            size="lg"
            busy={starting || dialing}
            variant="secondary"
            onClick={() => void start()}
            disabled={starting || dialing}
            title={t('onboarding.forwardingCheck.checkTitle')}
          >
            {t('onboarding.forwardingCheck.check')}
          </Button>
          <span className="help fc-screening">
            {t('onboarding.forwardingCheck.screeningFirst')}
            <HelpTip text={t('onboarding.forwarding.checklist', { checklist: phoneChecklist.join(' ') })} />
          </span>
        </div>
      )}
      {problem && <Note tone="danger">{problem}</Note>}
      {lost && (
        <Note tone="danger" className="fc-lost">
          {dialing ? t('onboarding.forwardingCheck.lostResult') : t('onboarding.forwardingCheck.lostLast')}{' '}
          <LinkButton
            onClick={() => {
              setLost(false)
              setReread(n => n + 1)
            }}
          >
            {t('onboarding.forwardingCheck.checkAgain')}
          </LinkButton>
        </Note>
      )}
      {result && (
        <Note
          tone={result.tone}
          role="status"
          className="fc-result"
          // A real success: "Forwarding works" over what reaches the assistant. A problem: what happened over what to do.
          title={
            result.tone === 'success' ? t('onboarding.forwardingCheck.works') : result.next ? result.title : undefined
          }
          action={
            result.fixes?.includes('forward_all') && canCheck ? (
              <Button size="sm" variant="secondary" onClick={() => switchTo('forward_all')}>
                {t('onboarding.forwardingCheck.forwardAllInstead')}
              </Button>
            ) : undefined
          }
        >
          {/* One run of text: the result, then the grey "Simulated, …" that may wrap (k-value does not). */}
          <span>
            {result.fixes?.includes('new') && canCheck ? (
              <T
                k="onboarding.forwardingCheck.rangThroughTryLink"
                values={{
                  assistant: name,
                  link: chunks => <LinkButton onClick={() => switchTo('new')}>{chunks}</LinkButton>,
                }}
              />
            ) : result.tone === 'success' || !result.next ? (
              result.title
            ) : (
              result.next
            )}
            {simulatedText && <span className="k-value fc-simulated"> {simulatedText}</span>}
          </span>
        </Note>
      )}
    </div>
  )
}
