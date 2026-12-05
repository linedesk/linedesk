// One contact panel, the same on the Contacts page and next to a call (LIN-854): a header with who it is (avatar,
// name, number, status badges) and the actions (Call, ⋯), the facts as a quiet label-left list that edits in place
// (contact.update), then the contact's calls. The call view adds the open call's own bits (Keep from this call, the
// emailed line, "This call" in the list) through its props.
import type { Call, Contact } from '@linedesk/db/types'
import { msg } from '@linedesk/i18n'
import { T, useT } from '@linedesk/i18n/react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { EditableFact } from '../call/EditableFact.tsx'
import { foldedFields, type SuggestedField } from '../call/factSuggestions.ts'
import { fmt, intlLocale } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'
import { formatPhone } from '../inbox-model.ts'
import type { Change } from '../inbox/changes.ts'
import { useAssistants, useRun } from '../store.tsx'
import { LinkButton } from '../ui/AppLink.tsx'
import { HelpTip } from '../ui/HelpTip.tsx'
import type { IconName } from '../ui/icons.ts'
import { Avatar, Button, Icon } from '../ui/kit.tsx'
import { ContactCalls } from './ContactCalls.tsx'
import { noteHint } from './model.ts'
import './contacts.css'

/** Whether the contact's name is only what a caller said (contacts.name_source): it checks nobody on the phone. */
export const nameFromCaller = (contact: Contact) => !!contact.name?.trim() && contact.name_source !== 'member'

/**
 * "Name from caller · Confirm": a member confirms the name (contact.update saves it as the team's), so the
 * assistant may talk about earlier calls once a caller says it.
 */
export function ConfirmCallerName({ contact }: { contact: Contact }) {
  const t = useT()
  const run = useRun()
  return (
    <T
      k="call.contact.nameFromCaller"
      values={{
        confirm: chunks => (
          <LinkButton
            title={t('call.contact.confirmTitle')}
            onClick={() => void run('contact.update', { contactId: contact.id, name: contact.name })}
          >
            {chunks}
          </LinkButton>
        ),
      }}
    />
  )
}

/**
 * "From this call · Keep" (or "From the call on Nov 19 · Keep" with `date`) under a field that shows a key fact of a
 * call: Keep saves it to the contact.
 */
function KeepFromCall({ onKeep, date }: { onKeep: () => void; date?: string }) {
  const t = useT()
  const keep = (chunks: ReactNode) => (
    <LinkButton title={t('call.contact.keepTitle')} onClick={onKeep}>
      {chunks}
    </LinkButton>
  )
  return date ? (
    <T k="call.contact.fromCallOn" values={{ date, keep }} />
  ) : (
    <T k="call.contact.fromThisCall" values={{ keep }} />
  )
}

/** The fields that fold into one "+ Company, email, address, note" button while empty, in the order they show. */
const FOLDABLE = ['company', 'email', 'address', 'note'] as const
type Foldable = (typeof FOLDABLE)[number]
const FOLD_NAME = {
  company: msg('call.contact.fold.company'),
  email: msg('call.contact.fold.email'),
  address: msg('call.contact.fold.address'),
  note: msg('call.contact.fold.note'),
}

/** "+ Company, email": the empty fields folded into one quiet button; a click shows them and focuses the first. */
function FoldedFields({ folded, onUnfold }: { folded: readonly Foldable[]; onUnfold: () => void }) {
  const t = useT()
  const root = useRef<HTMLButtonElement>(null)
  if (!folded.length) return null
  const label = fmt().list(
    folded.map(field => t(FOLD_NAME[field])),
    { type: 'unit' },
  )
  return (
    <button
      ref={root}
      type="button"
      className="side-more"
      title={t('call.contact.showFieldsTitle')}
      onClick={() => {
        const panel = root.current?.closest('.cp')
        onUnfold()
        setTimeout(() => panel?.querySelector<HTMLElement>(`[data-field=${folded[0]}]`)?.focus(), 0)
      }}
    >
      <Icon name="plus" size={12} />
      <span>{label.charAt(0).toLocaleUpperCase(intlLocale()) + label.slice(1)}</span>
    </button>
  )
}

/** A value from a call for a field the contact has empty; `date` names the call when it is not the open one. */
export type FactSuggestion = { value: string; date?: string }
export type PanelSuggestions = Partial<Record<SuggestedField, FactSuggestion>>

function copy(text: string, toast: (text: string) => void) {
  navigator.clipboard.writeText(text).then(
    () => toast(i18n().t('call.contact.copied', { text })),
    () => toast(i18n().t('call.contact.copyFailed')),
  )
}

/**
 * The contact's facts: Name and Phone, then the fields with a value; a field the contact has empty shows a call's key
 * fact for it with Keep; the other empty fields fold into one quiet button. Every field saves itself.
 */
function Facts({
  contact,
  suggested,
  toast,
}: {
  contact: Contact
  suggested: PanelSuggestions
  toast: (text: string) => void
}) {
  const t = useT()
  const run = useRun()
  const assistantNames = useAssistants().map(a => a.name)
  const [unfolded, setUnfolded] = useState(false)
  const save = (field: 'name' | Foldable) => (value: string | null) =>
    void run('contact.update', { contactId: contact.id, [field]: value })
  const phone = formatPhone(contact.phone)
  const folded = unfolded ? [] : foldedFields(FOLDABLE, contact, suggested)
  const shows = (field: Foldable) => !folded.includes(field)
  const fact = (field: SuggestedField, label: string, placeholder: string) => {
    const suggestion = contact[field]?.trim() ? undefined : suggested[field]
    return (
      <>
        <EditableFact
          // A new field when it turns from the contact's own value into a suggestion (cleared) or back (kept), so the
          // shown text follows even when both are the same words.
          key={suggestion ? 'suggested' : 'own'}
          field={field}
          label={label}
          value={contact[field] ?? suggestion?.value ?? null}
          placeholder={placeholder}
          onSave={save(field)}
        />
        {suggestion && (
          <dd className="fact-hint">
            <KeepFromCall date={suggestion.date} onKeep={() => save(field)(suggestion.value)} />
          </dd>
        )}
      </>
    )
  }
  return (
    <div className="cp-facts">
      <dl className="facts side-facts">
        <EditableFact
          field="name"
          label={t('call.contact.name')}
          value={contact.name}
          placeholder={t('call.contact.addName')}
          onSave={save('name')}
        />
        {nameFromCaller(contact) && (
          <dd className="fact-hint">
            <ConfirmCallerName contact={contact} />
          </dd>
        )}
        <dt>{t('call.contact.phone')}</dt>
        <dd>
          {contact.phone.startsWith('+') ? (
            <button
              type="button"
              className="fact-copy"
              title={t('call.contact.copy')}
              onClick={() => copy(phone, toast)}
            >
              {phone}
            </button>
          ) : (
            <span className="fact-copy">{phone}</span>
          )}
        </dd>
        {shows('company') && fact('company', t('call.contact.company'), t('call.contact.addCompany'))}
        {shows('email') && fact('email', t('call.contact.email'), t('call.contact.addEmail'))}
        {shows('address') && fact('address', t('call.contact.address'), t('call.contact.addAddress'))}
        {shows('note') && (
          <EditableFact
            field="note"
            label={t('call.contact.note')}
            help={<HelpTip text={noteHint(assistantNames)} label={t('call.contact.noteHelp')} />}
            value={contact.note}
            placeholder={t('call.contact.addNote')}
            onSave={save('note')}
            multiline
          />
        )}
      </dl>
      <FoldedFields folded={folded} onUnfold={() => setUnfolded(true)} />
    </div>
  )
}

/** Call the number from this device (a phone, or a computer that hands tel: links to one). */
function CallLink({ number }: { number: string }) {
  const t = useT()
  return (
    <a className="k-btn k-btn-secondary k-btn-sm" href={`tel:${number}`} title={t('call.contact.callFromPhone')}>
      <Icon name="phone-out" size={14} />
      <span>{t('call.contact.call')}</span>
    </a>
  )
}

export type MenuItem = {
  label: string
  icon: IconName
  onSelect: () => void
  /** Its shortcut, shown at the right end. */
  kbd?: string
  /** Red, and asks once in place with this sentence before it acts (the toast then offers Undo). */
  confirm?: string
}

/** ⋯ with the contact's actions; one that deletes asks once in place. */
function MoreMenu({ items }: { items: readonly MenuItem[] }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState<MenuItem | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return setConfirming(null)
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  useEffect(() => {
    if (confirming) root.current?.querySelector<HTMLElement>('.ct-menu-confirm .k-btn-danger')?.focus()
  }, [confirming])
  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return // closed: Esc closes the contact or the call, as anywhere on the page
    e.stopPropagation()
    setOpen(false)
    root.current?.querySelector<HTMLElement>('.ct-more')?.focus()
  }
  const choose = (item: MenuItem) => {
    if (item.confirm) return setConfirming(item)
    setOpen(false)
    item.onSelect()
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc closes the menu from the button or any item in it
    <div className="ct-menu-wrap" ref={root} onKeyDown={onKeyDown}>
      <Button
        size="sm"
        variant="ghost"
        icon="more"
        className="ct-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('contacts.detail.more')}
        title={t('contacts.detail.more')}
        onClick={() => setOpen(o => !o)}
      />
      {open && (
        <div className="ct-menu" role="menu" aria-label={t('call.contact.label')}>
          {confirming ? (
            <div className="ct-menu-confirm">
              <span>{confirming.confirm}</span>
              <span className="ct-menu-acts">
                <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                  {t('common.action.cancel')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setOpen(false)
                    confirming.onSelect()
                  }}
                >
                  {t('common.action.delete')}
                </Button>
              </span>
            </div>
          ) : (
            items.map(item => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={item.confirm ? 'nav-item ct-menu-danger' : 'nav-item'}
                onClick={() => choose(item)}
              >
                <Icon name={item.icon} size={15} />
                <span className="lbl">{item.label}</span>
                {item.kbd && <kbd className="k-kbd">{item.kbd}</kbd>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

type PanelProps = {
  /** The contact; none for a caller whose number is not linked to one. */
  contact: Contact | undefined
  /** The header's name when it is not the contact's own (a test call, an unknown caller). */
  name?: string
  /** The number to show and call when there is no contact. */
  number: string
  /** Status badges after the name (Blocked, Spam likely). */
  badges?: ReactNode
  menu: readonly MenuItem[]
  /** The contact page's back button (Esc). */
  onBack?: () => void
  suggested: PanelSuggestions
  /** The contact's calls, newest first. */
  calls: Call[]
  /** The open call, marked "This call" in the list. */
  currentCallId?: string
  onOpenCall: (call: Call) => void
  onChangeCall: (change: Change) => void
  toast: (text: string) => void
  /** Lines between the facts and the calls (the call view's "Emailed after the call"). */
  children?: ReactNode
}

export function ContactPanel(p: PanelProps) {
  const t = useT()
  const { contact } = p
  const phone = formatPhone(contact?.phone ?? p.number)
  const name = p.name ?? (contact?.name || (contact ? phone : t('call.contact.unknownCaller')))
  const sub = contact && !p.name && !contact.name ? (contact.company ?? t('contacts.detail.noName')) : phone
  const number = contact?.phone ?? p.number
  return (
    <div className="cp">
      <header className="cp-head">
        {p.onBack && (
          <Button
            size="sm"
            variant="ghost"
            icon="left"
            className="ct-back"
            aria-label={t('call.contact.close')}
            title={t('common.action.closeWithKey', { key: 'esc' })}
            onClick={p.onBack}
          />
        )}
        <Avatar name={contact?.name ?? p.name ?? '?'} size={40} />
        <div className="cp-who">
          <span className="cp-name">
            <b title={name}>{name}</b>
            {p.badges}
          </span>
          <span className="cp-sub">{sub}</span>
        </div>
        <div className="cp-acts">
          {number.startsWith('+') && <CallLink number={number} />}
          {p.menu.length > 0 && <MoreMenu items={p.menu} />}
        </div>
      </header>
      {contact ? (
        <Facts key={contact.id} contact={contact} suggested={p.suggested} toast={p.toast} />
      ) : (
        <span className="help">{t('call.contact.notLinked')}</span>
      )}
      {p.children}
      <section className="cp-calls">
        <h2>
          {p.calls.length ? t('contacts.detail.callsCount', { count: p.calls.length }) : t('contacts.column.calls')}
        </h2>
        <ContactCalls
          key={contact?.id ?? p.number}
          calls={p.calls}
          currentId={p.currentCallId}
          onOpen={p.onOpenCall}
          onChange={p.onChangeCall}
        />
      </section>
    </div>
  )
}
