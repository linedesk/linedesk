// Workspaces: a searchable list; a click opens the workspace with its facts and actions. Two more views of the same
// workspaces (LIN-747, the Onboarding and Usage sections before): the ones at risk, and usage by month.
import { useT } from '@linedesk/i18n/react'
import { type MessageKey, msg } from '@linedesk/i18n'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmt } from '../i18n/format.ts'
import { Card, FormField, Input, onSaveKey, SaveBar } from '../ui/form.tsx'
import { Badge, Button, Note } from '../ui/kit.tsx'
import { DetailActions, RowActions, signInAsOwnerAction, useActionRunner, workspaceActions } from './actions.tsx'
import { AdminList, type Column, type ListKeys } from './AdminList.tsx'
import { type AdminUser, type AdminWorkspace, runAdmin } from './api.ts'
import { WorkspaceMembersCard } from './Memberships.tsx'
import { formatMinutes, formatUsd, parseSpendingCap } from './model.ts'
import { errorText, type Notify } from './notify.ts'
import { day, EMPTY, when } from './parts.tsx'
import { formatNumber } from '../onboarding/flow.ts'
import { WORKSPACE_VIEWS, type WorkspaceView, workspaceViewOfHash, workspacesHref } from './route.ts'
import { NewWorkspaceDialog } from '../shell/NewWorkspace.tsx'
import { FilterChips, FilterChip } from '../ui/FilterChips.tsx'
import { Switch } from '../ui/controls.tsx'
import { SettingRow } from '../ui/SettingRow.tsx'

type Translate = ReturnType<typeof useT>

const workspaceColumns = (t: Translate): Column<AdminWorkspace>[] => [
  {
    key: 'name',
    label: t('admin.workspaces.column.workspace'),
    sort: w => w.name,
    render: w => (
      <span className="adm-strong">
        {w.name}
        {w.disabled_at && <Badge>{t('admin.workspaces.badge.disabled')}</Badge>}
      </span>
    ),
  },
  {
    key: 'numbers',
    label: t('admin.workspaces.column.number'),
    render: w => (
      <>
        {w.phone_numbers[0] ? formatNumber(w.phone_numbers[0]) : EMPTY}
        {w.phone_numbers.length > 1 && ` ${t('admin.workspaces.moreNumbers', { count: w.phone_numbers.length - 1 })}`}
      </>
    ),
  },
  {
    key: 'calls',
    label: t('admin.workspaces.column.calls30d'),
    numeric: true,
    firstDir: 'desc',
    sort: w => w.calls_30d,
    render: w => fmt().number(w.calls_30d),
  },
  {
    key: 'last',
    label: t('admin.workspaces.column.lastCall'),
    firstDir: 'desc',
    wide: true,
    sort: w => (w.last_call_at ? Date.parse(w.last_call_at) : null),
    render: w => when(w.last_call_at),
  },
]

type ListProps = {
  workspaces: AdminWorkspace[]
  onOpen: (id: string) => void
  keysRef: { current: ListKeys | null }
  notify: Notify
  reload: () => Promise<void>
  /** The workspaces the signed-in admin is a member of (a delete then counts them out of the other members). */
  viewerWorkspaces: ReadonlySet<string>
  /** The views of Workspaces, above the list. */
  views?: React.ReactNode
}

/**
 * Server admin › Workspaces › New workspace: a primary button in the page header (every view of Workspaces), opening
 * the app's one dialog, here with the owner by email offered as well.
 */
export function NewWorkspaceButton({
  notify,
  reload,
  headActions,
}: {
  notify: Notify
  reload: () => Promise<void>
  /** The page header's slot for its buttons (AdminMode). */
  headActions: HTMLElement | null
}) {
  const t = useT()
  const [shown, setShown] = useState(false)
  return (
    <>
      {headActions &&
        createPortal(
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            title={t('shell.newWorkspace.openTip')}
            onClick={() => setShown(true)}
          >
            {t('shell.newWorkspace.open')}
          </Button>,
          headActions,
        )}
      {shown && (
        <NewWorkspaceDialog
          ownerChoice
          onClose={() => setShown(false)}
          onCreatedForOwner={async text => {
            // The list shows it before the dialog closes.
            await reload()
            notify(text)
          }}
        />
      )}
    </>
  )
}

const VIEW_LABELS: Record<WorkspaceView, MessageKey> = {
  all: msg('admin.workspaces.view.all'),
  'at-risk': msg('admin.workspaces.view.atRisk'),
  usage: msg('admin.workspaces.view.usage'),
}

/** The view the address asks for (`#admin/workspaces?view=`); a pick replaces the address, so reload keeps it. */
export function useWorkspaceView() {
  const [view, setView] = useState(() => workspaceViewOfHash(window.location.hash))
  useEffect(() => {
    const onHash = () => setView(workspaceViewOfHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const choose = (next: WorkspaceView) => {
    setView(next)
    window.history.replaceState(window.history.state, '', workspacesHref(next))
  }
  return [view, choose] as const
}

/** The views of Workspaces, as the chips of Billing's bills: All, At risk, Usage by month. */
export function WorkspaceViews({ view, onPick }: { view: WorkspaceView; onPick: (view: WorkspaceView) => void }) {
  const t = useT()
  return (
    <FilterChips label={t('admin.workspaces.view.label')}>
      {WORKSPACE_VIEWS.map(value => (
        <FilterChip key={value} pressed={view === value} onClick={() => onPick(value)}>
          {t(VIEW_LABELS[value])}
        </FilterChip>
      ))}
    </FilterChips>
  )
}

export function WorkspacesList({ workspaces, onOpen, keysRef, notify, reload, viewerWorkspaces, views }: ListProps) {
  const runner = useActionRunner(notify)
  const t = useT()
  const columns = useMemo(() => workspaceColumns(t), [t])
  return (
    <>
      {views}
      <AdminList
        rows={workspaces}
        rowId={w => w.id}
        columns={columns}
        initialSort={{ key: 'name', dir: 'asc' }}
        className="adm-ws-list"
        searchText={w => `${w.name} ${w.phone_numbers.join(' ')}`}
        searchLabel={t('admin.workspaces.search')}
        label={t('admin.sections.workspaces.label')}
        onOpen={w => onOpen(w.id)}
        keysRef={keysRef}
        empty={t('admin.workspaces.empty')}
        rowActions={w => (
          <RowActions
            actions={workspaceActions(w, reload, { viewerIsMember: viewerWorkspaces.has(w.id) })}
            onPick={runner.pick}
          />
        )}
      />
      {runner.dialog}
    </>
  )
}

type DetailProps = {
  workspace: AdminWorkspace
  users: AdminUser[]
  notify: Notify
  reload: () => Promise<void>
  /** Back to the list, once the workspace is deleted. */
  onDeleted: () => void
  viewerWorkspaces: ReadonlySet<string>
  /** The signed-in admin: signing in as an owner who is you is refused. */
  currentUserId: string
  /** The page header's slot for its actions (AdminMode). */
  headActions: HTMLElement | null
}

export function WorkspaceDetail({
  workspace: w,
  users,
  notify,
  reload,
  onDeleted,
  viewerWorkspaces,
  currentUserId,
  headActions,
}: DetailProps) {
  const runner = useActionRunner(notify)
  const t = useT()
  const signInAsOwner = signInAsOwnerAction(w, users, currentUserId)
  return (
    <>
      <DetailActions
        actions={[
          ...(signInAsOwner ? [signInAsOwner] : []),
          ...workspaceActions(w, reload, { onDeleted, viewerIsMember: viewerWorkspaces.has(w.id) }),
        ]}
        onPick={runner.pick}
        slot={headActions}
      />
      <Card title={t('admin.workspaces.details')} className="adm-detail">
        <dl className="adm-facts">
          <Fact label={t('admin.workspaces.fact.status')}>
            {w.disabled_at
              ? t('admin.workspaces.fact.disabledAt', { when: when(w.disabled_at) })
              : t('admin.workspaces.fact.active')}
          </Fact>
          <Fact label={t('admin.workspaces.fact.phoneNumbers')}>
            {w.phone_numbers.length
              ? fmt().list(w.phone_numbers.map(formatNumber), { type: 'unit', style: 'short' })
              : t('admin.workspaces.fact.noNumbers')}
          </Fact>
          <Fact label={t('admin.workspaces.fact.calls30d')}>{fmt().number(w.calls_30d)}</Fact>
          <Fact label={t('admin.workspaces.fact.answeredMonth')}>{formatMinutes(w.minutes_this_month)}</Fact>
          <Fact label={t('admin.workspaces.fact.costMonth')}>{formatUsd(w.cost_this_month)}</Fact>
          <Fact label={t('admin.workspaces.fact.lastCall')}>{when(w.last_call_at)}</Fact>
          <Fact label={t('admin.workspaces.fact.partner')}>
            {w.partner_name ?? t('admin.workspaces.fact.noPartner')}
          </Fact>
          {w.on_bill !== undefined && (
            <Fact label={t('admin.workspaces.fact.bill')}>
              {w.on_bill ? t('admin.workspaces.fact.onBill') : t('admin.workspaces.fact.noBill')}
            </Fact>
          )}
          <Fact label={t('admin.workspaces.fact.created')}>{day(w.created_at)}</Fact>
        </dl>
      </Card>
      <SpendingCapCard workspace={w} notify={notify} reload={reload} />
      <FeaturesCard
        key={`${w.id}:${w.outbound_calls_enabled}:${w.texts_enabled}`}
        workspace={w}
        notify={notify}
        reload={reload}
      />
      <WorkspaceMembersCard workspace={w} users={users} notify={notify} reload={reload} />
      {runner.dialog}
    </>
  )
}

/** The workspace's monthly spending cap: empty is no cap. Instance admins only (the whole admin area is). */
function SpendingCapCard({
  workspace: w,
  notify,
  reload,
}: {
  workspace: AdminWorkspace
  notify: Notify
  reload: () => Promise<void>
}) {
  const t = useT()
  const saved = w.spending_cap_usd === null ? '' : String(w.spending_cap_usd)
  const [text, setText] = useState(saved)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => setText(saved), [saved])
  const reached = w.spending_cap_usd !== null && w.cost_this_month >= w.spending_cap_usd
  async function save(e: FormEvent) {
    e.preventDefault()
    const parsed = parseSpendingCap(text)
    if ('problem' in parsed) return setProblem(parsed.problem)
    setProblem(null)
    setSaving(true)
    try {
      await runAdmin('workspace.setSpendingCap', { workspaceId: w.id, capUsd: parsed.capUsd })
      await reload()
      notify(
        parsed.capUsd === null
          ? t('admin.workspaces.cap.none', { name: w.name })
          : t('admin.workspaces.cap.set', { name: w.name, amount: formatUsd(parsed.capUsd) }),
      )
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card
      title={t('admin.workspaces.cap.title')}
      description={t('admin.workspaces.cap.description')}
      className="adm-detail"
    >
      <form onSubmit={save} onKeyDown={e => onSaveKey(e, text.trim() !== saved && !saving)} className="adm-cap-form">
        <FormField
          id="adm-spending-cap"
          label={t('admin.workspaces.cap.label')}
          aside={t('admin.workspaces.cap.aside')}
          error={problem}
        >
          <Input
            id="adm-spending-cap"
            inputMode="decimal"
            placeholder={t('admin.workspaces.cap.placeholder')}
            value={text}
            invalid={!!problem}
            onChange={e => setText(e.target.value)}
          />
        </FormField>
        <SaveBar
          dirty={text.trim() !== saved}
          saving={saving}
          onCancel={() => {
            setText(saved)
            setProblem(null)
          }}
        />
      </form>
      {reached && (
        <Note tone="danger" className="adm-cap-note">
          {t('admin.workspaces.cap.reached')}
        </Note>
      )}
    </Card>
  )
}

/** The features a server admin turns on per workspace: outbound calls (LIN-873) and text links (LIN-941). */
const FEATURES = [
  {
    action: 'workspace.setOutboundCalls',
    field: 'outbound_calls_enabled',
    label: msg('admin.workspaces.features.outboundCalls'),
    help: msg('admin.workspaces.features.outboundCallsHelp'),
  },
  {
    action: 'workspace.setTexts',
    field: 'texts_enabled',
    label: msg('admin.workspaces.features.texts'),
    help: msg('admin.workspaces.features.textsHelp'),
  },
] as const

function FeaturesCard({
  workspace: w,
  notify,
  reload,
}: {
  workspace: AdminWorkspace
  notify: Notify
  reload: () => Promise<void>
}) {
  const t = useT()
  // The switch moves at once; the list loads again behind it (a refusal puts it back, a new value renews the card).
  const [shown, setShown] = useState<Partial<Record<(typeof FEATURES)[number]['field'], boolean>>>({})
  async function change(feature: (typeof FEATURES)[number], on: boolean) {
    setShown(s => ({ ...s, [feature.field]: on }))
    try {
      await runAdmin(feature.action, { workspaceId: w.id, enabled: on })
      await reload()
      notify(
        t(on ? 'admin.workspaces.features.on' : 'admin.workspaces.features.off', {
          feature: t(feature.label),
          name: w.name,
        }),
      )
    } catch (err) {
      setShown(s => ({ ...s, [feature.field]: undefined }))
      notify(errorText(err))
    }
  }
  return (
    <Card
      title={t('admin.workspaces.features.title')}
      description={t('admin.workspaces.features.description')}
      className="adm-detail"
    >
      {FEATURES.map(feature => {
        const on = shown[feature.field] ?? w[feature.field] === true
        return (
          <SettingRow
            key={feature.field}
            title={t(feature.label)}
            description={t(feature.help)}
            control={
              <Switch
                on={on}
                onChange={next => void change(feature, next)}
                label={t(feature.label)}
                title={t(feature.label)}
              />
            }
          />
        )
      })}
    </Card>
  )
}

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
