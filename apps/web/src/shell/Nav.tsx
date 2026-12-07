import { formatStarCount, type MyInvitation, type MyPartner, STAR_REPO, STAR_REPO_URL } from '@linedesk/actions'
import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { auth } from '../auth.ts'
import { setReportedMember } from '../errorReporting.ts'
import { assigneeTabs, type InboxTab } from '../inbox-model.ts'
import type { IconName } from '../ui/icons.ts'
import { Button, cx, Icon, Kbd } from '../ui/kit.tsx'
import { useBrand } from '../brand.ts'
import { isSettingsRoute, pages, type PageRoute, type Route } from './pages.tsx'
import { useFocusTrap } from '../ui/useFocusTrap.ts'
import { HelpMenu } from '../feedback/HelpMenu.tsx'
import { openReport } from '../feedback/report.ts'
import { listHash } from './useRoute.ts'
import { WorkspaceMenu } from './WorkspaceMenu.tsx'
import { useT } from '@linedesk/i18n/react'

type Props = {
  open: boolean
  /** Shown beside the content on wide windows: no focus trap, stays open after choosing, no close button. */
  docked?: boolean
  /** Docked and folded to its icons (the person's choice, kept per browser): labels, numbers and keys show as tooltips. */
  collapsed?: boolean
  /** Docked only: folds the menu to its icons and back (also M). */
  onToggleCollapsed?: () => void
  route: Route
  tab: InboxTab
  /** Unread calls in Needs you: a dot on Inbox, never a number (the one count of open calls is the Needs you tab's). */
  unreadCount: number
  /** The sub-views' numbers are their rows (countsFor), the same as the view's own header shows. */
  reminderCount: number
  /** Open calls assigned to the signed-in member, and Needs you calls nobody has; null hides both (a workspace of one). */
  mineCount: number | null
  unassignedCount: number | null
  /** Owners and admins: open items in How <assistant> did (calls to look at, questions), on Settings; null for members. */
  reviewCount: number | null
  /** Owners and admins in a workspace with outbound calls on (outbound/model.ts outboundAccess): the Outbound calls entry. */
  outboundCalls?: boolean
  workspaceName: string
  workspaceId: string
  /** The signed-in member's profile picture (/v1/me), for their row in the workspace menu. */
  avatarUrl?: string | null
  /** A short notice at the bottom of the screen. */
  toast: (message: string) => void
  /** Invitations to other workspaces, shown in the workspace menu. */
  invitations: MyInvitation[]
  onInvitationsChanged: () => void
  onInbox: (tab: InboxTab) => void
  onPage: (route: PageRoute, section?: string) => void
  isInstanceAdmin: boolean
  /** The white-label partner whose team this person is on: Partner settings, below Settings. */
  partner?: MyPartner | null
  /** Set only where POST /v1/workspaces would allow this person to create a workspace: the workspace menu offers it. */
  onNewWorkspace?: () => void
  /** Another line for it than "New workspace…" (WorkspaceMenu). */
  newWorkspaceLabel?: { label: string; icon: IconName }
  onHelp: () => void
  onSignOut: () => void
  onClose: () => void
}

/** A plain click opens the place in this tab, through the app's own navigation; ⌘/Ctrl/middle click follows the href (a new tab). */
const inPlace = (run: () => void) => (e: ReactMouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
  e.preventDefault()
  run()
}

/** A page of the app: a real link (`href`), so the address shows where it leads and it opens in a new tab too. */
function NavItem({ label, icon, keys, current, sub, muted, tabbed, badge, count, title, href, onClick }: { label: string; icon: IconName; keys?: string[]; current?: boolean; sub?: boolean; muted?: boolean; /** In the phone's tab bar too: the phone's menu leaves it out. */ tabbed?: boolean; badge?: ReactNode; count?: number | null; title?: string; href: string; onClick: () => void }) {
  // Folded to icons the label is gone: the tooltip names the page, its number and its keys.
  const named = title && !title.startsWith(label) ? `${label} · ${title}` : (title ?? label)
  const tip = [named, count ? String(count) : null, keys ? keys.join(' ') : null].filter(Boolean).join(' · ')
  return (
    <a className={cx('nav-item', sub && 'nav-sub', muted && 'is-admin', tabbed && 'nav-tabbed')} href={href} aria-current={current ? 'page' : undefined} title={tip} onClick={inPlace(onClick)}
      // Space opens it, as it did while this was a button.
      onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); onClick() } }}>
      <Icon name={icon} size={15} /><span className="lbl">{label}</span>{badge}{keys && <Kbd keys={keys} ariaHidden />}
    </a>
  )
}

/** Something unread in Needs you: the inbox rows' green dot; how many only in the tooltip and for screen readers. */
function UnreadDot({ label }: { label: string }) {
  return (
    <span className="r-dot is-unread">
      <i aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** The navigation. Docked beside the content on every window but a narrow one; there the ‹ button (or M) folds it to its
 * icons and back. On narrow windows it slides in: opens from ☰ or M; closes with Esc, the close button, a click outside
 * or after choosing. Two parts: the workspace button on top (one
 * menu: switch workspace, your account, sign out) and one list of pages, Settings once at its end (the assistant,
 * Workspace settings and User settings are its areas), Partner settings below it for a white-label partner's team, and
 * Server admin last, set apart. */
export function Nav({ open, docked = false, collapsed = false, onToggleCollapsed, route, tab, unreadCount, reminderCount, mineCount, unassignedCount, reviewCount, outboundCalls = false, workspaceName, workspaceId, avatarUrl, toast, invitations, onInvitationsChanged, isInstanceAdmin, partner = null, onNewWorkspace, newWorkspaceLabel, onClose, ...on }: Props) {
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  useFocusTrap(ref, open && !docked, { initial: '.nav-item[aria-current="page"]' }) // opens on the current page, gives focus back when it closes
  const sessionUser = auth.useSession().data?.user
  const userName = sessionUser?.name ?? ''
  const memberId = sessionUser?.id
  const memberEmail = sessionUser?.email
  // Errors are reported for whoever is signed in now, also after switching accounts without a reload.
  useEffect(() => {
    setReportedMember(memberId ? { id: memberId, email: memberEmail, name: userName } : null)
  }, [memberId, memberEmail, userName])
  const go = (run: () => void) => () => { if (!docked) onClose(); run() }
  const onCalls = route === 'calls'
  return (
    <nav className="nav" aria-label={t('shell.nav.label')} ref={ref} inert={!open}>
      <div className="ws-top">
        <WorkspaceMenu name={workspaceName} id={workspaceId} navOpen={open} invitations={invitations} onInvitationsChanged={onInvitationsChanged} toast={toast} avatarUrl={avatarUrl}
          onNewWorkspace={onNewWorkspace && go(onNewWorkspace)} newWorkspaceLabel={newWorkspaceLabel} onAccount={go(() => on.onPage('account'))} onSignOut={go(on.onSignOut)} />
        {docked ? (
          onToggleCollapsed && (
            <Button size="sm" variant="ghost" icon={collapsed ? 'right' : 'left'} className="nav-fold"
              aria-label={collapsed ? t('shell.nav.expand', { key: 'M' }) : t('shell.nav.collapse', { key: 'M' })}
              aria-expanded={!collapsed}
              title={collapsed ? t('shell.nav.expand', { key: 'M' }) : t('shell.nav.collapse', { key: 'M' })} onClick={onToggleCollapsed} />
          )
        ) : (
          <Button size="sm" variant="ghost" icon="left" className="nav-close" aria-label={t('shell.nav.closeMenu')} title={t('common.action.closeWithKey', { key: 'esc' })} onClick={onClose} />
        )}
      </div>
      <NavItem tabbed label={t('shell.nav.inbox')} icon="phone" keys={['G', 'I']} current={onCalls && tab !== 'reminders' && tab !== 'done' && !assigneeTabs.includes(tab)} href={listHash({ tab: 'all', search: null })} onClick={go(() => on.onInbox('all'))}
        title={unreadCount ? t('shell.nav.inboxUnreadTip', { count: unreadCount }) : undefined}
        badge={unreadCount ? <UnreadDot label={t('shell.nav.inboxUnreadTip', { count: unreadCount })} /> : null} />
      <NavItem sub label={t('shell.nav.reminders')} icon="clock" keys={['G', 'H']} current={onCalls && tab === 'reminders'} href={listHash({ tab: 'reminders', search: null })} onClick={go(() => on.onInbox('reminders'))}
        count={reminderCount} badge={reminderCount ? <span className="nav-n">{reminderCount}</span> : null} />
      {mineCount !== null && (
        <NavItem sub label={t('shell.nav.mine')} icon="user" keys={['G', 'M']} current={onCalls && tab === 'mine'} href={listHash({ tab: 'mine', search: null })} onClick={go(() => on.onInbox('mine'))}
          count={mineCount} badge={mineCount ? <span className="nav-n">{mineCount}</span> : null} />
      )}
      {unassignedCount !== null && (
        <NavItem sub label={t('shell.nav.unassigned')} icon="users" keys={['G', 'U']} current={onCalls && tab === 'unassigned'} href={listHash({ tab: 'unassigned', search: null })} onClick={go(() => on.onInbox('unassigned'))}
          count={unassignedCount} badge={unassignedCount ? <span className="nav-n">{unassignedCount}</span> : null} />
      )}
      <NavItem sub label={t('shell.nav.done')} icon="check" keys={['G', 'E']} current={onCalls && tab === 'done'} href={listHash({ tab: 'done', search: null })} onClick={go(() => on.onInbox('done'))} />
      {outboundCalls && (
        <NavItem label={pages.outbound.title} icon="phone-out" current={route === 'outbound'} href="#outbound" onClick={go(() => on.onPage('outbound'))} />
      )}
      <NavItem tabbed label={pages.contacts.title} icon="contact" keys={['G', 'C']} current={route === 'contacts'} href="#contacts" onClick={go(() => on.onPage('contacts'))} />
      <NavItem tabbed label={pages.insights.title} icon="chart" keys={['G', 'N']} current={route === 'insights'} href="#insights" onClick={go(() => on.onPage('insights'))} />
      <NavItem label={pages.integrations.title} icon="plug" keys={['G', 'O']} current={route === 'integrations'} href="#integrations" onClick={go(() => on.onPage('integrations'))} />
      <hr className="nav-sep" />
      <NavItem label={pages.settings.title} icon="gear" keys={['G', 'S']} current={isSettingsRoute(route)} href="#settings" onClick={go(() => on.onPage('settings'))}
        count={reviewCount} badge={reviewCount ? <span className="nav-n" title={t('shell.nav.reviewTip')}>{reviewCount}</span> : null} />
      {partner && <NavItem label={pages.partner.title} icon="users" keys={['G', 'P']} current={route === 'partner'}
        title={t('shell.nav.partnerTip', { partner: partner.name })} href="#partner" onClick={go(() => on.onPage('partner'))} />}
      {isInstanceAdmin && <NavItem muted label={pages.admin.title} icon="server" keys={['G', 'D']}
        title={t('shell.nav.adminTip')} href="#admin" onClick={go(() => on.onPage('admin'))} />}
      <div className="nav-foot">
        <HelpMenu navOpen={open} onReport={kind => go(() => openReport(kind))()} />
        <div className="nav-foot-row">
          <StarLink />
          <ShortcutsButton onClick={go(on.onHelp)} />
        </div>
      </div>
    </nav>
  )
}

/** Keyboard shortcuts: a small key button in the bottom right corner of the navigation (also ? anywhere). */
function ShortcutsButton({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" className="nav-keys" aria-label={t('shell.help.title')} title={t('shell.help.buttonTip')} onClick={onClick}>
      <Icon name="keyboard" size={13} />
    </button>
  )
}

/** Star on GitHub with the count the server last read (none while unknown); gone when an admin turned the star prompt off. */
function StarLink() {
  const t = useT()
  const { starPrompt, starCount } = useBrand()
  if (!starPrompt) return null
  const title = starCount === null ? t('shell.star.open', { repo: STAR_REPO }) : t('shell.star.count', { count: starCount })
  return (
    <a className="nav-item" href={STAR_REPO_URL} target="_blank" rel="noreferrer" title={title}>
      <Icon name="star" size={15} /><span className="lbl">{t('shell.star.button')}</span>
      {starCount !== null && <span className="nav-stars">{formatStarCount(starCount)}</span>}
    </a>
  )
}

/** `badge`: something waits in the menu (an invitation). */
export function MenuButton({ open, onOpen, badge = false }: { open: boolean; onOpen: () => void; badge?: boolean }) {
  const t = useT()
  const button = <Button size="sm" variant="ghost" icon="menu" className="menu-btn" aria-label={badge ? t('shell.nav.openMenuInvitation') : t('shell.nav.openMenu')} aria-expanded={open} title={t('shell.nav.menuTip', { key: 'M' })} onClick={onOpen} />
  return badge ? <span className="me-avatar menu-btn-wrap">{button}<span className="me-dot" aria-hidden="true" /></span> : button
}
