// Partner › Clients › Settings (white-label slices S3 and S7): a client's monthly usage limit, set by anyone on the
// partner team; raising or removing it is the partner's owner's. The limit is in dollars on the partner bill's ledger.
// The owner also switches the client to the partner's own AI keys (Partner › AI keys), shown once a key is connected.
// Whether the client's own owner and admins may change call quality: off by default (only the team changes it, and the
// client does not see it); the partner's owner turns it on, anyone on the team turns it off. A sub page of Partner ›
// Clients (`#partner/clients?client=<workspace id>`, LIN-957).
import {
  CLIENT_USAGE_LIMIT_MAX_USD,
  CLIENT_USAGE_LIMIT_MIN_USD,
  type PartnerClientRow,
  type PartnerKeysData,
} from '@linedesk/actions'
import { useFormat, useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { useQuery } from '../cachedQuery.ts'
import { callAction } from '../settings/settings-api.ts'
import { Switch } from '../ui/controls.tsx'
import { FormField, Input } from '../ui/form.tsx'
import { Button, cx, Note } from '../ui/kit.tsx'
import { SettingRow } from '../ui/SettingRow.tsx'
import { SubPage } from '../ui/SubPage.tsx'
import { barWidth, usageTone } from './clientModel.ts'
import { keysErrorText, PARTNER_KEYS_QUERY } from './PartnerKeys.tsx'

type Props = {
  partnerId: string
  client: PartnerClientRow
  /** The partner's owner: raising or removing the limit is theirs. */
  owner: boolean
  onClose: () => void
  /** After a change: the list as the server has it now, and a line for the toast. */
  onSaved: (message: string) => Promise<void> | void
}

/** The typed limit: null for an empty field (no limit), NaN for anything that is not an allowed amount. */
export function parseLimit(typed: string): number | null {
  const text = typed.trim().replace(/^\$/, '').replaceAll(',', '')
  if (!text) return null
  const value = Number(text)
  if (!Number.isFinite(value) || value < CLIENT_USAGE_LIMIT_MIN_USD || value > CLIENT_USAGE_LIMIT_MAX_USD)
    return Number.NaN
  return Math.round(value * 100) / 100
}

export function ClientSettingsDialog({ partnerId, client, owner, onClose, onSaved }: Props) {
  const t = useT()
  const format = useFormat()
  const [limit, setLimit] = useState(client.limitCents === null ? '' : String(client.limitCents / 100))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const parsed = parseLimit(limit)
  const invalid = Number.isNaN(parsed)
  const cents = invalid ? null : parsed === null ? null : Math.round(parsed * 100)
  const limitChanged = !invalid && cents !== client.limitCents
  // Raising or removing the limit is the partner's owner's; an admin may lower it or set one (review of #1113, L-1).
  const loosens = limitChanged && client.limitCents !== null && (cents === null || cents > client.limitCents)
  const ownerOnly = loosens && !owner
  const [ownKeys, setOwnKeys] = useState(client.ownKeys)
  const ownKeysChanged = ownKeys !== client.ownKeys
  const [clientQuality, setClientQuality] = useState(client.clientCallQuality)
  const clientQualityChanged = clientQuality !== client.clientCallQuality
  const changed = limitChanged || ownKeysChanged || clientQualityChanged

  async function save() {
    if (busy || invalid || ownerOnly || !changed) return
    setBusy(true)
    setProblem(null)
    try {
      const base = { partnerId, workspaceId: client.id }
      if (limitChanged) await callAction('partner.setClientUsageLimit', { ...base, limitUsd: parsed })
      if (ownKeysChanged) await callAction('partner.setClientOwnKeys', { ...base, on: ownKeys })
      if (clientQualityChanged) await callAction('partner.setClientCallQuality', { ...base, on: clientQuality })
      await onSaved(t('team.partner.clients.saved', { name: client.name }))
      onClose()
    } catch (err) {
      setProblem(keysErrorText(err))
      setBusy(false)
    }
  }

  return (
    <SubPage
      back={t('team.partner.clients.title')}
      title={t('team.partner.clients.settingsTitle', { name: client.name })}
      size="sm"
      onClose={busy ? () => {} : onClose}
      onSubmit={e => {
        e.preventDefault()
        void save()
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.action.cancel')}
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={invalid || ownerOnly || !changed}>
            {t('team.partner.clients.save')}
          </Button>
        </>
      }
    >
      <Used client={client} limitCents={invalid ? client.limitCents : cents} />
      <FormField
        id="partner-client-limit"
        label={t('team.partner.clients.limit.label')}
        help={owner ? t('team.partner.clients.limit.help') : t('team.partner.clients.limit.helpAdmin')}
        error={
          ownerOnly
            ? t('team.partner.clients.limit.ownerOnly')
            : invalid
              ? t('team.partner.clients.limit.invalid', {
                  min: format.currency(CLIENT_USAGE_LIMIT_MIN_USD, 'USD', { maximumFractionDigits: 0 }),
                  max: format.currency(CLIENT_USAGE_LIMIT_MAX_USD, 'USD', { maximumFractionDigits: 0 }),
                })
              : null
        }
      >
        <Input
          id="partner-client-limit"
          inputMode="decimal"
          start="$"
          value={limit}
          autoComplete="off"
          placeholder={t('team.partner.clients.noLimit')}
          onChange={e => setLimit(e.target.value)}
        />
      </FormField>
      <SettingRow
        title={t('team.partner.clients.callQuality.title')}
        description={
          owner || client.clientCallQuality
            ? t('team.partner.clients.callQuality.help')
            : t('team.partner.clients.callQuality.helpAdmin')
        }
        control={
          <Switch
            label={t('team.partner.clients.callQuality.title')}
            on={clientQuality}
            onChange={setClientQuality}
            disabled={!owner && !client.clientCallQuality}
          />
        }
      />
      {owner && client.billed && <OwnKeys partnerId={partnerId} client={client} on={ownKeys} onChange={setOwnKeys} />}
      {problem && (
        <Note tone="danger" role="alert">
          {problem}
        </Note>
      )}
    </SubPage>
  )
}

/**
 * What the client used this period from the partner bill, against the limit as typed (the saved one while the field
 * is not an amount): the partner sees "$21.17 of $25" before changing it.
 */
function Used({ client, limitCents }: { client: PartnerClientRow; limitCents: number | null }) {
  const t = useT()
  const format = useFormat()
  if (client.costCents === null) return null
  const percent = limitCents ? Math.round((client.costCents / limitCents) * 100) : null
  const tone = usageTone(percent)
  return (
    <div className="pc-used">
      <div className="pc-used-line">
        <span>{t('team.partner.clients.used')}</span>
        <span>
          <b>{format.currency(client.costCents / 100, 'USD')}</b>
          {limitCents !== null && (
            <span className="pc-of">
              {' '}
              {t('team.partner.clients.limitOf', {
                amount: format.currency(limitCents / 100, 'USD', { maximumFractionDigits: 2 }),
              })}
            </span>
          )}
        </span>
      </div>
      {percent !== null && (
        <span
          className={cx('pc-bar', tone && `is-${tone}`)}
          role="img"
          aria-label={t('team.partner.clients.limitShare', {
            share: format.number(percent / 100, { style: 'percent', maximumFractionDigits: 0 }),
          })}
        >
          <span style={{ width: `${barWidth(percent)}%` }} />
        </span>
      )}
    </div>
  )
}

/**
 * The client on the partner's own AI keys: offered once the partner connected a key (or the client is already on
 * them); what it takes for a call without a usage fee is said under the switch.
 */
function OwnKeys({
  partnerId,
  client,
  on,
  onChange,
}: {
  partnerId: string
  client: PartnerClientRow
  on: boolean
  onChange: (on: boolean) => void
}) {
  const t = useT()
  const keys = useQuery(PARTNER_KEYS_QUERY(partnerId), () =>
    callAction<PartnerKeysData>('partnerKeys.get', { partnerId }),
  ).data
  const anyKey = !!keys?.stages.some(s => s.provider)
  if (!anyKey && !client.ownKeys) return null
  const ready = !!keys && (keys.ready.threeStage || keys.ready.realtime)
  return (
    <SettingRow
      title={t('team.partner.clients.ownKeys.title')}
      description={
        !ready
          ? t('team.partner.clients.ownKeys.notReady')
          : client.ownCarrier
            ? t('team.partner.clients.ownKeys.help')
            : t('team.partner.clients.ownKeys.needsCarrier')
      }
      control={
        <Switch
          label={t('team.partner.clients.ownKeys.title')}
          on={on}
          onChange={onChange}
          disabled={!!keys?.disabled && !on}
        />
      }
    />
  )
}
