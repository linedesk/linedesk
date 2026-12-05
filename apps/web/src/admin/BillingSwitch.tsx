// Server admin › Billing: the install's billing switch, a line on Billing's own page (Stripe's keys are under Providers).
// Billing runs only when Stripe has both keys and this switch is on (off by default), so a self-hosted install with
// keys stored still bills nobody. A dev install (LINEDESK_MODE=dev) refuses live keys; the line under the switch
// says which mode the stored key is in, or that billing is paused because the ledger's database guards are not intact.
import type { BillingEnabledData } from '@linedesk/actions'
import { type MessageKey, msg } from '@linedesk/i18n'
import { T, useT } from '@linedesk/i18n/react'
import { useEffect, useState } from 'react'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { useSupportAccess } from '../supportAccess.ts'
import { adminLink } from '../ui/AppLink.tsx'
import { Switch } from '../ui/controls.tsx'
import { LearnMore } from '../ui/form.tsx'
import { Loading, Skeleton } from '../ui/LoadStates.tsx'
import { SettingRow } from '../ui/SettingRow.tsx'
import { type AdminData, runAdmin } from './api.ts'

const BILLING = 'admin.billingEnabled'
const load = async () => (await runAdmin('billingEnabled.get', {})) as BillingEnabledData

/** The line under the switch: what is missing, or which mode the key is in (not connected: `ConnectLine`). */
function stateLine(data: BillingEnabledData): MessageKey {
  if (data.mode === 'live' && !data.liveAllowed) return msg('admin.billing.liveRefused')
  if (!data.guardsOk) return msg('admin.billing.guardsMissing')
  if (data.mode === 'live') return msg('admin.billing.liveMode')
  return msg('admin.billing.testMode')
}

/** `data`: the admin data, read again after a dialog saved or removed a key, so the state here is read again too. */
export function BillingSwitch({ data: admin }: { data: AdminData }) {
  const t = useT()
  // Server admin is not open during support access, and the server refuses billing to it: read-only, nothing loaded,
  // like every setting then (settings/readOnly.ts).
  const supportAccess = useSupportAccess()
  const query = useQuery(supportAccess ? null : BILLING, load)
  const [problem, setProblem] = useState<string | null>(null)
  const { reload } = query
  useEffect(() => {
    void admin
    if (!supportAccess) void reload()
  }, [admin, reload, supportAccess])
  const data = query.data
  const on = data?.on ?? false

  async function change(next: boolean) {
    if (!data || supportAccess) return
    setProblem(null)
    setQueryData<BillingEnabledData | undefined>(BILLING, { ...data, on: next })
    try {
      const saved = (await runAdmin('billingEnabled.set', { on: next })) as BillingEnabledData
      setQueryData<BillingEnabledData | undefined>(BILLING, saved)
    } catch (e) {
      setQueryData<BillingEnabledData | undefined>(BILLING, data)
      setProblem(e instanceof Error ? e.message : t('admin.billing.failed'))
    }
  }

  const blocked = !!data && (!data.connected || (data.mode === 'live' && !data.liveAllowed))
  // Not connected: nothing to switch yet; the line says where Stripe's keys go and its button goes there.
  if (data && !data.connected && !data.on && !supportAccess)
    return (
      <SettingRow
        title={t('admin.billing.switch')}
        description={<T k="admin.billing.connectFirst" values={{ link: adminLink('#admin/providers/billing') }} />}
        control={
          <a className="k-btn k-btn-secondary k-btn-sm" href="#admin/providers/billing">
            <span>{t('admin.bills.hub.connect')}</span>
          </a>
        }
      />
    )
  return (
    <SettingRow
      title={t('admin.billing.switch')}
      description={
        <>
          {supportAccess ? t('settings.readOnly.supportAccess') : data ? t(stateLine(data)) : t('admin.billing.help')}{' '}
          <LearnMore article="developers/bill-your-workspaces" />
        </>
      }
      note={
        problem && (
          <span className="k-field-msg" role="alert">
            {problem}
          </span>
        )
      }
      control={
        <Loading
          what={t('admin.billing.switch')}
          loading={!data && !supportAccess}
          error={query.error}
          onRetry={() => void query.reload()}
          skeleton={<Skeleton width={34} height={20} className="sk-round" />}
        >
          <Switch
            on={on}
            onChange={v => void change(v)}
            label={t('admin.billing.switch')}
            // Turning it off always works; on needs usable keys.
            disabled={supportAccess || !data || (!on && blocked)}
          />
        </Loading>
      }
    />
  )
}
