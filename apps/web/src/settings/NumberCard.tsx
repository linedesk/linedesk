// One number on Settings › Phone numbers, built around how calls reach the assistant (LIN-852, mockup C): its title is
// one plain sentence ("Calls you miss on +1 503 555 0100 go to Maya."), a grey line says how, and the rows are
// Forwarding (whether it was seen to work, and Test forwarding), How calls come in and Answered by. The ⋯ menu keeps
// Manage (the forwarding codes and the full check) and disconnecting. The test is the forwarding check of onboarding
// (phoneNumber.checkForwarding): one real call to the business number, ringing up to 40 s, within the server's limits.
import { FORWARDING_CHECKS_PER_NUMBER_DAY, FORWARDING_RING_SECONDS, type ForwardingCheckView } from '@linedesk/actions'
import type { Assistant, PhoneNumber } from '@linedesk/db/types'
import { useT } from '@linedesk/i18n/react'
import { useEffect, useRef, useState } from 'react'
import { refreshGoLiveChecklist } from '../inbox/GoLiveChecklist.tsx'
import {
  checkResultText,
  type ForwardedCall,
  noCheckText,
  simulatedNothingDialed,
} from '../onboarding/forwarding-check.ts'
import { formatNumber, outboundE164 } from '../onboarding/flow.ts'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { codeOf, rejectionText } from '../shell/rejections.ts'
import { useRun } from '../store.tsx'
import { LinkButton } from '../ui/AppLink.tsx'
import { Select } from '../ui/controls.tsx'
import { Card, Dialog, FormField } from '../ui/form.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { MenuButton, type MenuItem } from '../ui/list.tsx'
import { Skeleton, SkeletonPart, useLoading } from '../ui/LoadStates.tsx'
import { PhoneInput } from '../ui/PhoneInput.tsx'
import { SettingRow, SettingRows } from '../ui/SettingRow.tsx'
import { StatusMark } from '../ui/StatusMark.tsx'
import { NumberModeField } from './NumberMode.tsx'
import { forwardingState, forwards, numberSentence, numberWay, wayValue, worksText } from './phoneNumberModel.ts'
import { readAction, useWriteAction } from './settings-api.ts'

const POLL_MS = 2000

/**
 * The number's last forwarding check and whether this server can run one (null until read), read again every few
 * seconds while one runs; `start` begins a check of the business number (the saved one when left out).
 */
function useForwardingTest(number: PhoneNumber, enabled: boolean) {
  const write = useWriteAction()
  const [check, setCheck] = useState<ForwardingCheckView | null>(null)
  const [available, setAvailable] = useState<boolean | null>(null)
  const dialing = check?.status === 'dialing'
  useEffect(() => {
    if (!enabled) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      const data = await readAction<{ check: ForwardingCheckView | null; available: boolean }>(
        'phoneNumber.forwardingCheck',
        { phoneNumberId: number.id },
      ).catch(() => null)
      if (stop) return
      // A read that failed: no button to start a check that may not run; the dialog's check says more.
      if (!data) return setAvailable(false)
      setCheck(data.check)
      setAvailable(data.available)
      if (data.check?.status === 'dialing') timer = setTimeout(load, POLL_MS)
    }
    timer = setTimeout(load, dialing ? POLL_MS : 0)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [number.id, enabled, dialing])

  // A check that just worked verified the number: the go-live checklist's forwarding row ticks at once.
  const last = useRef(check?.status)
  useEffect(() => {
    if (check?.status === 'works' && last.current === 'dialing' && !check.simulated) void refreshGoLiveChecklist()
    last.current = check?.status
  }, [check?.status, check?.simulated])

  // A change of the number's way of use makes the last result about the old one.
  const mode = useRef(number.mode)
  useEffect(() => {
    if (mode.current === number.mode) return
    mode.current = number.mode
    setCheck(current => (current?.status === 'dialing' ? current : null))
  }, [number.mode])

  async function start(businessNumber?: string) {
    setCheck(
      await write<ForwardingCheckView>('phoneNumber.checkForwarding', {
        phoneNumberId: number.id,
        ...(businessNumber ? { businessNumber } : {}),
      }),
    )
  }
  return { check, available, start }
}

type Props = {
  number: PhoneNumber
  assistant: Assistant | undefined
  assistants: Assistant[]
  calls: readonly ForwardedCall[]
  canEdit: boolean
  /** The Answered by row: on Workspace settings › Phone numbers only (an assistant's page is that assistant's). */
  answeredBy?: boolean
  menu: MenuItem[]
  /** Opens the number's Manage dialog (the forwarding codes and the full check). */
  onManage: () => void
}

export function NumberCard({
  number,
  assistant,
  assistants,
  calls,
  canEdit,
  answeredBy = true,
  menu,
  onManage,
}: Props) {
  const t = useT()
  const run = useRun()
  const name = assistant?.name ?? t('settings.phone.row.theAssistant')
  const sentence = numberSentence(number, name)
  const [editing, setEditing] = useState<'way' | 'assistant' | null>(null)
  const way = numberWay(number)
  return (
    <Card
      id={`pn-${number.id}`}
      className="pn-card"
      title={sentence.title}
      description={sentence.how}
      actions={
        <MenuButton title={t('settings.phone.card.actions', { number: formatNumber(number.e164) })} items={menu} />
      }
    >
      <SettingRows>
        {forwards(number) && (
          <ForwardingRow number={number} assistant={name} calls={calls} canEdit={canEdit} onManage={onManage} />
        )}
        <SettingRow
          title={t('settings.phone.card.way.title', { assistant: name })}
          help={t('settings.phone.card.way.help', { assistant: name })}
          control={
            <>
              <span className="k-setrow-value">{wayValue(number)}</span>
              {canEdit && way !== 'sip' && (
                <Button size="sm" onClick={() => setEditing('way')}>
                  {t('common.action.change')}
                </Button>
              )}
            </>
          }
        />
        {answeredBy && (
          <SettingRow
            title={t('settings.phone.card.answeredBy.title')}
            control={
              <>
                <span className="k-setrow-value">{name}</span>
                {canEdit && assistants.length > 1 && (
                  <Button size="sm" onClick={() => setEditing('assistant')}>
                    {t('common.action.change')}
                  </Button>
                )}
              </>
            }
          />
        )}
      </SettingRows>
      {editing === 'way' && (
        <Dialog
          title={formatNumber(number.e164)}
          size="sm"
          onClose={() => setEditing(null)}
          footer={
            <Button variant="primary" onClick={() => setEditing(null)}>
              {t('settings.phone.manage.done')}
            </Button>
          }
        >
          <NumberModeField
            mode={number.mode}
            e164={number.e164}
            name={name}
            disabled={!canEdit}
            onChange={mode => void run('phoneNumber.update', { phoneNumberId: number.id, mode })}
          />
        </Dialog>
      )}
      {editing === 'assistant' && (
        <Dialog
          title={t('settings.phone.card.answeredBy.dialog', { number: formatNumber(number.e164) })}
          size="sm"
          onClose={() => setEditing(null)}
          footer={
            <Button variant="primary" onClick={() => setEditing(null)}>
              {t('settings.phone.manage.done')}
            </Button>
          }
        >
          <FormField id={`pn-who-${number.id}`} label={t('settings.phone.manage.assistant')}>
            <div>
              <Select
                id={`pn-who-${number.id}`}
                value={assistant?.id ?? ''}
                label={t('settings.phone.manage.assistant')}
                options={assistants.map(a => ({ value: a.id, label: a.name }))}
                onChange={assistantId => void run('phoneNumber.update', { phoneNumberId: number.id, assistantId })}
              />
            </div>
          </FormField>
        </Dialog>
      )}
    </Card>
  )
}

/**
 * Whether the number's forwarding was seen to work, and the test: "Works · checked Nov 24" with Test again, or "Not
 * checked yet" with Test forwarding. Without a saved business number the test asks for it here, under the row. A
 * server that can't run a test says so, with how to test by hand.
 */
function ForwardingRow({
  number,
  assistant,
  calls,
  canEdit,
  onManage,
}: {
  number: PhoneNumber
  assistant: string
  calls: readonly ForwardedCall[]
  canEdit: boolean
  onManage: () => void
}) {
  const t = useT()
  const test = useForwardingTest(number, canEdit)
  const state = forwardingState(number, calls, test.check)
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const [starting, setStarting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const phoneCountry = useDefaultPhoneCountry()
  // The button needs the server's answer (can it run a test here?): its shape until then (rule 15).
  const buttonView = useLoading(canEdit && test.available === null)
  const known = number.forwarded_from ?? test.check?.businessNumber ?? null
  const testing = state.kind === 'testing'
  const result = state.kind === 'failed' ? checkResultText(state.check, assistant, number.mode === 'forward_all') : null
  const simulated = test.check?.simulated && test.check.status === 'works'

  async function begin(businessNumber?: string) {
    if (starting || testing) return
    setProblem(null)
    setStarting(true)
    try {
      await test.start(businessNumber)
      setAsking(false)
    } catch (e) {
      setProblem(rejectionText('phoneNumber.checkForwarding', e instanceof Error ? e.message : String(e), codeOf(e)))
    } finally {
      setStarting(false)
    }
  }

  function onTest() {
    if (known) return void begin()
    setAsking(true)
  }

  const words =
    state.kind === 'works'
      ? worksText(state)
      : state.kind === 'testing'
        ? t('settings.phone.card.forwarding.testing')
        : state.kind === 'failed'
          ? t('settings.phone.card.forwarding.failed')
          : t('settings.phone.card.forwarding.unchecked')
  const mark =
    state.kind === 'works'
      ? 'works'
      : state.kind === 'testing'
        ? 'checking'
        : state.kind === 'failed'
          ? 'failing'
          : 'partly'
  const description = testing ? (
    t('settings.phone.card.forwarding.testingLine', { seconds: FORWARDING_RING_SECONDS })
  ) : state.kind === 'failed' ? (
    <>
      {result?.next
        ? t('settings.phone.card.forwarding.failedLine', { title: result.title, next: result.next })
        : result?.title}{' '}
      <LinkButton onClick={onManage} title={t('settings.phone.card.forwarding.codesTip')}>
        {t('settings.phone.card.forwarding.forwardingCodes')}
      </LinkButton>
    </>
  ) : simulated ? (
    <>
      {checkResultText(test.check!, assistant, number.mode === 'forward_all').title}{' '}
      <span className="k-value">{simulatedNothingDialed()}</span>
    </>
  ) : canEdit && test.available === false && state.kind !== 'works' ? (
    noCheckText(assistant)
  ) : undefined
  const tip = t('settings.phone.card.forwarding.testTip', {
    seconds: FORWARDING_RING_SECONDS,
    assistant,
    perNumber: FORWARDING_CHECKS_PER_NUMBER_DAY,
  })
  // While the business number is asked for below, its form has the one Test forwarding; while a test runs, the mark
  // says so.
  const button =
    !canEdit || asking || testing ? null : buttonView.phase !== 'content' ? (
      <SkeletonPart reserved={buttonView.phase === 'reserve'}>
        <Skeleton width={112} height={28} />
      </SkeletonPart>
    ) : test.available ? (
      <Button
        size="sm"
        variant={state.kind === 'works' ? 'secondary' : 'primary'}
        busy={starting}
        aria-expanded={known ? undefined : asking}
        title={tip}
        onClick={onTest}
      >
        {state.kind === 'unchecked'
          ? t('settings.phone.card.forwarding.test')
          : t('settings.phone.card.forwarding.testAgain')}
      </Button>
    ) : null
  const businessNumber = outboundE164(typed)
  return (
    <>
      <SettingRow
        title={t('settings.phone.card.forwarding.title')}
        description={description}
        control={
          <>
            <span
              className="pn-forwarding"
              title={canEdit && test.available === false ? noCheckText(assistant) : undefined}
            >
              <StatusMark state={mark} label={words} />
              <span>{words}</span>
            </span>
            {button}
          </>
        }
      />
      {asking && !testing && (
        <form
          className="pn-ask"
          onSubmit={e => {
            e.preventDefault()
            if (!businessNumber) return setProblem(t('onboarding.forwardingCheck.enterNumber'))
            void begin(businessNumber)
          }}
        >
          <FormField
            id={`pn-business-${number.id}`}
            label={t('onboarding.forwardingCheck.numberLabel')}
            help={t('onboarding.forwardingCheck.numberTip')}
          >
            <PhoneInput
              id={`pn-business-${number.id}`}
              value={typed}
              defaultCountry={phoneCountry}
              autoComplete="off"
              autoFocus
              onChange={value => {
                setTyped(value)
                setProblem(null)
              }}
            />
          </FormField>
          <div className="pn-ask-foot">
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t('common.action.cancel')}
            </Button>
            <Button size="sm" type="submit" variant="primary" busy={starting} title={tip}>
              {t('settings.phone.card.forwarding.test')}
            </Button>
          </div>
        </form>
      )}
      {problem && <Note tone="danger">{problem}</Note>}
    </>
  )
}
