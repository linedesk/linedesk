// Settings, Phone numbers, "Own phone system": the business's own phone system or SIP provider sends the calls of a
// number straight to this server (a SIP trunk). Owners and admins only. The page shows where to send the calls and
// the user name; the password is shown once, when the first number is connected or a new one is made, and goes
// straight from the server's answer to the screen: never through the outbox, never kept in the browser.
import type { SipOutboundData, SipTestCallData, SipTrunkData, SipTrunkSecretData } from '@linedesk/actions'
import type { MessageKey } from '@linedesk/i18n'
import { useFormat, useT } from '@linedesk/i18n/react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { brandName } from '../brand.ts'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { formatNumber } from '../onboarding/flow.ts'
import { CopyButton } from '../onboarding/Frame.tsx'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { useAssistants, useRows } from '../store.tsx'
import { Select } from '../ui/controls.tsx'
import { FormField, SecretInput, Textarea } from '../ui/form.tsx'
import { SubPage } from '../ui/SubPage.tsx'
import { useDialogPlace } from '../shell/dialogAddress.ts'
import { Button, cx, Note, Spinner } from '../ui/kit.tsx'
import { FoldOut } from '../ui/FoldOut.tsx'
import { Loading, SkeletonList } from '../ui/LoadStates.tsx'
import { PhoneInput } from '../ui/PhoneInput.tsx'
import { TextInput } from './fields.tsx'
import { callAction, useWriteAction } from './settings-api.ts'
import { SettingRow } from '../ui/SettingRow.tsx'

const SIP_TRUNK = 'workspace.sipTrunk'
const loadSipTrunk = () => callAction<SipTrunkData>('sipTrunk.get')

/** Whether this server takes calls from a phone system (sipTrunk.get `available`); undefined while it loads. */
export function useSipTrunkAvailable(): boolean | undefined {
  return useQuery(SIP_TRUNK, loadSipTrunk).data?.available
}

/** The own phone system's state (sipTrunk.get), for the phone step's "Import your number" (onboarding/ImportNumber.tsx). */
export const useSipTrunk = () => useQuery(SIP_TRUNK, loadSipTrunk)

/** After an answer that may hold the password: the state without it goes into the cache, the password back to the caller. */
export function takeSipSecret(data: SipTrunkSecretData): string | null {
  const { password, ...status } = data
  setQueryData<SipTrunkData>(SIP_TRUNK, () => status)
  return password ?? null
}

/** Where the phone system sends the calls of `e164`: the whole address, as it is typed there. */
export function sipAddress(e164: string, trunk: Pick<SipTrunkData, 'host' | 'port' | 'transport'>): string {
  return `sip:${e164}@${trunk.host}:${trunk.port};transport=${trunk.transport}`
}

/**
 * The own phone system as a setting row under the carrier (how many numbers come through it, Connect or Details); and
 * its dialog. Not shown at all while none is connected and this server can't take such calls (sipTrunk.get).
 */
export function OwnPhoneSystemLine() {
  const t = useT()
  const count = useRows('phone_numbers').filter(n => n.carrier_account === 'sip').length
  const trunk = useQuery(count ? null : SIP_TRUNK, loadSipTrunk).data
  // Its page has its own address (`#workspace/phone/system`, LIN-957): a link opens it, Back closes it.
  const [open, show, hide] = useDialogPlace('workspace/phone/system')
  const setOpen = (on: boolean) => (on ? show() : hide())
  if (!count && !trunk?.available) return null
  return (
    <>
      <SettingRow
        title={t('settings.sip.line.title')}
        help={t('settings.sip.line.tip')}
        control={
          <>
            <span className="k-setrow-value">{t('settings.sip.line.count', { count })}</span>
            <Button size="sm" onClick={() => setOpen(true)}>
              {count ? t('settings.sip.line.details') : t('settings.sip.line.connect')}
            </Button>
          </>
        }
      />
      {open && <OwnPhoneSystemDialog onClose={() => setOpen(false)} />}
    </>
  )
}

const GUIDE_KEY = 'ld-sip-guide'
/** The phone system picked last on this device: the steps follow it. Not a setting of the workspace. */
const savedGuide = (): GuideId => {
  const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(GUIDE_KEY)
  return SYSTEMS.some(s => s.id === v) ? (v as GuideId) : 'other'
}

/**
 * The page, as Retell's "Connect via SIP trunking" (Tim's pick, LIN-960): adding a number (the phone system, the
 * number; Cancel, Back, "Connect number"), then the connected numbers in three numbered parts: the connection
 * details with the sign-in, the steps in the picked phone system, and the test that waits for a call. Putting calls
 * through is under Additional settings. Done is the end.
 */
function OwnPhoneSystemDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const query = useQuery(SIP_TRUNK, loadSipTrunk)
  const trunk = query.data ?? null
  const numbers = useRows('phone_numbers')
    .filter(n => n.carrier_account === 'sip')
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  const assistants = useAssistants()
  const write = useWriteAction()
  const country = useDefaultPhoneCountry()
  const [typed, setTyped] = useState('')
  const [assistantId, setAssistantId] = useState('')
  const [busy, setBusy] = useState<'connect' | 'password' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** The password of the answer that made it; gone when the page closes. */
  const [password, setPassword] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [guide, setGuideState] = useState<GuideId>(savedGuide)
  const setGuide = (g: GuideId) => {
    setGuideState(g)
    localStorage.setItem(GUIDE_KEY, g)
  }
  /** The trusted addresses open for a change; `fill`: what the field starts with. */
  const [editingTrust, setEditingTrust] = useState<string[] | null>(null)
  // Adding a number is its own step (Tim's review, 2026-12-04): Cancel, Back, "Connect number" as the black next
  // step; then the connected numbers with their setup and Done, the end. `auto`: adding while none is connected yet.
  const [step, setStep] = useState<'auto' | 'add' | 'numbers'>('auto')
  const adding = step === 'add' || (step === 'auto' && numbers.length === 0)
  useEffect(() => {
    if (step === 'add') document.getElementById('sip-number')?.focus()
  }, [step])

  const took = (data: SipTrunkSecretData) => {
    const { password: made, ...status } = data
    setQueryData<SipTrunkData>(SIP_TRUNK, () => status)
    if (made) setPassword(made)
    // Whether the call service has the change is known only after it is written: asked again now.
    void query.reload()
  }
  async function connect(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!/^\+[1-9]\d{6,14}$/.test(typed)) return setProblem(t('settings.sip.add.invalid'))
    setProblem(null)
    setBusy('connect')
    try {
      took(
        await write<SipTrunkSecretData>('sipTrunk.connectNumber', {
          e164: typed,
          ...(assistantId ? { assistantId } : {}),
        }),
      )
      setTyped('')
      setStep('numbers')
      // A provider that cannot sign in: its addresses are the next thing to set.
      const system = SYSTEMS.find(s => s.id === guide)
      if (system?.signIn === 'addresses') setEditingTrust(presetOf(guide, trunk) ?? [])
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }
  async function newPassword() {
    if (busy) return
    if (!confirming) return setConfirming(true)
    setConfirming(false)
    setProblem(null)
    setBusy('password')
    try {
      took(await callAction<SipTrunkSecretData>('sipTrunk.newPassword'))
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const connected = !!trunk?.available && numbers.length > 0 && !!trunk.username
  const footer = !trunk?.available ? (
    <Button variant="ghost" onClick={onClose}>
      {t('common.action.close')}
    </Button>
  ) : adding ? (
    <>
      {numbers.length > 0 && (
        <Button variant="ghost" className="k-dialog-foot-start" icon="left" onClick={() => setStep('numbers')}>
          {t('common.action.back')}
        </Button>
      )}
      <Button variant="ghost" onClick={onClose}>
        {t('common.action.cancel')}
      </Button>
      <Button variant="primary" type="submit" form="sip-add-form" busy={busy === 'connect'} disabled={!!busy || !typed}>
        {t('settings.sip.add.button')}
      </Button>
    </>
  ) : (
    <Button variant="primary" onClick={onClose}>
      {t('settings.phone.manage.done')}
    </Button>
  )

  let body: ReactNode = null
  if (trunk?.available && adding)
    body = (
      <form id="sip-add-form" onSubmit={e => void connect(e)} className="pn-sip-add">
        <SystemSelect guide={guide} onGuide={setGuide} />
        <FormField
          id="sip-number"
          label={t('settings.sip.add.label')}
          help={t('settings.sip.add.tip')}
          error={problem ?? undefined}
        >
          <PhoneInput
            id="sip-number"
            value={typed}
            onChange={setTyped}
            defaultCountry={country}
            invalid={!!problem}
            autoComplete="off"
          />
        </FormField>
        {assistants.length > 1 && (
          <FormField id="sip-who" label={t('settings.phone.manage.assistant')}>
            <div>
              <Select
                id="sip-who"
                value={assistantId || (assistants[0]?.id ?? '')}
                label={t('settings.phone.manage.assistant')}
                options={assistants.map(a => ({ value: a.id, label: a.name }))}
                onChange={setAssistantId}
              />
            </div>
          </FormField>
        )}
      </form>
    )
  else if (connected && trunk.username) {
    const system = SYSTEMS.find(s => s.id === guide)!
    const name = systemName(guide, t)
    body = (
      <>
        <Section n={1} title={t('settings.sip.section.values')}>
          <dl className="pn-sip-values" aria-label={t('settings.sip.values.label')}>
            {numbers.map(n => (
              <SipValue
                key={n.id}
                label={t('settings.sip.values.address', { number: formatNumber(n.e164) })}
                value={sipAddress(n.e164, trunk)}
              />
            ))}
            {trunk.trusted ? (
              <div className="pn-sip-row">
                <dt>{t('settings.sip.trust.from')}</dt>
                <dd>
                  <code className="pn-sip-value">{trunk.trusted.join(', ')}</code>
                  <Button size="sm" onClick={() => setEditingTrust(trunk.trusted)}>
                    {t('common.action.change')}
                  </Button>
                </dd>
              </div>
            ) : (
              <>
                <SipValue label={t('settings.sip.values.username')} value={trunk.username} />
                <div className="pn-sip-row">
                  <dt>{t('settings.sip.values.password')}</dt>
                  {password ? (
                    <dd>
                      <code className="pn-sip-value">{password}</code>
                      <CopyButton text={password} />
                    </dd>
                  ) : (
                    <dd>
                      <span className="pn-sip-hidden">{t('settings.sip.values.hidden')}</span>
                      <Button
                        size="sm"
                        variant={confirming ? 'danger' : undefined}
                        busy={busy === 'password'}
                        onClick={() => void newPassword()}
                      >
                        {confirming ? t('settings.sip.password.confirm') : t('settings.sip.password.new')}
                      </Button>
                    </dd>
                  )}
                </div>
              </>
            )}
          </dl>
          {!trunk.trusted && password && <Note tone="warning">{t('settings.sip.password.once')}</Note>}
          {confirming && (
            <p className="k-field-msg" role="alert">
              {t('settings.sip.password.warning')}
            </p>
          )}
          <SignIn trunk={trunk} guide={guide} editing={editingTrust} onEditing={setEditingTrust} />
        </Section>
        <Section n={2} title={t('settings.sip.section.guide', { system: name })}>
          <SystemSelect guide={guide} onGuide={setGuide} />
          {system.signIn === 'addresses' && !trunk.trusted && editingTrust === null && (
            <Note
              tone="warning"
              action={
                <Button size="sm" onClick={() => setEditingTrust(presetOf(guide, trunk) ?? [])}>
                  {t('settings.sip.trust.switch')}
                </Button>
              }
            >
              {t('settings.sip.trust.needed', { system: name })}
            </Note>
          )}
          {system.signIn === 'password' && trunk.trusted && (
            <Note tone="info">{t('settings.sip.trust.notNeeded', { system: name })}</Note>
          )}
          <GuideSteps guide={guide} trunk={trunk} username={trunk.username} number={numbers.at(-1)!.e164} />
        </Section>
        {system.signIn !== 'none' && (
          <Section n={3} title={t('settings.sip.section.test')}>
            <WaitForCall numbers={numbers.map(n => n.e164)} />
          </Section>
        )}
        <FoldOut summary={t('settings.sip.more')}>
          <PutThrough outbound={trunk.outbound} guide={guide} />
        </FoldOut>
        <div>
          <Button icon="plus" onClick={() => setStep('add')}>
            {t('settings.sip.add.another')}
          </Button>
        </div>
      </>
    )
  }

  return (
    <SubPage
      back={t('settings.workspace.nav.phone.label')}
      title={t('settings.sip.dialog.title')}
      description={t('settings.sip.dialog.description', { brand: brandName() })}
      size="md"
      onClose={onClose}
      footer={footer}
    >
      <Loading
        what={t('settings.sip.dialog.what')}
        loading={!trunk}
        error={query.error}
        onRetry={() => void query.reload()}
        skeleton={<SkeletonList rows={2} />}
      >
        {trunk && !trunk.available && <Note tone="warning">{t('settings.sip.unavailable')}</Note>}
        {trunk?.available && (
          <div className="pn-sip">
            {trunk.active === false && <Note tone="warning">{t('settings.sip.notActive')}</Note>}
            {body}
          </div>
        )}
      </Loading>
    </SubPage>
  )
}

/** The addresses Linedesk knows for a provider (Twilio, Telnyx), to fill in; null for the others. */
const presetOf = (guide: GuideId, trunk: SipTrunkData | null): string[] | null =>
  guide === 'twilio' || guide === 'telnyx' ? (trunk?.providerAddresses[guide] ?? null) : null

/**
 * How the phone system is known when it sends calls: by the user name and password, or, for a provider that cannot
 * sign in, by the addresses it sends from (sipTrunk.setTrusted). `editing`: the addresses open for a change.
 */
function SignIn({
  trunk,
  guide,
  editing,
  onEditing,
}: {
  trunk: SipTrunkData
  guide: GuideId
  editing: string[] | null
  onEditing: (addresses: string[] | null) => void
}) {
  const t = useT()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (editing) {
      setText(editing.join('\n'))
      setProblem(null)
    }
  }, [editing])

  async function send(addresses: string[] | null) {
    setProblem(null)
    setBusy(true)
    try {
      const saved = await callAction<SipTrunkData>('sipTrunk.setTrusted', { addresses })
      setQueryData<SipTrunkData>(SIP_TRUNK, () => saved)
      onEditing(null)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    const addresses = text
      .split(/[\s,;]+/)
      .map(a => a.trim())
      .filter(Boolean)
    if (!addresses.length) return setProblem(t('settings.sip.trust.empty'))
    void send(addresses)
  }

  if (!editing)
    return (
      <div className="pn-sip-signin">
        <span className="pn-sip-hidden">
          {trunk.trusted ? t('settings.sip.trust.onAddresses') : t('settings.sip.trust.onPassword')}
        </span>
        {trunk.trusted ? (
          <Button size="sm" variant="ghost" busy={busy} onClick={() => void send(null)}>
            {t('settings.sip.trust.usePassword')}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => onEditing(presetOf(guide, trunk) ?? [])}>
            {t('settings.sip.trust.useAddresses')}
          </Button>
        )}
      </div>
    )
  return (
    <form onSubmit={save} className="pn-sip-add pn-sip-transfer">
      <FormField
        id="sip-trusted"
        label={t('settings.sip.trust.label')}
        help={t('settings.sip.trust.tip')}
        error={problem ?? undefined}
      >
        <Textarea
          id="sip-trusted"
          value={text}
          rows={4}
          spellCheck={false}
          placeholder="54.172.60.0/30"
          invalid={!!problem}
          onChange={e => setText(e.target.value)}
        />
      </FormField>
      <div className="pn-sip-actions">
        {(['twilio', 'telnyx'] as const).map(p => (
          <Button key={p} size="sm" variant="ghost" onClick={() => setText(trunk.providerAddresses[p].join('\n'))}>
            {t('settings.sip.trust.fill', { system: SYSTEMS.find(s => s.id === p)!.name })}
          </Button>
        ))}
      </div>
      <div className="pn-sip-actions">
        <Button variant="ghost" onClick={() => onEditing(null)} disabled={busy}>
          {t('common.action.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={busy}>
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  )
}

/** A part of the page with a small heading; `n`: its number, when the parts are steps to do in order. */
function Section({ n, title, children }: { n?: number; title: string; children: ReactNode }) {
  return (
    <section className="pn-sip-section">
      <h3 className="pn-sip-section-title">
        {n && <span className="pn-sip-section-n">{n}</span>}
        {title}
      </h3>
      {children}
    </section>
  )
}

function SipValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="pn-sip-row">
      <dt>{label}</dt>
      <dd>
        <code className="pn-sip-value">{value}</code>
        <CopyButton text={value} />
      </dd>
    </div>
  )
}

const TRANSPORTS = ['udp', 'tcp', 'tls'] as const

/**
 * How the assistant puts a call through to a person from a number of the phone system: through that phone system,
 * with a host, user name and password the business made there. Without it the assistant takes a message.
 */
function PutThrough({ outbound, guide }: { outbound: SipOutboundData | null; guide: GuideId }) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [host, setHost] = useState(outbound?.host ?? '')
  const [transport, setTransport] = useState<SipOutboundData['transport']>(outbound?.transport ?? 'udp')
  const [username, setUsername] = useState(outbound?.username ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function send(next: object | null) {
    setProblem(null)
    setBusy(true)
    try {
      const saved = await callAction<SipTrunkData>('sipTrunk.setOutbound', { outbound: next })
      setQueryData<SipTrunkData>(SIP_TRUNK, () => saved)
      setEditing(false)
      setPassword('')
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    if (!host.trim() || !username.trim() || !password) return setProblem(t('settings.sip.transfer.incomplete'))
    void send({ host: host.trim(), transport, username: username.trim(), password })
  }

  if (!editing)
    return (
      <dl className="pn-sip-values">
        <div className="pn-sip-row">
          <dt>{t('settings.sip.transfer.title')}</dt>
          <dd>
            <span className="pn-sip-hidden">
              {outbound
                ? t('settings.sip.transfer.through', { host: outbound.host, username: outbound.username })
                : t('settings.sip.transfer.off')}
            </span>
            <Button size="sm" onClick={() => setEditing(true)} title={t('settings.sip.transfer.tip')}>
              {outbound ? t('common.action.change') : t('settings.sip.transfer.setUp')}
            </Button>
          </dd>
        </div>
        {outbound && <TestCall />}
      </dl>
    )
  return (
    <form onSubmit={save} className="pn-sip-add pn-sip-transfer">
      <Note tone="info">
        {guide === 'freepbx'
          ? t('settings.sip.guide.freepbx.transfer')
          : guide === 'threecx'
            ? t('settings.sip.guide.threecx.transfer', { brand: brandName() })
            : t('settings.sip.transfer.help')}
      </Note>
      <FormField id="sip-out-host" label={t('settings.sip.transfer.host')} help={t('settings.sip.transfer.hostTip')}>
        <TextInput id="sip-out-host" value={host} onChange={setHost} />
      </FormField>
      <FormField id="sip-out-transport" label={t('settings.sip.transfer.transport')}>
        <div>
          <Select
            id="sip-out-transport"
            value={transport}
            label={t('settings.sip.transfer.transport')}
            options={TRANSPORTS.map(value => ({ value, label: value.toUpperCase() }))}
            onChange={setTransport}
          />
        </div>
      </FormField>
      <FormField id="sip-out-user" label={t('settings.sip.values.username')}>
        <TextInput id="sip-out-user" value={username} onChange={setUsername} />
      </FormField>
      <FormField
        id="sip-out-password"
        label={t('settings.sip.values.password')}
        aside={outbound ? t('settings.sip.transfer.passwordAgain') : undefined}
        error={problem ?? undefined}
      >
        <SecretInput id="sip-out-password" value={password} onChange={setPassword} invalid={!!problem} />
      </FormField>
      <div className="pn-sip-actions">
        <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
          {t('common.action.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={busy}>
          {t('common.action.save')}
        </Button>
        {outbound && (
          <Button variant="ghost" className="pn-release" onClick={() => void send(null)} disabled={busy}>
            {t('settings.sip.transfer.remove')}
          </Button>
        )}
      </div>
    </form>
  )
}

/**
 * The phone systems and SIP providers with their own steps: fonio's list (https://fonio.info/de/phone-systems/
 * sip-numbers), LIN-960. `signIn`: how it is known when it sends calls; `addresses` for the ones that cannot answer
 * the password challenge (they send from fixed addresses), `none` for the ones that cannot send to a SIP trunk at
 * all. `checked`: set up for real and called through on our side (3CX 20, FreePBX 15, Asterisk 23, Yeastar
 * P-Series Cloud, Twilio Elastic SIP Trunking); the others follow the vendor's own docs (sources in LIN-960). Brand
 * names are not translated.
 */
export type GuideId =
  | 'other'
  | 'threecx'
  | 'freepbx'
  | 'asterisk'
  | 'yeastar'
  | 'starface'
  | 'swyx'
  | 'alcatel'
  | 'innovaphone'
  | 'easybell'
  | 'zadarma'
  | 'twilio'
  | 'telnyx'
  | 'peoplefone'
  | 'fritzbox'
  | 'teams'
type System = {
  id: GuideId
  name: string
  kind: 'pbx' | 'provider'
  signIn: 'password' | 'addresses' | 'none'
  /** The step keys, settings.sip.guide.<key>.<step>; `other`'s for the ones without their own. */
  steps: readonly string[]
  checked?: boolean
}
export const SYSTEMS: readonly System[] = [
  {
    id: 'threecx',
    name: '3CX',
    kind: 'pbx',
    signIn: 'password',
    steps: ['trunk', 'account', 'transport', 'rule', 'send'],
    checked: true,
  },
  {
    id: 'freepbx',
    name: 'FreePBX',
    kind: 'pbx',
    signIn: 'password',
    steps: ['transport', 'trunk', 'settings', 'route', 'send'],
    checked: true,
  },
  {
    id: 'asterisk',
    name: 'Asterisk',
    kind: 'pbx',
    signIn: 'password',
    steps: ['auth', 'endpoint', 'send'],
    checked: true,
  },
  { id: 'starface', name: 'STARFACE', kind: 'pbx', signIn: 'password', steps: ['line', 'account', 'send'] },
  { id: 'swyx', name: 'Swyx', kind: 'pbx', signIn: 'password', steps: ['group', 'trunk', 'send'] },
  {
    id: 'alcatel',
    name: 'Alcatel-Lucent OXO',
    kind: 'pbx',
    signIn: 'password',
    steps: ['gateway', 'account', 'format', 'send'],
  },
  { id: 'innovaphone', name: 'innovaphone', kind: 'pbx', signIn: 'password', steps: ['interface', 'account', 'send'] },
  {
    id: 'yeastar',
    name: 'Yeastar',
    kind: 'pbx',
    signIn: 'addresses',
    steps: ['trunk', 'route', 'send', 'trust'],
    checked: true,
  },
  { id: 'teams', name: 'Microsoft Teams', kind: 'pbx', signIn: 'none', steps: ['none'] },
  { id: 'fritzbox', name: 'FRITZ!Box', kind: 'pbx', signIn: 'none', steps: ['none'] },
  {
    id: 'twilio',
    name: 'Twilio',
    kind: 'provider',
    signIn: 'addresses',
    steps: ['trunk', 'origination', 'number', 'trust'],
    checked: true,
  },
  {
    id: 'telnyx',
    name: 'Telnyx',
    kind: 'provider',
    signIn: 'addresses',
    steps: ['connection', 'inbound', 'number', 'trust'],
  },
  { id: 'zadarma', name: 'Zadarma', kind: 'provider', signIn: 'addresses', steps: ['number', 'uri', 'trust'] },
  { id: 'easybell', name: 'easybell', kind: 'provider', signIn: 'addresses', steps: ['pbx', 'trunk', 'trust'] },
  {
    id: 'peoplefone',
    name: 'peoplefone',
    kind: 'provider',
    signIn: 'addresses',
    steps: ['order', 'settings', 'trust'],
  },
  { id: 'other', name: '', kind: 'pbx', signIn: 'password', steps: ['trunk', 'signIn', 'send', 'noTrunk'] },
]
const systemName = (id: GuideId, t: ReturnType<typeof useT>) =>
  SYSTEMS.find(s => s.id === id)?.name || t('settings.sip.guide.name.other')

/**
 * The order of the phone system list: "Other phone system" first, on its own, then the phone systems and the SIP
 * providers in two groups. "Other" is the preselected guide: last, the long list opened scrolled to its end, so the
 * phone systems the text names (3CX, FreePBX) were out of view and a cut-off group line sat at the top.
 */
export const systemOrder = (): readonly System[] => [
  ...SYSTEMS.filter(s => s.id === 'other'),
  ...SYSTEMS.filter(s => s.id !== 'other' && s.kind === 'pbx'),
  ...SYSTEMS.filter(s => s.kind === 'provider'),
]

/** The phone system as a select: "Other phone system" first, then phone systems and SIP providers in two groups. */
function SystemSelect({ guide, onGuide }: { guide: GuideId; onGuide: (guide: GuideId) => void }) {
  const t = useT()
  return (
    <FormField id="sip-guide" label={t('settings.sip.guide.label')} help={t('settings.sip.guide.tip')}>
      <div>
        <Select
          id="sip-guide"
          value={guide}
          label={t('settings.sip.guide.label')}
          options={systemOrder().map(s => ({
            value: s.id,
            label: systemName(s.id, t),
            group:
              s.id === 'other'
                ? undefined
                : s.kind === 'pbx'
                  ? t('settings.sip.guide.group.pbx')
                  : t('settings.sip.guide.group.provider'),
          }))}
          onChange={onGuide}
        />
      </div>
    </FormField>
  )
}

/** The phone system pick and its steps, for the phone step's "Import your number" (onboarding/ImportNumber.tsx). */
export function SetupGuide({
  guide,
  onGuide,
  trunk,
  username,
  number,
}: {
  guide: GuideId
  onGuide: (guide: GuideId) => void
  trunk: SipTrunkData
  username: string
  number: string
}) {
  return (
    <div className="pn-sip-section">
      <SystemSelect guide={guide} onGuide={onGuide} />
      <GuideSteps guide={guide} trunk={trunk} username={username} number={number} />
    </div>
  )
}

/** The steps in the picked phone system, with this workspace's values in them. */
function GuideSteps({
  guide,
  trunk,
  username,
  number,
}: {
  guide: GuideId
  trunk: SipTrunkData
  username: string
  number: string
}) {
  const t = useT()
  const system = SYSTEMS.find(s => s.id === guide)!
  const values = {
    host: trunk.host ?? '',
    port: trunk.port,
    // FreePBX names its transports in lower case (0.0.0.0-tcp); the others' screens in capitals.
    transport: guide === 'freepbx' ? trunk.transport : trunk.transport.toUpperCase(),
    lower: trunk.transport,
    username,
    number,
    plain: number.replace(/^\+/, ''),
    brand: brandName(),
    system: systemName(guide, t),
  }
  return (
    <ol className={cx('pn-sip-steps', system.signIn === 'none' && 'is-note')}>
      {system.steps.map(step => (
        // i18n-dynamic: settings.sip.guide.*
        <li key={step}>{t(`settings.sip.guide.${guide}.${step}` as MessageKey, values)}</li>
      ))}
    </ol>
  )
}

/** How long the test waits for a call to arrive. */
const WAIT_MS = 2 * 60_000

/**
 * Whether calls arrive: the last call to one of the numbers, and "Test connection", which waits for the next one (a
 * call from any phone to the number) and says when it is here. The calls come from this device's synced rows.
 */
function WaitForCall({ numbers }: { numbers: string[] }) {
  const t = useT()
  const format = useFormat()
  const calls = useRows('calls').filter(c => c.source === 'phone' && numbers.includes(c.to_number))
  const last = calls.sort((a, b) => b.started_at.localeCompare(a.started_at))[0]
  const [since, setSince] = useState<number | null>(null)
  const [late, setLate] = useState(false)
  // Synced times come as "2026-12-04 19:34:04+00", not as ISO strings: compared as times, not as text.
  const arrived = !!since && !!last && new Date(last.started_at).getTime() >= since
  useEffect(() => {
    if (!since || arrived) return
    const id = setTimeout(() => setLate(true), WAIT_MS)
    return () => clearTimeout(id)
  }, [since, arrived])
  const start = () => {
    setLate(false)
    // A few seconds back: the server's clock and this device's may differ a little.
    setSince(Date.now() - 5_000)
  }
  const waiting = !!since && !arrived && !late
  return (
    <div className="pn-sip-test">
      {waiting ? (
        <Note tone="info">
          <span className="pn-sip-wait">
            <Spinner />
            {t('settings.sip.wait.waiting', { number: formatNumber(numbers[0]!) })}
          </span>
        </Note>
      ) : arrived ? (
        <Note tone="success">{t('settings.sip.wait.ok')}</Note>
      ) : late ? (
        <Note tone="danger">{t('settings.sip.wait.none')}</Note>
      ) : (
        <p className="pn-sip-hint">
          {last
            ? t('settings.sip.arrivals.last', {
                when: format.date(new Date(last.started_at), { dateStyle: 'medium', timeStyle: 'short' }),
              })
            : t('settings.sip.wait.help')}
        </p>
      )}
      <div className="pn-sip-actions">
        {waiting ? (
          <Button onClick={() => setSince(null)}>{t('settings.sip.wait.stop')}</Button>
        ) : (
          <Button icon="phone" onClick={start}>
            {arrived || late ? t('settings.sip.wait.again') : t('settings.sip.wait.button')}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Rings one phone through the phone system, with the stored settings, and says what happened. */
function TestCall() {
  const t = useT()
  const country = useDefaultPhoneCountry()
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  async function call(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    if (!/^\+[1-9]\d{6,14}$/.test(to)) return setResult({ ok: false, text: t('settings.sip.add.invalid') })
    setResult(null)
    setBusy(true)
    try {
      const data = await callAction<SipTestCallData>('sipTrunk.testCall', { to })
      setResult(
        data.ok
          ? { ok: true, text: t('settings.sip.test.ok') }
          : // i18n-dynamic: settings.sip.test.*
            { ok: false, text: t(`settings.sip.test.${data.reason}`) },
      )
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <div className="pn-sip-row">
        <dd>
          <span className="pn-sip-hidden">{t('settings.sip.test.offer')}</span>
          <Button size="sm" onClick={() => setOpen(true)} title={t('settings.sip.test.tip')}>
            {t('settings.sip.test.open')}
          </Button>
        </dd>
      </div>
    )
  return (
    <form onSubmit={e => void call(e)} className="pn-sip-add pn-sip-transfer">
      <FormField id="sip-test-to" label={t('settings.sip.test.to')} help={t('settings.sip.test.toTip')}>
        <PhoneInput id="sip-test-to" value={to} onChange={setTo} defaultCountry={country} autoComplete="tel" />
      </FormField>
      {busy && <Note tone="info">{t('settings.sip.test.ringing')}</Note>}
      {result && <Note tone={result.ok ? 'success' : 'danger'}>{result.text}</Note>}
      <div className="pn-sip-actions">
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          {t('common.action.close')}
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={busy || !to}>
          {t('settings.sip.test.call')}
        </Button>
      </div>
    </form>
  )
}
