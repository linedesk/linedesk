// Settings (#settings, G S): the one place every setting starts from, in three groups. Assistants: one row per
// assistant of the workspace (its number, whether it answers calls) and New assistant for who may create one.
// Workspace (its name beside the label): one row per page of Workspace settings. Your account (your email beside
// the label): one row per page of User settings. The pages are named, never the workspace or the person as a row of
// their own: an avatar there read as a profile, not as settings (LIN-858, mockup B). Danger zone stays in Workspace
// settings' own navigation. Server admin stays its own entry in the navigation.
import type { Assistant, PhoneNumber } from '@linedesk/db/types'
import { useT } from '@linedesk/i18n/react'
import { type ReactNode, useEffect, useState } from 'react'
import { auth } from '../auth.ts'
import { notAnsweringWhy } from '../inbox/goLive.ts'
import { usePresence } from '../shell/presence.ts'
import { pages } from '../shell/pages.tsx'
import { useAssistants, useRows, useRun } from '../store.tsx'
import { LineGroup } from '../ui/FeatureLine.tsx'
import { Card } from '../ui/form.tsx'
import type { IconName } from '../ui/icons.ts'
import { Icon } from '../ui/kit.tsx'
import { Loading, Skeleton, useLoadState } from '../ui/LoadStates.tsx'
import { SettingRow, SettingRows } from '../ui/SettingRow.tsx'
import { sectionHash } from '../ui/SettingsLayout.tsx'
import { StatusMark } from '../ui/StatusMark.tsx'
import { useAccountSections } from './account/index.tsx'
import { type AssistantCallState, assistantCallState, dialLine } from './phoneNumberModel.ts'
import { useWorkspaceSections } from './WorkspaceSettings.tsx'
import { usePhoneFormat } from '../workspaceLocale.ts'
import './settings-home.css'

/** The global keys that open the (first) assistant; shown in its row's tooltip, never as chips (rule 4). */
const ASSISTANT_KEYS = ['G', 'A']

type Props = {
  billing: boolean
  workspaceName: string
  isInstanceAdmin: boolean
  /** Owners and admins: New assistant (the same permission as the assistant switcher's New). */
  canEdit: boolean
  toast: (text: string) => void
}

export function SettingsHome({ billing, workspaceName, isInstanceAdmin, canEdit, toast }: Props) {
  const t = useT()
  const assistants = useAssistants()
  const loadState = useLoadState('assistants')
  return (
    <div className="page">
      <div className="page-in sh-page">
        <section className="sh-group" aria-labelledby="sh-assistants">
          <LineGroup as="h2">
            <span id="sh-assistants">{t('settings.home.group.assistants')}</span>
          </LineGroup>
          <Card className="sh-card">
            <SettingRows>
              <Loading
                what={t('settings.assistant.load')}
                loading={!assistants.length && loadState !== 'ready'}
                skeleton={<RowSkeleton />}
              >
                <AssistantRows assistants={assistants} isInstanceAdmin={isInstanceAdmin} />
              </Loading>
              {canEdit && <NewAssistantRow assistants={assistants} toast={toast} />}
            </SettingRows>
          </Card>
        </section>
        <WorkspaceGroup name={workspaceName} billing={billing} canEdit={canEdit} />
        <AccountGroup />
      </div>
    </div>
  )
}

/** The numbers an assistant answers: the ones that name it, and those naming none for the first (default) one. */
const numbersOf = (assistant: Assistant, isDefault: boolean, numbers: PhoneNumber[]) =>
  numbers.filter(n => n.assistant_id === assistant.id || (!n.assistant_id && isDefault))

function AssistantRows({ assistants, isInstanceAdmin }: { assistants: Assistant[]; isInstanceAdmin: boolean }) {
  const t = useT()
  const numbers = useRows('phone_numbers').sort((a, b) => a.created_at.localeCompare(b.created_at))
  if (!assistants.length)
    return (
      <Row
        href="#assistant"
        lead={<AssistantMark />}
        title={pages.assistant.title}
        tip={`${pages.assistant.title} (${ASSISTANT_KEYS.join(' ')})`}
      />
    )
  return assistants.map((a, i) => {
    const name = a.name.trim() || t('settings.assistant.name.fallback')
    return (
      <AssistantRow
        key={a.id}
        id={a.id}
        name={name}
        numbers={numbersOf(a, i === 0, numbers)}
        isInstanceAdmin={isInstanceAdmin}
        tip={i === 0 ? `${name} (${ASSISTANT_KEYS.join(' ')})` : undefined}
      />
    )
  })
}

/**
 * One assistant: the number customers dial and how (its first number), and its state: "Forwarding not checked" (a
 * link to that number on Phone numbers) while one of its forwarding numbers has no proof, else whether calls are
 * answered (LIN-852, mockup B).
 */
function AssistantRow({
  id,
  name,
  numbers,
  isInstanceAdmin,
  tip,
}: {
  id: string
  name: string
  numbers: PhoneNumber[]
  isInstanceAdmin: boolean
  tip?: string
}) {
  const t = useT()
  const format = usePhoneFormat()
  const presence = usePresence()
  const why = notAnsweringWhy(presence, name, isInstanceAdmin)
  const answering =
    presence.kind === 'answering'
      ? 'answering'
      : why
        ? why.reason === 'failing'
          ? 'failing'
          : 'notAnswering'
        : 'unknown'
  const state = assistantCallState(numbers, answering)
  return (
    <Row
      href={`#assistant/${id}/general`}
      lead={<AssistantMark />}
      title={name}
      line={numbers[0] ? dialLine(numbers[0], format) : undefined}
      status={<AnswerState state={state} />}
      statusHref={
        state.kind === 'unchecked'
          ? {
              href: `#assistant/${id}/phone/${state.numberId}`,
              tip: t('settings.home.assistant.forwardingUncheckedTip'),
            }
          : undefined
      }
      tip={tip}
    />
  )
}

/** Whether calls to the assistant reach it, as a quiet mark with its words; nothing while unknown. */
function AnswerState({ state }: { state: AssistantCallState }) {
  const t = useT()
  const [mark, words] =
    state.kind === 'noNumber'
      ? (['missing', t('settings.home.assistant.noNumber')] as const)
      : state.kind === 'unchecked'
        ? (['partly', t('settings.home.assistant.forwardingUnchecked')] as const)
        : state.kind === 'answering'
          ? (['works', t('settings.home.assistant.answering')] as const)
          : state.kind === 'cannotAnswer'
            ? state.failing
              ? (['failing', t('settings.home.assistant.cannotAnswer')] as const)
              : (['partly', t('settings.home.assistant.cannotAnswerYet')] as const)
            : [null, null]
  if (!mark) return null
  return (
    <>
      <StatusMark state={mark} label={words} />
      <span>{words}</span>
    </>
  )
}

/**
 * New assistant, as in the assistant switcher (AssistantHeader): creates one, and opens it as soon as it arrives by
 * sync.
 */
function NewAssistantRow({ assistants, toast }: { assistants: Assistant[]; toast: (text: string) => void }) {
  const t = useT()
  const run = useRun()
  const [awaiting, setAwaiting] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (!awaiting) return
    const added = assistants.find(a => !awaiting.has(a.id))
    if (!added) return
    setAwaiting(null)
    window.location.hash = `#assistant/${added.id}/general`
    toast(t('settings.assistantHeader.added', { name: added.name }))
  }, [assistants, awaiting, toast, t])
  return (
    <button
      type="button"
      className="sh-row sh-add"
      disabled={!!awaiting}
      onClick={() => {
        setAwaiting(new Set(assistants.map(a => a.id)))
        void run('assistant.create', {})
      }}
    >
      <SettingRow
        lead={
          <span className="sh-lead">
            <Icon name="plus" size={16} />
          </span>
        }
        title={t('settings.assistantHeader.new')}
      />
    </button>
  )
}

/** The icon of each settings page, as small line icons in front of its name. */
const PAGE_ICONS: Record<string, IconName> = {
  general: 'gear',
  team: 'users',
  phone: 'phone',
  billing: 'money',
  profile: 'user',
  security: 'shield',
  apiKeys: 'plug',
}

/** Workspace settings' pages, without Danger zone (it stays in the area's own navigation). */
function WorkspaceGroup({ name, billing, canEdit }: { name: string; billing: boolean; canEdit: boolean }) {
  const t = useT()
  const sections = useWorkspaceSections(canEdit, billing).filter(s => s.id !== 'danger')
  return (
    <PageGroup
      id="sh-workspace"
      label={t('settings.home.group.workspace')}
      context={name}
      page="workspace"
      sections={sections}
    />
  )
}

function AccountGroup() {
  const t = useT()
  const user = auth.useSession().data?.user
  const sections = useAccountSections(true)
  return (
    <PageGroup
      id="sh-account"
      label={t('settings.home.group.account')}
      context={user?.email}
      page="account"
      sections={sections}
    />
  )
}

/** A group of an area's pages: its label with a grey word of context beside it, then one row per page. */
function PageGroup({
  id,
  label,
  context,
  page,
  sections,
}: {
  id: string
  label: string
  context?: string
  page: string
  sections: readonly { id: string; label: string; description?: string }[]
}) {
  return (
    <section className="sh-group" aria-labelledby={id}>
      <LineGroup as="h2" id={id} after={context && <span className="sh-context">{context}</span>}>
        {label}
      </LineGroup>
      <Card className="sh-card">
        <SettingRows>
          {sections.map(s => (
            <Row
              key={s.id}
              compact
              href={sectionHash(page, s.id)}
              lead={<Icon name={PAGE_ICONS[s.id] ?? 'right'} size={16} />}
              title={s.label}
              tip={s.description}
            />
          ))}
        </SettingRows>
      </Card>
    </section>
  )
}

/** The assistant's mark: the waveform on the dark square, as in the navigation. */
function AssistantMark() {
  return (
    <span className="sh-mark" aria-hidden="true">
      <Icon name="waveform" size={16} />
    </span>
  )
}

/**
 * One row: a SettingRow (mark, title with a quiet detail, at most one grey line, the state at the right end) and the
 * chevron. All of it is one link to the area's page; SettingRow has no link of its own, so the row wraps it. A state
 * that opens another place (`statusHref`) can't sit inside that link: then the row's link lies over the whole row and
 * the state's own link above it.
 */
function Row({
  href,
  compact,
  lead,
  title,
  aside,
  line,
  status,
  statusHref,
  tip,
}: {
  href: string
  /** A page of an area: one line, the small icon without its square. */
  compact?: boolean
  lead: ReactNode
  title: string
  aside?: string
  line?: string
  status?: ReactNode
  statusHref?: { href: string; tip: string }
  tip?: string
}) {
  const row = (state: ReactNode) => (
    <>
      <SettingRow
        lead={<span className={compact ? 'sh-lead sh-lead-icon' : 'sh-lead'}>{lead}</span>}
        title={<span className="sh-title">{title}</span>}
        aside={aside}
        description={line}
        control={state}
      />
      <Icon name="right" size={16} className="sh-go" />
    </>
  )
  if (statusHref)
    return (
      <div className="sh-row sh-row-split">
        <a className="sh-cover" href={href} title={tip}>
          <span className="sr-only">{title}</span>
        </a>
        {row(
          <a className="sh-state sh-state-link" href={statusHref.href} title={statusHref.tip}>
            {status}
          </a>,
        )}
      </div>
    )
  return (
    <a className={compact ? 'sh-row sh-row-compact' : 'sh-row'} href={href} title={tip}>
      {row(status && <span className="sh-state">{status}</span>)}
    </a>
  )
}

/** An assistant's row while the assistants load: the same row with its mark, name and state as grey shapes. */
function RowSkeleton() {
  return (
    <div className="sh-row" aria-hidden="true">
      <div className="k-setrow has-lead">
        <span className="sh-lead">
          <Skeleton width={32} height={32} className="sh-mark-sk" />
        </span>
        <div className="k-setrow-text">
          <Skeleton shape="text" width={140} />
        </div>
        <div className="k-setrow-end">
          <Skeleton shape="text" width={110} />
        </div>
      </div>
      <span className="sh-go-sk" />
    </div>
  )
}
