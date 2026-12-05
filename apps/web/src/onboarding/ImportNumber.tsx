// The phone step's "Import your number" (P1, LIN-958): the values the business types into its phone system or at its
// SIP provider, shown at once (where to send the calls, the user name, the password), as in the mock-up Janik picked.
// Continue connects the number (sipTrunk.connectNumber); the password then shows once, with the setup guide. Settings ›
// Own phone system keeps its own two steps (LIN-959).

import type { SipTrunkSecretData } from '@linedesk/actions'
import { useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { type GuideId, SetupGuide, sipAddress, takeSipSecret, useSipTrunk } from '../settings/OwnPhoneSystem.tsx'
import { callAction, useWriteAction } from '../settings/settings-api.ts'
import { useDefaultPhoneCountry } from '../phoneCountry.ts'
import { FormField } from '../ui/form.tsx'
import { Button, Note } from '../ui/kit.tsx'
import { PhoneInput } from '../ui/PhoneInput.tsx'
import { CopyButton } from './Frame.tsx'
import { e164Of, localPhone } from './NumberWays.tsx'

const E164 = /^\+[1-9]\d{6,14}$/

/** The state of the import: what Continue does, and the body that shows it. */
export function useImportNumber(businessPhone: string | null, connected: string | null, name: string) {
  const t = useT()
  const query = useSipTrunk()
  const trunk = query.data ?? null
  const write = useWriteAction()
  // The business phone of the first step until one is typed here (the settings may load after the first render).
  const [ownTyped, setTyped] = useState<string | null>(null)
  const typed = ownTyped ?? e164Of(businessPhone) ?? ''
  const [busy, setBusy] = useState(false)
  // "New password": the first click asks once (the old password stops working at once), the second replaces it.
  const [confirming, setConfirming] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** The password of the answer that made it; gone when the step closes. */
  const [password, setPassword] = useState<string | null>(null)
  const [guide, setGuide] = useState<GuideId>('other')
  const e164 = connected ?? typed

  async function connect() {
    if (busy || connected) return
    if (!E164.test(typed)) return setProblem(t('settings.sip.add.invalid'))
    setProblem(null)
    setBusy(true)
    try {
      const made = takeSipSecret(await write<SipTrunkSecretData>('sipTrunk.connectNumber', { e164: typed }))
      if (made) setPassword(made)
      void query.reload()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  /** The password was set earlier and is never shown again: a new one, shown once like the first (sipTrunk.newPassword). */
  async function newPassword() {
    if (renewing) return
    if (!confirming) return setConfirming(true)
    setConfirming(false)
    setProblem(null)
    setRenewing(true)
    try {
      const made = takeSipSecret(await callAction<SipTrunkSecretData>('sipTrunk.newPassword'))
      if (made) setPassword(made)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setRenewing(false)
    }
  }

  const shown = localPhone(e164)
  // A password set earlier (this number connected before a reload, or another number of the workspace): hidden, with
  // "New password" instead of a line that only says when it was set.
  const passwordSet = !password && !!trunk?.username
  const passwordLabel = t('settings.sip.values.password')
  const rows: { label: string; value: string | null; placeholder?: string; sip?: boolean }[] = trunk
    ? [
        {
          label: t('onboarding.phone.import.sendTo'),
          value: E164.test(e164) ? sipAddress(e164, trunk) : null,
          sip: true,
        },
        {
          label: t('settings.sip.values.username'),
          value: trunk.username,
          placeholder: t('onboarding.phone.import.afterConnect', { what: 'username' }),
        },
        {
          label: passwordLabel,
          value: password,
          placeholder: t('onboarding.phone.import.afterConnect', { what: 'password' }),
        },
      ]
    : []

  const body = (
    <div className="ob-import">
      {!e164Of(businessPhone) && !connected && (
        <FormField
          id="ob-import-number"
          label={t('onboarding.phone.way.picture.yourNumber')}
          error={problem ?? undefined}
        >
          <ImportNumberInput value={typed} onChange={setTyped} invalid={!!problem} />
        </FormField>
      )}
      <p className="ob-label">{t('onboarding.phone.import.head', { phone: shown ?? 'none' })}</p>
      <dl className="ob-sip-table" aria-label={t('settings.sip.values.label')}>
        {rows.map(r => (
          <div key={r.label} className="ob-sip-row">
            <dt>{r.label}</dt>
            <dd>
              {r.value ? (
                <code>{r.sip ? <SipUri uri={r.value} /> : r.value}</code>
              ) : r.label === passwordLabel && passwordSet ? (
                <span className="help">{t('settings.sip.values.hidden')}</span>
              ) : (
                <span className="help">{r.placeholder}</span>
              )}
            </dd>
            <span className="ob-sip-copy">
              {r.value ? (
                <CopyButton text={r.value} />
              ) : (
                r.label === passwordLabel &&
                passwordSet && (
                  <Button
                    size="sm"
                    variant={confirming ? 'danger' : 'secondary'}
                    busy={renewing}
                    onClick={() => void newPassword()}
                  >
                    {confirming ? t('settings.sip.password.confirm') : t('settings.sip.password.new')}
                  </Button>
                )
              )}
            </span>
          </div>
        ))}
      </dl>
      {confirming && (
        <p className="k-field-msg" role="alert">
          {t('settings.sip.password.warning')}
        </p>
      )}
      {password && <Note tone="warning">{t('settings.sip.password.once')}</Note>}
      {(e164Of(businessPhone) || connected) && problem && <Note tone="danger">{problem}</Note>}
      <p className="help">{t('onboarding.phone.import.help', { name })}</p>
      {connected && trunk?.username && (
        <SetupGuide guide={guide} onGuide={setGuide} trunk={trunk} username={trunk.username} number={connected} />
      )}
    </div>
  )
  return { body, connect, busy, canConnect: E164.test(typed) }
}

/**
 * A SIP address that wraps only where it reads well: after the user part (before the @) and before its parameters
 * (`;transport=…`), never inside a word. Copy takes the address as one piece.
 */
export function SipUri({ uri }: { uri: string }) {
  const parts = uri.split(/(?=[@;])/)
  return (
    <>
      {parts.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string, in order
        <span key={i}>
          {i > 0 && <wbr />}
          {part}
        </span>
      ))}
    </>
  )
}

function ImportNumberInput({
  value,
  onChange,
  invalid,
}: {
  value: string
  onChange: (value: string) => void
  invalid: boolean
}) {
  const country = useDefaultPhoneCountry()
  return (
    <PhoneInput
      id="ob-import-number"
      value={value}
      onChange={onChange}
      defaultCountry={country}
      invalid={invalid}
      autoComplete="off"
    />
  )
}
