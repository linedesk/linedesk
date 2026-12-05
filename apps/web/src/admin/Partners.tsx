// Server admin › Partners (docs/white-label.md): every white-label partner on the install, with its owner, team and
// client workspaces, in the list of Workspaces and Users. A server admin creates a partner (New partner in the page's
// header; its owner is invited by email), approves it, and suspends it: a suspended partner's team leaves every client
// workspace at once until it is approved again. "Waiting for approval" (`#admin/partners/waiting`, the link in the
// new-partner email) lists only the partners still to approve, with their number on the chip. Under the list, the
// settings for all partners as lines (as on Features): the client workspace limit and the partner brands to review. A partner's own AI keys (S7) can be turned off here with a reason its owner is emailed: its
// calls then run on the install's keys and are billed until they are turned on again. A partner's own address (S5)
// is removed here at once with a reason its owner is emailed (no approval before: every new address is emailed to the
// instance admins, D3).
import type { AdminPartnerList, PartnerBrandReview } from '@linedesk/actions'
import { type MessageKey, msg } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '../cachedQuery.ts'
import { useSupportAccess } from '../supportAccess.ts'
import { useDialogFlag, useDialogValue } from '../shell/dialogAddress.ts'
import { Dialog, FormField, Input } from '../ui/form.tsx'
import { SubPage } from '../ui/SubPage.tsx'
import { Badge, Button } from '../ui/kit.tsx'
import { Loading, SkeletonRows } from '../ui/LoadStates.tsx'
import { AdminList, type Column, type ListKeys } from './AdminList.tsx'
import { type AdminAction, RowActions, useActionRunner } from './actions.tsx'
import { runAdmin } from './api.ts'
import { errorText, type Notify } from './notify.ts'
import { BRAND_REVIEWS, BrandDialog, loadBrandReviews } from './PartnerBrands.tsx'
import {
  brandsByPartner,
  offersKeysSwitch,
  PARTNER_STATUS_ORDER,
  waitingBrands,
  waitingCount,
  waitingPartners,
} from './partnersModel.ts'
import { day, EMPTY } from './parts.tsx'
import { FilterChips, FilterChip } from '../ui/FilterChips.tsx'

export const PARTNERS = 'admin.partners'
export const loadPartners = async () => (await runAdmin('partner.adminList', {})) as AdminPartnerList
type AdminPartner = AdminPartnerList['partners'][number]
type BrandOf = (partnerId: string) => PartnerBrandReview | undefined
type Translate = ReturnType<typeof useT>

/** The partner bill's status, in the words of Server admin › Billing. */
const BILL_STATUS: Record<NonNullable<AdminPartner['billStatus']>, MessageKey> = {
  pending_payment: msg('admin.bills.status.pendingPayment'),
  trialing: msg('admin.bills.status.trialing'),
  active: msg('admin.bills.status.active'),
  past_due: msg('admin.bills.status.pastDue'),
  suspended: msg('admin.bills.status.suspended'),
  canceled: msg('admin.bills.status.canceled'),
  comped: msg('admin.bills.status.comped'),
}

/**
 * What waits for an instance admin here: partners to approve or with a brand to review, one each (the view's number
 * and Overview › Needs you). Null until both have loaded.
 */
export function usePartnersWaiting(): number | null {
  const supportAccess = useSupportAccess()
  const partners = useQuery(supportAccess ? null : PARTNERS, loadPartners).data
  const brands = useQuery(supportAccess ? null : BRAND_REVIEWS, loadBrandReviews).data
  return partners && brands ? waitingCount(partners.partners, brands.brands) : null
}

/** The page's two views, as the chips of Workspaces: each a link to its own address, so Back, reload and the email's
 * link land on it. */
export function PartnerViews({ waiting, count }: { waiting: boolean; count: number }) {
  const t = useT()
  return (
    <FilterChips nav label={t('admin.partners.tabs')}>
      <FilterChip href="#admin/partners" current={!waiting}>
        {t('admin.partners.tabAll')}
      </FilterChip>
      <FilterChip href="#admin/partners/waiting" current={waiting} count={count || null}>
        {t('admin.partners.tabWaiting')}
      </FilterChip>
    </FilterChips>
  )
}

/** The Owner cell: their name over their email; without a name the email once; an invited owner's email. */
export function PartnerOwner({ partner: p }: { partner: Pick<AdminPartner, 'owner' | 'ownerInvitation'> }) {
  const t = useT()
  if (p.owner)
    return (
      <>
        <span>{p.owner.name || p.owner.email}</span>
        {p.owner.name && <span className="adm-sub">{p.owner.email}</span>}
      </>
    )
  if (p.ownerInvitation)
    return (
      <>
        <span>{p.ownerInvitation.email}</span>
        <span className="adm-sub">{t('admin.partners.ownerInvited')}</span>
      </>
    )
  return EMPTY
}

/**
 * The Status cell: approved, suspended or waiting, and whether its own AI keys are turned off. An approved partner whose
 * brand waits for review shows that instead of Approved (one badge says what waits).
 */
function PartnerStatus({ partner: p, brand }: { partner: AdminPartner; brand: PartnerBrandReview | undefined }) {
  const t = useT()
  const brandWaits = !!brand && waitingBrands([brand]).length > 0
  return (
    <span className="adm-partner-status">
      {p.status === 'approved' ? (
        brandWaits ? (
          <Badge tone="info">{t('admin.partners.brandWaiting')}</Badge>
        ) : (
          <Badge tone="ok">{t('admin.partners.statusApproved')}</Badge>
        )
      ) : p.status === 'suspended' ? (
        <Badge tone="danger">{t('admin.partners.statusSuspended')}</Badge>
      ) : (
        <Badge tone="outline">{t('admin.partners.statusPending')}</Badge>
      )}
      {brandWaits && p.status !== 'approved' && <Badge tone="info">{t('admin.partners.brandWaiting')}</Badge>}
      {p.ownKeysDisabled && (
        <Badge tone="danger" title={p.ownKeysDisabled.reason}>
          {t('admin.partners.keysOff')}
        </Badge>
      )}
    </span>
  )
}

const ownerText = (p: AdminPartner) => p.owner?.name || p.owner?.email || p.ownerInvitation?.email || ''

const partnerColumns = (t: Translate, brandOf: BrandOf): Column<AdminPartner>[] => [
  {
    key: 'name',
    label: t('admin.partners.column.partner'),
    sort: p => p.name,
    render: p => (
      <span className="adm-who">
        <span className="adm-strong">{p.name}</span>
        <span className="adm-sub">{t('admin.partners.since', { day: day(p.createdAt), count: p.members })}</span>
        {p.domain && (
          <span className="adm-sub">
            {p.domain.hostname} ·{' '}
            {p.domain.status === 'active'
              ? t('admin.partners.domainLive')
              : p.domain.status === 'failed'
                ? t('admin.partners.domainFailed')
                : t('admin.partners.domainPending')}
          </span>
        )}
        {p.sender && (
          <span className="adm-sub" title={p.sender.address}>
            {p.sender.status === 'verified' ? t('admin.partners.senderBadge') : t('admin.partners.senderPending')}
          </span>
        )}
      </span>
    ),
  },
  {
    key: 'owner',
    label: t('admin.partners.owner'),
    sort: ownerText,
    render: p => (
      <span className="adm-who">
        <PartnerOwner partner={p} />
      </span>
    ),
  },
  {
    key: 'bill',
    label: t('admin.partners.bill'),
    wide: true,
    sort: p => (p.billStatus ? t(BILL_STATUS[p.billStatus]) : null),
    render: p => (p.billStatus ? t(BILL_STATUS[p.billStatus]) : t('admin.partners.noBill')),
  },
  {
    key: 'clients',
    label: t('admin.partners.column.clients'),
    numeric: true,
    firstDir: 'desc',
    sort: p => p.clients,
    render: p => p.clients,
  },
  {
    key: 'status',
    label: t('admin.partners.column.status'),
    sort: p => PARTNER_STATUS_ORDER[p.status],
    render: p => <PartnerStatus partner={p} brand={brandOf(p.id)} />,
  },
]

/**
 * A partner row's actions: its brand (first while it waits for review), approve (or reinstate) or suspend, its own AI
 * keys, its own address and sender.
 */
function partnerActions(
  p: AdminPartner,
  t: Translate,
  reload: () => Promise<void>,
  brand: PartnerBrandReview | undefined,
  /** Opens the partner's brand on its sub page (`?brand=<partner id>`). */
  showBrand: (partnerId: string) => void,
): AdminAction[] {
  const run = (action: 'partner.approve' | 'partner.suspend') => async () => {
    await runAdmin(action, { partnerId: p.id })
    await reload()
  }
  const actions: AdminAction[] = [
    p.status === 'approved'
      ? {
          id: 'suspend',
          label: t('admin.partners.suspend'),
          icon: 'ban',
          tip: t('admin.partners.suspendTip', { name: p.name }),
          run: run('partner.suspend'),
          done: t('admin.partners.suspendedToast', { name: p.name }),
        }
      : {
          id: 'approve',
          label: p.status === 'suspended' ? t('admin.partners.reinstate') : t('admin.partners.approve'),
          icon: p.status === 'suspended' ? 'restart' : 'check',
          tip: t('admin.partners.approveTip', { name: p.name }),
          run: run('partner.approve'),
          done: t('admin.partners.approved', { name: p.name }),
        },
  ]
  if (brand) {
    const toReview = waitingBrands([brand]).length > 0
    const review: AdminAction = {
      id: 'brand',
      label: toReview ? t('admin.partners.brandReview') : t('admin.partners.brandShow'),
      icon: 'eye',
      tip: t('admin.partners.brandTip', { name: p.name }),
      run: async () => showBrand(p.id),
    }
    if (toReview) actions.unshift(review)
    else actions.push(review)
  }
  if (offersKeysSwitch(p))
    actions.push(
      p.ownKeysDisabled
        ? {
            id: 'keys-on',
            label: t('admin.partners.keysOn'),
            icon: 'plug',
            tip: t('admin.partners.keysOnTip', { name: p.name }),
            run: async () => {
              await runAdmin('partnerKeys.adminEnable', { partnerId: p.id })
              await reload()
            },
            done: t('admin.partners.keysOnToast', { name: p.name }),
          }
        : {
            id: 'keys-off',
            label: t('admin.partners.keysOffButton'),
            icon: 'plug',
            tip: t('admin.partners.keysOffTip', { name: p.name }),
            run: async () => {},
            dialog: (close, notify) => (
              <KeysOffDialog
                partner={p}
                onClose={close}
                onDone={async () => {
                  notify(t('admin.partners.keysOffToast', { name: p.name }))
                  close()
                  await reload()
                }}
              />
            ),
          },
    )
  if (p.domain)
    actions.push({
      id: 'domain',
      label: t('admin.partners.domainRemove'),
      icon: 'globe',
      tip: t('admin.partners.domainRemoveTip', { partner: p.name }),
      confirm: {
        text: t('admin.partners.domainRemoveText', { partner: p.name, hostname: p.domain.hostname }),
        action: t('admin.partners.domainRemoveAction'),
        variant: 'danger',
        reason: { label: t('admin.partners.domainRemoveReason'), placeholder: '', min: 3, max: 300 },
      },
      run: async (_option, reason) => {
        await runAdmin('partnerDomain.adminRemove', { partnerId: p.id, reason: reason ?? '' })
        await reload()
      },
      done: t('admin.partners.domainRemoveToast'),
    })
  if (p.sender)
    actions.push({
      id: 'sender',
      label: t('admin.partners.senderRemove'),
      icon: 'mail',
      tip: t('admin.partners.senderRemoveTip', { partner: p.name }),
      confirm: {
        text: t('admin.partners.senderRemoveText', { partner: p.name, address: p.sender.address }),
        action: t('admin.partners.senderRemoveAction'),
        variant: 'danger',
        reason: { label: t('admin.partners.senderRemoveReason'), placeholder: '', min: 3, max: 300 },
      },
      run: async (_option, reason) => {
        await runAdmin('partnerSender.adminRemove', { partnerId: p.id, reason: reason ?? '' })
        await reload()
      },
      done: t('admin.partners.senderRemoveToast'),
    })
  return actions
}

type Props = {
  notify: Notify
  waiting?: boolean
  keysRef: { current: ListKeys | null }
  /** The page header's slot for its buttons (AdminMode): New partner goes there. */
  headActions: HTMLElement | null
}

export function Partners({ notify, waiting = false, keysRef, headActions }: Props) {
  const t = useT()
  const supportAccess = useSupportAccess()
  const query = useQuery(supportAccess ? null : PARTNERS, loadPartners)
  // New partner and a partner's brand open as sub pages with an address (LIN-957): `#admin/partners?new`,
  // `#admin/partners?brand=<partner id>`; Back and Esc return to the list.
  const [creating, showCreating, hideCreating] = useDialogFlag('new')
  const [brandId, showBrand, hideBrand] = useDialogValue('brand')
  const runner = useActionRunner(notify)
  const brandsQuery = useQuery(supportAccess ? null : BRAND_REVIEWS, loadBrandReviews)
  const brandOf = useMemo(() => {
    const byPartner = brandsByPartner(brandsQuery.data?.brands ?? [])
    return (partnerId: string) => byPartner.get(partnerId)
  }, [brandsQuery.data])
  const columns = useMemo(() => partnerColumns(t, brandOf), [t, brandOf])
  const shownBrand = brandId ? brandOf(brandId) : undefined
  const all = query.data?.partners ?? []
  const pending = waitingPartners(all, brandsQuery.data?.brands ?? [])
  const shown = waiting ? pending : all
  const reload = async () => {
    await query.reload()
  }
  const reloadBrands = async () => {
    await brandsQuery.reload()
  }

  return (
    <>
      {headActions &&
        createPortal(
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            disabled={supportAccess}
            title={t('admin.partners.newTip')}
            onClick={showCreating}
          >
            {t('admin.partners.newTitle')}
          </Button>,
          headActions,
        )}
      <PartnerViews waiting={waiting} count={pending.length} />
      {(query.data && (brandsQuery.data || brandsQuery.error)) || supportAccess ? (
        <AdminList
          rows={shown}
          rowId={p => p.id}
          columns={columns}
          initialSort={{ key: 'name', dir: 'asc' }}
          className="adm-partner-list"
          searchText={p =>
            [p.name, p.owner?.name, p.owner?.email, p.ownerInvitation?.email, p.domain?.hostname].join(' ')
          }
          searchLabel={t('admin.partners.search')}
          label={t('admin.sections.partners.label')}
          keysRef={keysRef}
          empty={waiting ? t('admin.partners.noneWaiting') : t('admin.partners.empty')}
          rowActions={p =>
            supportAccess ? null : (
              <RowActions actions={partnerActions(p, t, reload, brandOf(p.id), showBrand)} onPick={runner.pick} />
            )
          }
        />
      ) : (
        <div className="k-card adm-listcard">
          <Loading
            what={t('admin.sections.partners.label')}
            loading
            error={query.error}
            onRetry={() => void query.reload()}
            skeleton={<SkeletonRows rows={3} columns={5} className="adm-sk-rows" />}
          />
        </div>
      )}
      {runner.dialog}
      {creating && !supportAccess && <NewPartnerDialog notify={notify} onClose={hideCreating} reload={reload} />}
      {shownBrand && (
        <BrandDialog
          key={shownBrand.partnerId}
          brand={shownBrand}
          onClose={hideBrand}
          onDone={async text => {
            notify(text)
            hideBrand()
            await reloadBrands()
          }}
        />
      )}
    </>
  )
}

/** New partner (a sub page): its name and its owner's email; the owner is invited and the partner waits for approval. */
function NewPartnerDialog({
  notify,
  onClose,
  reload,
}: {
  notify: Notify
  onClose: () => void
  reload: () => Promise<void>
}) {
  const t = useT()
  const [name, setName] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const ready = !!name.trim() && !!ownerEmail.trim()

  async function create() {
    if (!ready || busy) return
    setBusy(true)
    setProblem(null)
    try {
      await runAdmin('partner.create', { name: name.trim(), ownerEmail: ownerEmail.trim() })
      // The list shows it before the dialog closes.
      await reload()
      notify(t('admin.partners.created', { name: name.trim(), email: ownerEmail.trim() }))
      onClose()
    } catch (err) {
      setProblem(errorText(err))
      setBusy(false)
    }
  }

  return (
    <SubPage
      back={t('admin.sections.partners.label')}
      title={t('admin.partners.newTitle')}
      description={t('admin.partners.newDescription')}
      size="sm"
      onClose={busy ? () => {} : onClose}
      onSubmit={e => {
        e.preventDefault()
        void create()
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.action.cancel')}
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!ready}>
            {t('admin.partners.create')}
          </Button>
        </>
      }
    >
      <FormField id="adm-partner-name" label={t('admin.partners.name')}>
        <Input id="adm-partner-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} />
      </FormField>
      <FormField id="adm-partner-owner" label={t('admin.partners.ownerEmail')} error={problem}>
        <Input
          id="adm-partner-owner"
          type="email"
          autoComplete="off"
          value={ownerEmail}
          onChange={e => setOwnerEmail(e.target.value)}
        />
      </FormField>
    </SubPage>
  )
}

/** Turning a partner's own AI keys off: the reason goes to its owner by email. */
function KeysOffDialog({
  partner,
  onClose,
  onDone,
}: {
  partner: AdminPartner
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const t = useT()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function submit() {
    if (busy || reason.trim().length < 3) return
    setBusy(true)
    setProblem(null)
    try {
      await runAdmin('partnerKeys.adminDisable', { partnerId: partner.id, reason: reason.trim() })
      await onDone()
    } catch (err) {
      setProblem(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('admin.partners.keysOffTitle', { name: partner.name })}
      description={t('admin.partners.keysOffDescription')}
      size="sm"
      onClose={busy ? () => {} : onClose}
      onSubmit={e => {
        e.preventDefault()
        void submit()
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.action.cancel')}
          </Button>
          <Button type="submit" variant="danger" busy={busy} disabled={reason.trim().length < 3}>
            {t('admin.partners.keysOffButton')}
          </Button>
        </>
      }
    >
      <FormField id="adm-keys-off-reason" label={t('admin.partners.keysOffReason')} error={problem}>
        <Input
          id="adm-keys-off-reason"
          value={reason}
          maxLength={300}
          autoComplete="off"
          onChange={e => setReason(e.target.value)}
        />
      </FormField>
    </Dialog>
  )
}
