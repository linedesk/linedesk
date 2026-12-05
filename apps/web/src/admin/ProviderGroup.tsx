// One provider group (provider-status.ts): its providers, each with Connect or Edit (the
// provider's dialog, ProviderDialog, is the one editor). Server admin › Providers shows every group but call audio (a
// status, under Server since LIN-693); the install
// walkthrough embeds the same panel one group per step, and the embedded panel never navigates away (design rule 14):
// it opens dialogs in place. Call audio is read-only: LiveKit (on the server or LiveKit Cloud) is set in .env.
// Status stays quiet: a working provider shows only its mark (the words are its tooltip), words only for a state that
// needs attention, and a group's heading shows a status only while the group has a problem (groupAttention).
// The heading reads like the Features area labels (small capitals), its status in normal case next to it (LIN-833).
// Help on demand: why the group is there sits behind the (?) at the end of the heading; only a problem is a visible line.
import {
  callAudioCloudGuide,
  callAudioGuide,
  callAudioStep,
  LIVEKIT_CLOUD_ALLOWLIST_URL,
  type GroupStatus,
  isMultiCategory,
  type ProviderCategory,
  type ProviderLine,
  type ProviderName,
  providerCategoryLabel,
  recommendedProviders,
  type StatusState,
  statusText,
  statusWord,
  type VoicePipeline,
} from '@linedesk/actions'
import { type MessageKey, msg } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { i18n } from '../i18n/index.tsx'
import { ExternalLink } from '../ui/AppLink.tsx'
import { LineGroup } from '../ui/FeatureLine.tsx'
import { HelpTip } from '../ui/form.tsx'
import { Button, cx } from '../ui/kit.tsx'
import { StatusMark } from '../ui/StatusMark.tsx'
import type { AdminData, AdminHealth } from './api.ts'
import { isConfigured, providerState } from './model.ts'
import { OneKey } from './OneKey.tsx'
import { ProviderError } from './ProviderError.tsx'
import { Logo, providerMeta } from './ProviderLogo.tsx'
import {
  answeringWayMark,
  answeringWays,
  defaultAnsweringWay,
  keepShown,
  listsOfGroup,
  pinnedOfList,
  visibleProviders,
  wayAfterKey,
  wayOfCategory,
} from './providerList.ts'
import { groupAttention, groupHelp, groupNote, groupProblem, rowStatus } from './providerStatus.ts'
import { FoldOut } from '../ui/FoldOut.tsx'

/** "Works", "Failing: Key rejected", "Partly works: voice missing", in red only when it fails. */
export function StatusWords({ status }: { status: { state: StatusState; detail: string | null } }) {
  return (
    <span className={cx('adm-status', status.state === 'failing' && 'adm-status-bad')}>
      {statusText(status, i18n())}
    </span>
  )
}

/** The two ways Answering works, as two tabs over its lists. */
const wayLabels: Record<VoicePipeline, MessageKey> = {
  realtime: msg('admin.providers.way.realtime'),
  three_stage: msg('admin.providers.way.threeStage'),
}
const wayTabId = (way: VoicePipeline) => `adm-way-tab-${way}`
const wayPanelId = 'adm-way-panel'

type WayTabsProps = {
  selected: VoicePipeline
  marks: Record<VoicePipeline, { works: boolean; inUse: boolean }>
  /** Only changes the view: which way answers is the "Which one answers calls" setting. */
  onSelect: (way: VoicePipeline) => void
}

/**
 * Answering's two ways as tabs (the inbox's tab style): a way that works shows its check, the one that answers calls
 * also an "In use" badge. Arrow keys, Home and End move between them.
 */
export function AnsweringWayTabs({ selected, marks, onSelect }: WayTabsProps) {
  const t = useT()
  return (
    <div className="ib-tabs adm-way-tabs" role="tablist" aria-label={t('admin.providers.way.tabsLabel')}>
      {answeringWays.map(way => (
        <button
          key={way}
          id={wayTabId(way)}
          type="button"
          role="tab"
          className="ib-tab"
          aria-selected={way === selected}
          aria-controls={wayPanelId}
          tabIndex={way === selected ? 0 : -1}
          onClick={() => onSelect(way)}
          onKeyDown={e => {
            const next = wayAfterKey(way, e.key)
            if (!next) return
            e.preventDefault()
            onSelect(next)
            e.currentTarget.parentElement?.querySelector<HTMLElement>(`#${wayTabId(next)}`)?.focus()
          }}
        >
          {t(wayLabels[way])}
          {marks[way].works && <StatusMark state="works" label={t('admin.providers.way.works')} />}
          {marks[way].inUse && <span className="k-badge adm-in-use">{t('admin.providers.way.inUse')}</span>}
        </button>
      ))}
    </div>
  )
}

/** Which lists are open ("Show more"), when the page holds it for every group ("Show all providers"). */
export type ListFolds = { isOpen: (key: string) => boolean; setOpen: (key: string, open: boolean) => void }

/** A list's own title: only in a group of several lists, and never the group's name again (Billing › Billing). */
const listTitle = (lists: number, label: string, groupLabel: string) =>
  lists > 1 && label !== groupLabel ? label : null

/** A group's section on the page: `#admin/providers/<group>` scrolls here. */
export const groupAnchor = (id: GroupStatus['id']) => `adm-group-${id}`

type Props = {
  group: GroupStatus
  data: AdminData
  lines: Record<ProviderName, ProviderLine>
  health: AdminHealth | null
  onOpen: (provider: ProviderName) => void
  /** One key stored for Answering. */
  onOneKey: () => Promise<void>
  /** In the install walkthrough: no heading of its own (the step has it). */
  embedded?: boolean
  /** Server admin › Providers: the page holds which lists are open. Left out: each list keeps its own. */
  folds?: ListFolds
}

export function ProviderGroup({ group, data, lines, health, onOpen, onOneKey, embedded, folds }: Props) {
  const t = useT()
  // LiveKit Cloud's egress cannot write to this server's disk: Local disk is not offered (the API refuses it too),
  // unless it is in use already, so its row says what is wrong.
  const noLocalDisk = !!health?.livekitCloud && data.activeProviders.recording?.provider !== 'file'
  const offered = (providers: ProviderName[]) => (noLocalDisk ? providers.filter(p => p !== 'file') : providers)
  // Answering shows one of its two ways at a time (tabs); the other groups all their lists.
  const [pickedWay, setPickedWay] = useState<VoicePipeline | null>(null)
  const answering = group.id === 'answering'
  const way = pickedWay ?? defaultAnsweringWay(group, data)
  const lists = listsOfGroup(group.id).filter(l => !answering || wayOfCategory(l.category) === way)
  // Call audio's rows (LiveKit, SIP) say what is wrong themselves: no second line above them.
  const note = group.id === 'call-audio' ? null : groupNote(group)
  const help = groupHelp(group, embedded)
  const detail = groupProblem(group)?.detail
  // Only a problem is said here; a group that works shows its marks on the providers in use.
  const attention = groupAttention(group)
  const status = attention && (
    <span className={cx('adm-provcat-note', attention === 'failing' && 'adm-status-bad')}>
      <StatusMark state={attention} /> {statusWord(attention, i18n())}
    </span>
  )
  return (
    <section id={groupAnchor(group.id)} className="adm-provcat" aria-label={group.label}>
      {!embedded && (
        <LineGroup as="h2" after={status} help={help || undefined}>
          {group.label}
        </LineGroup>
      )}
      {embedded && status && <p className="adm-group-status">{status}</p>}
      {note && (
        <p className="help adm-problem-line">
          {note}
          {detail && <HelpTip text={detail} />}
        </p>
      )}
      {group.id === 'answering' && group.state === 'missing' && (
        <div className="adm-onekey-card">
          <OneKey disabled={!data.canStoreKeys} onDone={onOneKey} />
        </div>
      )}
      {group.id === 'call-audio' && <CallAudio group={group} health={health} />}
      {group.id === 'recording' && health?.livekitCloud && (
        <p className="help">{t('admin.providers.recording.cloudNoDisk')}</p>
      )}
      {answering && (
        <AnsweringWayTabs
          selected={way}
          marks={{
            realtime: answeringWayMark('realtime', group, data, lines),
            three_stage: answeringWayMark('three_stage', group, data, lines),
          }}
          onSelect={setPickedWay}
        />
      )}
      <div
        className="adm-provlists"
        {...(answering ? { id: wayPanelId, role: 'tabpanel', 'aria-labelledby': wayTabId(way) } : {})}
      >
        {lists.map(({ key, category, providers }) => (
          <ProviderList
            key={key}
            title={listTitle(lists.length, providerCategoryLabel(category, i18n()), group.label)}
            category={category}
            providers={offered(providers)}
            data={data}
            lines={lines}
            onOpen={onOpen}
            open={folds?.isOpen(key)}
            onOpenChange={folds ? next => folds.setOpen(key, next) : undefined}
          />
        ))}
      </div>
    </section>
  )
}

/** The lists of Answering's "Three parts" tab: each says which provider is in use, also when it is the only one. */
const threeStageParts: ReadonlySet<ProviderCategory> = new Set(['stt', 'llm', 'tts'])

/**
 * Whether a list marks the provider in use with "In use": only where it is a choice (several set up, or recording,
 * off until picked), and always in the three parts of Answering, as their tab does. Never where several are used at
 * once.
 */
export function showsInUse(category: ProviderCategory, setUpCount: number): boolean {
  if (isMultiCategory(category)) return false
  return setUpCount > 1 || category === 'recording' || threeStageParts.has(category)
}

/** One category's providers, each with Connect or Edit. */
export function ProviderList({
  title,
  category,
  providers,
  data,
  lines,
  onOpen,
  open,
  onOpenChange,
}: {
  title: string | null
  category: ProviderCategory
  providers: ProviderName[]
  data: AdminData
  lines: Record<ProviderName, ProviderLine>
  onOpen: (provider: ProviderName) => void
  /** Held by the page (ListFolds); left out, the list keeps its own. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const t = useT()
  const active = data.activeProviders[category]?.provider ?? null
  const setUp = providers.filter(p => lines[p]?.state !== 'missing')
  const [ownExpanded, setOwnExpanded] = useState(false)
  const expanded = open ?? ownExpanded
  const setExpanded = onOpenChange ?? setOwnExpanded
  const keep = keepShown(data, lines)
  const list = visibleProviders(providers, { pinned: pinnedOfList(category, providers), keep, expanded })
  // "Recommended" helps to pick one: shown until a provider of the list is set up, then the marks say what is used.
  const picking = !providers.some(p => {
    const status = data.providers.find(s => s.provider === p)
    return !!status && isConfigured(status)
  })
  return (
    <>
      {title && <h3 className="adm-provsub">{title}</h3>}
      <ul className="adm-provlist">
        {list.shown.map(name => {
          const status = data.providers.find(p => p.provider === name)
          if (!status) return null
          const line = lines[name]
          const configured = isConfigured(status)
          const inUse = configured && showsInUse(category, setUp.length) && active === name
          const shown = line && rowStatus(line, { inUse, fromServer: providerState(status) === 'env' })
          return (
            <li key={name} className="adm-prov">
              <Logo mark={providerMeta[name].mark} size={28} />
              <span className="adm-prov-name">
                <b>{status.label}</b>
                {picking && recommendedProviders[category] === name && (
                  <span className="adm-recommended">{t('admin.providers.recommended')}</span>
                )}
                {configured && line && shown && (
                  <span className={cx('adm-tile-status', line.state === 'failing' && 'adm-status-bad')}>
                    <StatusMark state={line.state} label={shown.label} />
                    {shown.words}
                    {inUse && <span className="k-badge adm-in-use">{t('admin.providers.row.inUse')}</span>}
                  </span>
                )}
                {configured && line?.state === 'failing' && line.message && (
                  <ProviderError message={line.message} at={line.failedAt} />
                )}
              </span>
              <span className="adm-prov-actions">
                <Button
                  size="sm"
                  variant={configured ? 'ghost' : 'secondary'}
                  onClick={() => onOpen(name)}
                  title={
                    configured
                      ? t('admin.providers.editTip', { provider: status.label })
                      : t('admin.providers.connectTip', { provider: status.label })
                  }
                >
                  {configured ? t('admin.providers.edit') : t('admin.providers.connect')}
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      {list.foldable && (expanded || list.hidden > 0) && (
        <Button
          size="sm"
          variant="ghost"
          className="adm-provlist-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          title={
            expanded ? t('admin.providers.list.lessTip') : t('admin.providers.list.moreTip', { count: list.hidden })
          }
        >
          {expanded ? t('admin.providers.list.less') : t('admin.providers.list.more')}
        </Button>
      )}
    </>
  )
}

/**
 * LiveKit and SIP as the server reports them, whether the inbound trunk takes calls only from the carriers, and how to
 * set them up; nothing to edit here. On LiveKit Cloud the address list works only once LiveKit support enabled it.
 */
function CallAudio({ group, health }: { group: GroupStatus; health: AdminHealth | null }) {
  const t = useT()
  const cloud = health?.livekitCloud ?? false
  const allowlist = health?.sipAllowlist ?? null
  const trusted = health?.sipTrusted ?? null
  type Row = { label: string; status?: AdminHealth['sip']; notOk: StatusState; docs?: string }
  const rows: Row[] = [
    {
      label: t(cloud ? 'admin.providers.callAudio.cloud' : 'admin.providers.callAudio.livekit'),
      status: health?.livekit,
      notOk: 'missing',
    },
    { label: t('admin.providers.callAudio.sip'), status: health?.sip, notOk: 'missing' },
    // Open to any caller: calls work, but it needs action (exclamation mark), with the way to close it in the row.
    ...(allowlist
      ? [
          {
            label: t('admin.providers.callAudio.allowlist'),
            status: allowlist,
            notOk: 'partly' as const,
            docs: cloud ? LIVEKIT_CLOUD_ALLOWLIST_URL : undefined,
          },
        ]
      : []),
    // Workspaces' phone systems on trusted addresses take calls from anyone until the lists apply: the same fix.
    ...(trusted
      ? [
          {
            label: t('admin.providers.callAudio.trusted'),
            status: trusted,
            notOk: 'partly' as const,
            docs: LIVEKIT_CLOUD_ALLOWLIST_URL,
          },
        ]
      : []),
  ]
  return (
    <>
      <ul className="adm-provlist">
        {rows.map(row => (
          <li key={row.label} className="adm-prov">
            <span className="adm-prov-name">
              <b>{row.label}</b>
              <span className="adm-tile-status">
                <StatusMark
                  state={!row.status ? 'checking' : row.status.ok ? 'works' : row.notOk}
                  label={row.status?.message}
                />
                {/* Working: the mark alone, its message is the tooltip. */}
                {row.status?.ok ? null : (row.status?.message ?? t('admin.providers.checking'))}
              </span>
              {row.docs && row.status && !row.status.ok && (
                <span className="adm-prov-link">
                  <ExternalLink href={row.docs}>{t('admin.providers.callAudio.allowlistDocs')}</ExternalLink>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {group.state !== 'works' && <CallAudioGuide open={group.state === 'missing'} cloud={cloud} />}
    </>
  )
}

/** How to set up LiveKit and its SIP bridge: under call audio's rows. */
function CallAudioGuide({ open, cloud }: { open: boolean; cloud: boolean }) {
  const t = useT()
  // LiveKit Cloud has no port to open and bills its own minutes: its own steps and link.
  const guide = cloud ? callAudioCloudGuide : callAudioGuide
  return (
    <FoldOut className="adm-guide" defaultOpen={open} summary={t('admin.providers.callAudio.howTo')}>
      <ol className="adm-guide-steps">
        {guide.stepKeys
          .map(key => callAudioStep(key, i18n()))
          .map(step => (
            <li key={step}>{step}</li>
          ))}
      </ol>
      <p className="help">
        <ExternalLink href={guide.url}>
          {t(cloud ? 'admin.providers.callAudio.cloudDocs' : 'admin.providers.callAudio.ports')}
        </ExternalLink>
        {' · '}
        {t(guide.costKey)}
      </p>
    </FoldOut>
  )
}
