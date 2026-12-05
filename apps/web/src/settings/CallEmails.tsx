// Settings › Assistant › Email notifications (LIN-369, LIN-470, LIN-768, LIN-836): the one place for call emails, as one
// list of "which calls → who". First "Every call": the members whose "Email for every call" is on (their own notification
// setting in this workspace) and "New teammates too" (the team default they start with); "Calls assigned to them": the
// members who get an email when a teammate assigns them a call, with its own "New teammates too" (with two or more
// members). Then one block per rule
// ("Calls about" a topic): the members it sends to (also with every call off) and optionally one of them to assign the
// call to. Under the list the members who get no call email at all. After a call a language model only says which
// rules fit; the code picks the recipients and the assignee (apps/api/src/email-routing.ts). Rules are on only when the
// instance admin has set up a language model; without one the page shows only "Every call". "Every call" applies at
// once, and so does "Calls assigned to them" (everyone adds or removes themselves; owners and admins the others and the default, an admin never an owner);
// the rules are part of the assistant's draft and saved with the page. Recipients are members only, shown with their
// email address.
import {
  type CallEmailsData,
  EMAIL_RULE_TO_MAX,
  EMAIL_RULE_WHEN_MAX,
  EMAIL_RULES_MAX,
  type EmailRoutingData,
} from '@linedesk/actions'
import type { EmailRule, EmailRules, WorkspaceMember } from '@linedesk/db/types'
import { useFormat, useT } from '@linedesk/i18n/react'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { useRun } from '../store.tsx'
import { useSupportAccess } from '../supportAccess.ts'
import { memberAvatar, memberLabel, useMembers } from '../team/members.ts'
import { Checkbox, Select, type SelectOption } from '../ui/controls.tsx'
import { Input } from '../ui/form.tsx'
import { Avatar, Button, Icon } from '../ui/kit.tsx'
import { Loading, Skeleton, useLoadState } from '../ui/LoadStates.tsx'
import { type SearchOption, SearchSelect, searchOptions } from '../ui/SearchSelect.tsx'
import { Section } from './fields.tsx'
import { readAction } from './settings-api.ts'
import './call-emails.css'

const ROUTING_KEY = 'emailRouting.get'
const loadRouting = () => readAction<EmailRoutingData>(ROUTING_KEY)
/** Email notifications, for every member (callEmails.get). */
export const CALL_EMAILS_KEY = 'callEmails.get'
const loadCallEmails = () => readAction<CallEmailsData>(CALL_EMAILS_KEY)

/** Revert a change from a toast's Undo (Workspace's undo stack, also Z). */
export type Undoable = (label: string, key: string, revert: () => void) => void

/** The id of a rule's "When the call is about" field, for the page's save check to put the cursor there. */
export const emailRuleWhenId = (index: number) => `as-rule-when-${index}`

/** Members by label, then those whose email address contains what was typed. */
const searchPeople = (options: readonly SearchOption[], query: string) => {
  const byName = searchOptions(options, query)
  const q = query.trim().toLowerCase()
  const byEmail = q ? options.filter(o => !byName.includes(o) && o.meta?.toLowerCase().includes(q)) : []
  return [...byName, ...byEmail]
}

type Props = {
  /** The assistant's name as the page says it. */
  name: string
  rules: EmailRules
  /** Takes a change of the latest rules, so an Undo puts a rule back into the draft as it is then. */
  onChange: (update: (rules: EmailRules) => EmailRules) => void
  /** Owners and admins: the rules, the teammates' switches and the one for new teammates. */
  canEdit: boolean
  undoable?: Undoable
  /** Save was tried: a rule without a topic shows its error. */
  showErrors: boolean
}

const newRule = (): EmailRule => ({ id: crypto.randomUUID(), when: '', to: [], assign: null })

/** The switches as the page shows them before the server answers; the server's answer comes with the next read. */
const patchCallEmails = (change: (data: CallEmailsData) => CallEmailsData) =>
  setQueryData<CallEmailsData | undefined>(CALL_EMAILS_KEY, data => (data ? change(data) : data))

export function CallEmails({ name, rules, onChange, canEdit, undoable, showErrors }: Props) {
  const t = useT()
  const members = useMembers()
  const membersState = useLoadState('workspace_members')
  const routing = useQuery<EmailRoutingData>(canEdit ? ROUTING_KEY : null, loadRouting)
  const hears = useQuery<CallEmailsData>(CALL_EMAILS_KEY, loadCallEmails)
  const emailOf = (userId: string) =>
    (routing.data?.members ?? hears.data?.members)?.find(m => m.userId === userId)?.email
  // Rules need a language model; without one only the switches work, so only they show, for everyone.
  const showRules = hears.data?.llm === true

  const setRule = (id: string, change: (r: EmailRule) => EmailRule) =>
    onChange(rs => ({ ...rs, rules: rs.rules.map(r => (r.id === id ? change(r) : r)) }))

  function addRule() {
    const at = rules.rules.length
    onChange(rs => ({ ...rs, rules: [...rs.rules, newRule()] }))
    setTimeout(() => document.getElementById(emailRuleWhenId(at))?.focus(), 0)
  }

  function removeRule(rule: EmailRule, index: number) {
    onChange(rs => ({ ...rs, rules: rs.rules.filter(r => r.id !== rule.id) }))
    undoable?.(t('settings.assistant.emails.rule.removed', { n: index + 1 }), '⌫', () =>
      onChange(rs =>
        rs.rules.some(r => r.id === rule.id)
          ? rs
          : { ...rs, rules: [...rs.rules.slice(0, index), rule, ...rs.rules.slice(index)] },
      ),
    )
  }

  return (
    <Section
      learnMore="call-emails"
      id="as-emails"
      title={t('settings.assistant.emails.title')}
      description={t('settings.assistant.emails.description')}
      help={t(showRules ? 'settings.assistant.emails.help' : 'settings.assistant.emails.helpNoRules', { name })}
      actions={
        canEdit &&
        showRules && (
          <Button
            size="sm"
            icon="plus"
            disabled={rules.rules.length >= EMAIL_RULES_MAX}
            title={
              rules.rules.length >= EMAIL_RULES_MAX
                ? t('settings.assistant.emails.rule.full', { max: EMAIL_RULES_MAX })
                : t('settings.assistant.emails.rule.addTip')
            }
            onClick={addRule}
          >
            {t('settings.assistant.emails.rule.add')}
          </Button>
        )
      }
    >
      <Loading
        what={t('settings.assistant.emails.load')}
        loading={membersState === 'loading' || !hears.data}
        error={membersState === 'slow' ? true : hears.data ? null : hears.error}
        onRetry={() => void hears.reload()}
        skeleton={<SkeletonBlocks />}
      >
        {hears.data && (
          <>
            <ol className="ce-blocks">
              <MembersBlock setting="everyCall" data={hears.data} members={members} canEdit={canEdit} />
              {hears.data.members.length > 1 && (
                <MembersBlock setting="assigned" data={hears.data} members={members} canEdit={canEdit} />
              )}
              {showRules &&
                rules.rules.map((rule, i) => (
                  <RuleCard
                    key={rule.id}
                    rule={rule}
                    index={i}
                    members={members}
                    emailOf={emailOf}
                    disabled={!canEdit}
                    showErrors={showErrors}
                    onChange={change => setRule(rule.id, change)}
                    onRemove={() => removeRule(rule, i)}
                  />
                ))}
            </ol>
            <NoEmails data={hears.data} members={members} rules={showRules ? rules.rules : null} />
          </>
        )}
      </Loading>
    </Section>
  )
}

/** What a members block switches per member: the email about every call, or the one when a call is assigned to them. */
type MemberSetting = 'everyCall' | 'assigned'

/**
 * A block of members with one of their call emails on, as chips (you first), and a picker to add one: "Every call"
 * and "Calls assigned to them", each with "New teammates too" (the team default). You always add or remove yourself; the
 * others and the default only owners and admins, an owner only an owner (team.updateMemberNotifications refuses the
 * rest).
 */
function MembersBlock({
  setting,
  data,
  members,
  canEdit,
}: {
  setting: MemberSetting
  data: CallEmailsData
  members: WorkspaceMember[]
  canEdit: boolean
}) {
  const t = useT()
  const run = useRun()
  // Support access shows the workspace as its people see it; it changes nobody's settings.
  const readOnly = !!useSupportAccess()
  const myRole = members.find(m => m.user_id === data.you)?.role
  const shown = members.filter(m => !m.disabled && data.members.some(d => d.userId === m.user_id))
  const on = shown
    .filter(m => data.members.find(d => d.userId === m.user_id)?.[setting])
    .sort((a, b) => Number(b.user_id === data.you) - Number(a.user_id === data.you))
    .map(m => m.user_id)
  const mayChange = (userId: string) => {
    if (readOnly) return false
    if (userId === data.you) return true
    return canEdit && (members.find(m => m.user_id === userId)?.role !== 'owner' || myRole === 'owner')
  }
  const emailOf = (userId: string) => data.members.find(m => m.userId === userId)?.email

  function setMember(userId: string, value: boolean) {
    const m = members.find(x => x.user_id === userId)
    if (!m) return
    patchCallEmails(d => ({
      ...d,
      members: d.members.map(x => (x.userId === userId ? { ...x, [setting]: value } : x)),
    }))
    const change = setting === 'everyCall' ? { email: value } : { assignedEmail: value }
    if (userId === data.you) void run('notifications.update', change)
    else void run('team.updateMemberNotifications', { memberId: m.id, ...change })
  }

  const newTeammates = setting === 'everyCall' ? data.newTeammates : data.newTeammatesAssigned

  function setNewTeammates(next: boolean) {
    if (setting === 'everyCall') {
      patchCallEmails(d => ({ ...d, newTeammates: next }))
      void run('notifications.setDefaults', { email: next })
    } else {
      patchCallEmails(d => ({ ...d, newTeammatesAssigned: next }))
      void run('notifications.setDefaults', { assignedEmail: next })
    }
  }

  return (
    <li className="ce-block">
      <div className="ce-block-head">
        <h3 className="ce-block-title">
          {setting === 'everyCall' ? t('settings.assistant.emails.everyCall') : t('settings.assistant.emails.assigned')}
        </h3>
      </div>
      <div className="ce-block-body">
        <span className="ce-rule-label">{t('settings.assistant.emails.rule.to')}</span>
        <People
          id={setting === 'everyCall' ? 'as-every-call' : 'as-assigned'}
          ids={on}
          members={shown}
          you={data.you}
          emailOf={emailOf}
          disabled={false}
          mayRemove={mayChange}
          mayAdd={mayChange}
          onAdd={userId => setMember(userId, true)}
          onRemove={userId => setMember(userId, false)}
        />
        <span />
        <Checkbox className="ce-new" checked={newTeammates} disabled={!canEdit || readOnly} onChange={setNewTeammates}>
          {t('settings.assistant.emails.newTeammates')}
        </Checkbox>
      </div>
    </li>
  )
}

/** "No call emails: …": the members in no block (every call, a rule, assigned calls); nothing when everyone gets some. */
function NoEmails({
  data,
  members,
  rules,
}: {
  data: CallEmailsData
  members: WorkspaceMember[]
  rules: EmailRule[] | null
}) {
  const t = useT()
  const format = useFormat()
  const names = members
    .filter(m => !m.disabled)
    .filter(m => {
      const row = data.members.find(d => d.userId === m.user_id)
      return row && !row.everyCall && !row.assigned && !rules?.some(r => r.to.includes(m.user_id))
    })
    .map(m => memberLabel(m, data.members.find(d => d.userId === m.user_id)?.email))
  if (!names.length) return null
  return <p className="ce-none">{t('settings.assistant.emails.none', { names: format.list(names) })}</p>
}

/** One rule: "Calls about" its topic and delete on top, then who gets the email and who gets the call assigned. */
function RuleCard({
  rule,
  index,
  members,
  emailOf,
  disabled,
  showErrors,
  onChange,
  onRemove,
}: {
  rule: EmailRule
  index: number
  members: WorkspaceMember[]
  emailOf: (userId: string) => string | undefined
  disabled: boolean
  showErrors: boolean
  onChange: (change: (r: EmailRule) => EmailRule) => void
  onRemove: () => void
}) {
  const t = useT()
  const whenMissing = showErrors && !rule.when.trim()
  const assignOptions: SelectOption<string>[] = [
    { value: '', label: t('settings.assistant.emails.rule.nobody') },
    ...rule.to.map(id => {
      const member = members.find(m => m.user_id === id)
      return { value: id, label: memberLabel(member, emailOf(id)) }
    }),
  ]
  const setTo = (to: string[]) =>
    onChange(r => ({ ...r, to, assign: r.assign && to.includes(r.assign) ? r.assign : null }))
  return (
    <li className="ce-block">
      <div className="ce-block-head">
        <label className="ce-block-title" htmlFor={emailRuleWhenId(index)}>
          {t('settings.assistant.emails.rule.when')}
        </label>
        <Input
          id={emailRuleWhenId(index)}
          size="sm"
          className="ce-rule-when"
          value={rule.when}
          maxLength={EMAIL_RULE_WHEN_MAX}
          placeholder={t('settings.assistant.emails.rule.whenPlaceholder')}
          aria-label={t('settings.assistant.emails.rule.whenName', { n: index + 1 })}
          invalid={whenMissing}
          disabled={disabled}
          onChange={e => {
            const when = e.target.value
            onChange(r => ({ ...r, when }))
          }}
        />
        {!disabled && (
          <Button
            size="sm"
            variant="ghost"
            icon="trash"
            title={t('settings.assistant.emails.rule.remove')}
            aria-label={t('settings.assistant.emails.rule.removeName', { n: index + 1 })}
            onClick={onRemove}
          />
        )}
      </div>
      {whenMissing && <p className="ce-rule-error">{t('settings.assistant.emails.rule.whenMissing')}</p>}
      <div className="ce-block-body">
        <span className="ce-rule-label">{t('settings.assistant.emails.rule.to')}</span>
        <People
          id={`as-rule-to-${index}`}
          ids={rule.to}
          max={EMAIL_RULE_TO_MAX}
          members={members}
          emailOf={emailOf}
          disabled={disabled}
          onAdd={userId => setTo([...rule.to, userId])}
          onRemove={userId => setTo(rule.to.filter(x => x !== userId))}
        />
        <span className="ce-rule-label">{t('settings.assistant.emails.rule.assign')}</span>
        <div className="ce-rule-assign">
          <Select
            id={`as-rule-assign-${index}`}
            size="sm"
            value={rule.assign ?? ''}
            options={assignOptions}
            label={t('settings.assistant.emails.rule.assignName', { n: index + 1 })}
            disabled={disabled || !rule.to.length}
            onChange={id => onChange(r => ({ ...r, assign: id || null }))}
          />
        </div>
      </div>
    </li>
  )
}

/** The list's shape while it loads: the "Every call" block with its title and a few chips. */
function SkeletonBlocks() {
  return (
    <ol className="ce-blocks" aria-hidden="true">
      <li className="ce-block">
        <Skeleton shape="text" width={70} />
        <div className="ce-chips">
          <Skeleton width={120} height={24} />
          <Skeleton width={100} height={24} />
          <Skeleton width={150} height={30} />
        </div>
      </li>
    </ol>
  )
}

/**
 * Member chips (name, the email address as its tooltip), each with a remove button, and a picker to add one more.
 * `mayRemove` and `mayAdd` narrow it per member ("Every call": a member only themselves).
 */
function People({
  id,
  ids,
  max = Number.POSITIVE_INFINITY,
  members,
  you,
  emailOf,
  disabled,
  mayRemove = () => true,
  mayAdd = () => true,
  onAdd,
  onRemove,
}: {
  id: string
  ids: string[]
  max?: number
  members: WorkspaceMember[]
  /** Your user id: your chip says "· You". */
  you?: string
  emailOf: (userId: string) => string | undefined
  disabled: boolean
  mayRemove?: (userId: string) => boolean
  mayAdd?: (userId: string) => boolean
  onAdd: (userId: string) => void
  onRemove: (userId: string) => void
}) {
  const t = useT()
  const options = members
    .filter(m => !m.disabled && !ids.includes(m.user_id) && mayAdd(m.user_id))
    .map(m => {
      const email = emailOf(m.user_id)
      const label = memberLabel(m, email)
      // Without a name the label is the email already: it shows once.
      return { value: m.user_id, label, meta: label === email ? undefined : email }
    })
  return (
    <div className="ce-chips">
      {ids.map(userId => {
        const member = members.find(m => m.user_id === userId)
        const email = emailOf(userId)
        const label = memberLabel(member, email)
        return (
          <span key={userId} className="ce-chip" title={email && email !== label ? email : undefined}>
            <Avatar name={label} size={20} src={memberAvatar(member)} />
            {userId === you ? t('settings.assistant.emails.member.you', { name: label }) : label}
            {!disabled && mayRemove(userId) && (
              <button
                type="button"
                className="ce-chip-x"
                title={t('settings.assistant.emails.remove', { member: label })}
                aria-label={t('settings.assistant.emails.remove', { member: label })}
                onClick={() => onRemove(userId)}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </span>
        )
      })}
      {!disabled && ids.length < max && options.length > 0 && (
        <span className="ce-add">
          <SearchSelect
            id={id}
            value=""
            options={options}
            search={searchPeople}
            listWidth={380}
            label={t('settings.assistant.emails.add')}
            empty={t('settings.assistant.emails.add')}
            onChange={userId => userId && onAdd(userId)}
          />
        </span>
      )}
    </div>
  )
}
