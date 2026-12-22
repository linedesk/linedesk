// Form pieces of the UI kit, one pattern for every edit form: a Card per section (title and at most
// one line of description), a FormField per control (label above, a short description only when
// needed, the validation message under it), a SaveBar that shows only while the form has changes,
// and a Dialog for forms that open from a list. Styles in form.css (k-card, k-field, k-dialog, …).

import {
  Children,
  type ComponentProps,
  createContext,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { type HelpArticle, useHelpUrl } from '../help.ts'
import { dayFieldLabel } from '../time.ts'
import { ExternalLink } from './AppLink.tsx'
import { Backdrop } from './Backdrop.tsx'
import { type HelpContent, HelpTip, helpContent } from './HelpTip.tsx'
import { Button, cx, Icon } from './kit.tsx'
import './form.css'
import { useT } from '@linedesk/i18n/react'
import { NO_PASSWORD_MANAGER } from './passwordManager.ts'
import { keysText } from './keyLabels.ts'

export { type HelpContent, HelpTip } from './HelpTip.tsx'

type CardProps = {
  id?: string
  /** Without a title the card has no header (a form that its page already names). */
  title?: ReactNode
  /** One short line. Anything longer goes in `help`. */
  description?: ReactNode
  /** Secondary detail, behind a (?) next to the title (HelpTip). */
  help?: HelpContent
  /** The help article about this card: a "Learn more" link at the top right of the card (help.ts). */
  learnMore?: HelpArticle
  /** Controls at the right of the title, e.g. a switch or an Add button. */
  actions?: ReactNode
  className?: string
  children?: ReactNode
}

/**
 * Inside an opener that already shows the card's title (Server admin › Features), a Card renders only its description
 * and body: no second title, no raised card in a card.
 */
export const CardInline = createContext(false)

/** A section of a settings page: a raised card with a title row. */
export function Card({ id, title, description, help, learnMore, actions, className, children }: CardProps) {
  const more = (
    <>
      {description && learnMore ? ' ' : null}
      <LearnMore article={learnMore} />
    </>
  )
  if (useContext(CardInline))
    return (
      <div id={id} className={cx('k-card-inline', className)}>
        {(description || learnMore) && (
          <p className="k-card-inline-desc">
            {description}
            {more}
          </p>
        )}
        {actions && <div className="k-card-actions">{actions}</div>}
        {children}
      </div>
    )
  const headingId = id && title ? `${id}-h` : undefined
  // Top right of the header, left of the card's own buttons; once per article on a page (CardLearnMore).
  const link = learnMore && <CardLearnMore article={learnMore} />
  return (
    <section id={id} className={cx('k-card', className)} aria-labelledby={headingId}>
      {(title || actions || learnMore) && (
        <header className="k-card-head">
          <div className="k-card-title">
            {title && (
              <h2 id={headingId}>
                {title}
                {help && <HelpTip {...helpContent(help)} />}
              </h2>
            )}
            {description && <p>{description}</p>}
          </div>
          {(actions || link) && (
            <div className="k-card-actions">
              {link}
              {actions}
            </div>
          )}
        </header>
      )}
      {children}
    </section>
  )
}

/** "Learn more": a help article (docs/help), in a new tab; nothing where no help link shows (help.ts). */
export function LearnMore({ article }: { article: HelpArticle | undefined }) {
  const t = useT()
  const url = useHelpUrl(article)
  if (!url) return null
  return (
    <span className="k-learn-more">
      <ExternalLink href={url}>{t('common.help.learnMoreShort')}</ExternalLink>
    </span>
  )
}

/**
 * A card's "Learn more": only the first card on the page that links an article shows it, so a page whose cards share
 * one article (Assistant › Advanced) has one link, and a card about something else keeps its own.
 */
const CARD_HELP_CHANGED = 'k-card-help'
function CardLearnMore({ article }: { article: HelpArticle }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [first, setFirst] = useState(true)
  useLayoutEffect(() => {
    const check = () => {
      const same = document.querySelectorAll(`.k-card-actions > [data-help="${article}"]`)
      setFirst(same.length === 0 || same[0] === ref.current)
    }
    window.addEventListener(CARD_HELP_CHANGED, check)
    window.dispatchEvent(new Event(CARD_HELP_CHANGED))
    return () => {
      window.removeEventListener(CARD_HELP_CHANGED, check)
      queueMicrotask(() => window.dispatchEvent(new Event(CARD_HELP_CHANGED)))
    }
  }, [article])
  return (
    <span ref={ref} data-help={article} hidden={!first} className="k-card-help">
      <LearnMore article={article} />
    </span>
  )
}

type FieldProps = {
  /** The control's id: the label points at it. */
  id?: string
  label: ReactNode
  /** Muted line under the label, only when the label alone is not enough. */
  description?: ReactNode
  /** Detail behind a (?) next to the label (HelpTip). */
  help?: HelpContent
  /** The validation message, shown under the control. */
  error?: string | null
  /** Shown next to the label, e.g. "Optional". */
  aside?: ReactNode
  /** Right after the label, outside it: a small button about the label's words (e.g. edit business hours). */
  labelAfter?: ReactNode
  className?: string
  children: ReactNode
}

export function FormField({ id, label, description, help, error, aside, labelAfter, className, children }: FieldProps) {
  return (
    <div className={cx('k-field', error && 'k-field-invalid', className)}>
      <div className="k-field-label">
        <label htmlFor={id}>{label}</label>
        {labelAfter}
        {help && <HelpTip {...helpContent(help)} />}
        {aside && <span className="k-field-aside">{aside}</span>}
      </div>
      {description && <p className="k-field-desc">{description}</p>}
      {children}
      {error && <FormMessage>{error}</FormMessage>}
    </div>
  )
}

/** A validation message under a field. */
export function FormMessage({ children }: { children: ReactNode }) {
  return (
    <p className="k-field-msg" role="alert">
      {children}
    </p>
  )
}

type InputProps = Omit<ComponentProps<'input'>, 'size'> & {
  invalid?: boolean
  /** Sits inside the frame at the left (a currency sign). */
  start?: ReactNode
  end?: ReactNode
  /**
   * The control height (--control-h-sm, --control-h, --control-h-lg), the same scale as Select and Button: one size
   * per row; lg only on onboarding and the sign-in cards.
   */
  size?: 'sm' | 'md' | 'lg'
}

/**
 * A text input in the kit's frame. `start` sits inside the frame at the left (a currency sign), `end` at the right (a
 * unit, a button).
 */
export function Input({ invalid, start, end, size = 'md', className, ...rest }: InputProps) {
  return (
    <span className={cx('k-input', size !== 'md' && `k-input-${size}`, invalid && 'k-input-invalid', className)}>
      {start}
      <input aria-invalid={invalid || undefined} {...rest} />
      {end}
    </span>
  )
}

type DateInputProps = Omit<ComponentProps<'input'>, 'size' | 'type' | 'value' | 'onChange' | 'placeholder'> & {
  /** "YYYY-MM-DD", or "" for no day. */
  value: string
  onChange: (value: string) => void
  /** Shown while no day is picked. */
  placeholder?: string
  invalid?: boolean
  size?: 'sm' | 'md'
}

/**
 * A day field in the Input frame that shows the day the app's way ("Nov 14, 2026") whatever the browser's
 * language; a plain `<input type="date">` shows "tt.mm.jjjj" on a German Mac. The native field stays, see-through
 * over the frame, for the browser's calendar, min and max, forms and screen readers: a click, Enter, Space or
 * Alt+Down opens the calendar, Backspace or Delete clears the day.
 */
export function DateInput({
  value,
  onChange,
  placeholder,
  invalid,
  size = 'md',
  className,
  disabled,
  required,
  onClick,
  onKeyDown,
  ...rest
}: DateInputProps) {
  const t = useT()
  const open = (input: HTMLInputElement) => {
    try {
      input.showPicker()
    } catch {
      // Not allowed here (no user gesture, an older browser): the arrow keys still change the day.
    }
  }
  return (
    <span
      className={cx(
        'k-input k-date',
        size === 'sm' && 'k-input-sm',
        invalid && 'k-input-invalid',
        disabled && 'is-disabled',
        className,
      )}
    >
      <Icon name="calendar" size={size === 'sm' ? 13 : 14} />
      <span className={cx('k-date-text', !value && 'is-empty')} aria-hidden="true">
        {value ? dayFieldLabel(value) : (placeholder ?? t('common.dateInput.placeholder'))}
      </span>
      <input
        type="date"
        value={value}
        disabled={disabled}
        required={required}
        aria-invalid={invalid || undefined}
        onChange={e => onChange(e.target.value)}
        onClick={e => {
          onClick?.(e)
          if (!e.defaultPrevented) open(e.currentTarget)
        }}
        onKeyDown={e => {
          onKeyDown?.(e)
          if (e.defaultPrevented) return
          if (e.key === 'Enter' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown')) {
            e.preventDefault()
            open(e.currentTarget)
          } else if ((e.key === 'Backspace' || e.key === 'Delete') && !required) {
            e.preventDefault()
            onChange('')
          } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
            // Typed digits would go into the browser's hidden day, month and year parts, in its own order: off.
            e.preventDefault()
          }
        }}
        {...rest}
      />
    </span>
  )
}

/**
 * A multi-line text field. `dir="auto"`: a text in a right-to-left language (an Arabic greeting) shows in its own order,
 * with the Latin names in it where they belong; left-to-right text looks the same as without it.
 */
export function Textarea({ invalid, className, ...rest }: ComponentProps<'textarea'> & { invalid?: boolean }) {
  return (
    <textarea
      dir="auto"
      className={cx('ta', invalid && 'k-input-invalid', className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  )
}

type SecretProps = {
  id: string
  value: string
  onChange: (value: string) => void
  /** Last four characters of the stored secret: shows "•••• 1234 · Replace" until Replace is chosen. */
  storedLast4?: string | null
  placeholder?: string
  autoFocus?: boolean
  invalid?: boolean
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
}

/**
 * A secret (API key, token). Not type=password: browsers offer to save a password field as a login
 * and the key would end up in the password manager, so it is masked by CSS and can be shown.
 */
export function SecretInput({
  id,
  value,
  onChange,
  storedLast4,
  placeholder,
  autoFocus,
  invalid,
  onKeyDown,
}: SecretProps) {
  const t = useT()
  const [shown, setShown] = useState(false)
  const [replacing, setReplacing] = useState(!storedLast4)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (replacing && storedLast4) input.current?.focus()
  }, [replacing, storedLast4])

  if (!replacing) {
    return (
      <div className="k-secret-stored">
        <span className="k-secret-dots" id={id}>
          •••• {storedLast4}
        </span>
        <Button size="sm" variant="ghost" onClick={() => setReplacing(true)} autoFocus={autoFocus}>
          {t('common.action.replace')}
        </Button>
      </div>
    )
  }
  return (
    <Input
      ref={input}
      id={id}
      type="text"
      className={cx(!shown && 'k-secret')}
      {...NO_PASSWORD_MANAGER}
      // Typed exactly as given: no capital first letter or correction on phones (an iCloud app password is lower case).
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      autoFocus={autoFocus}
      invalid={invalid}
      value={value}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      end={
        <button
          type="button"
          className="k-input-btn"
          aria-pressed={shown}
          aria-label={shown ? t('common.secret.hide') : t('common.secret.show')}
          title={shown ? t('common.secret.hide') : t('common.secret.show')}
          onClick={() => setShown(s => !s)}
        >
          <Icon name={shown ? 'eyeOff' : 'eye'} size={14} />
        </button>
      }
    />
  )
}

export function Separator() {
  return <hr className="k-sep" />
}

/** ⌘S or ⌘↵ (Ctrl on Windows and Linux) submits the form, instead of the browser saving the page. */
export function onSaveKey(e: KeyboardEvent<HTMLFormElement>, canSave: boolean) {
  if (!(e.metaKey || e.ctrlKey) || (e.key.toLowerCase() !== 's' && e.key !== 'Enter')) return
  e.preventDefault()
  if (canSave) e.currentTarget.requestSubmit()
}

type SaveBarProps = {
  dirty: boolean
  saving?: boolean
  onCancel: () => void
  /** Why Save is off, e.g. a field is invalid. */
  disabled?: boolean
  label?: string
  /** Replaces "Unsaved changes", e.g. to say which sections have them. */
  note?: ReactNode
}

/** Cancel and Save, sticky at the bottom; shows only while there are changes. Submit the form to save. */
export function SaveBar({ dirty, saving, onCancel, disabled, label, note }: SaveBarProps) {
  const t = useT()
  if (!dirty && !saving) return null
  return (
    <div className="k-savebar" role="region" aria-label={t('common.unsaved')}>
      <span className="k-savebar-note">{note ?? t('common.unsaved')}</span>
      <Button variant="ghost" onClick={onCancel} disabled={saving} title={t('common.saveBar.undoTip')}>
        {t('common.action.cancel')}
      </Button>
      <Button
        busy={saving}
        type="submit"
        variant="primary"
        disabled={saving || disabled}
        shortcut={['⌘', 'S']}
        title={t('common.action.saveWithKey', { key: keysText('⌘S') })}
      >
        {saving ? t('common.action.saving') : (label ?? t('common.action.save'))}
      </Button>
    </div>
  )
}

export type DialogProps = {
  title: ReactNode
  description?: ReactNode
  /** Shown left of the title, e.g. a logo. */
  icon?: ReactNode
  onClose: () => void
  /** Buttons at the bottom. */
  footer?: ReactNode
  /** Makes body and footer one form: Enter in a field submits, ⌘S too. */
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void
  size?: 'sm' | 'md' | 'lg'
  children?: ReactNode
}

/**
 * Where a dialog's focus starts, given the element that has it now (null: leave it there). A field in the body keeps
 * it; else the first field, else the body's primary button; with neither (a dialog of words and buttons, such as a
 * provider with its keys stored), the dialog itself, so Esc and Tab still work inside it. A control in the footer
 * that took the focus itself (autoFocus) keeps it; the ✕ in the head never starts it (its focus ring stood out).
 */
export function dialogStart(box: HTMLElement, at: Element | null): HTMLElement | null {
  const body = box.querySelector('.k-dialog-body')
  if (at && body?.contains(at)) return null
  const first =
    body?.querySelector<HTMLElement>(':is(input, textarea):not(:disabled)') ??
    body?.querySelector<HTMLElement>('.k-btn-primary:not(:disabled)')
  if (first) return first
  return at && box.contains(at) && !at.closest('.k-dialog-head') ? null : box
}

/** A modal over the page. Esc, the ✕ or a click outside closes it; focus stays inside. */
export function Dialog({ title, description, icon, onClose, footer, onSubmit, size = 'md', children }: DialogProps) {
  const t = useT()
  const titleId = useId()
  const descId = useId()
  const box = useRef<HTMLDivElement>(null)
  // Focus starts in the first field (the backdrop's trap would pick the ✕, the first control in the DOM).
  useEffect(() => {
    if (box.current) dialogStart(box.current, document.activeElement)?.focus()
  }, [])
  function onKey(e: KeyboardEvent) {
    // ⌘S and ⌘↵ belong to this dialog (its form, or nothing): never to a page form the dialog opened from.
    if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.key !== 'Escape') return
    e.stopPropagation()
    onClose()
  }
  const content = (
    <>
      {Children.toArray(children).length > 0 && <div className="k-dialog-body">{children}</div>}
      {footer && <footer className="k-dialog-foot">{footer}</footer>}
    </>
  )
  // In document.body: a dialog opened from inside a page form (Settings › Assistant) must not be a form inside that
  // form in the DOM, or the browser submits the page form itself (a reload) instead of the dialog's. Without a page
  // body (server rendering in tests) it renders in place.
  const dialog = (
    <Backdrop onClose={onClose}>
      <div
        ref={box}
        className={cx('k-dialog', `k-dialog-${size}`)}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        onKeyDown={onKey}
        // In React's tree the dialog is still inside the page form: its submit must not reach the page's Save.
        onSubmit={e => {
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <header className="k-dialog-head">
          {icon}
          <div className="k-dialog-title">
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descId}>{description}</p>}
          </div>
          <Button
            size="sm"
            variant="ghost"
            icon="close"
            aria-label={t('common.action.close')}
            title={t('common.action.closeWithKey', { key: 'esc' })}
            onClick={onClose}
          />
        </header>
        {onSubmit ? (
          <form className="k-dialog-form" noValidate onSubmit={onSubmit} onKeyDown={e => onSaveKey(e, true)}>
            {content}
          </form>
        ) : (
          content
        )}
      </div>
    </Backdrop>
  )
  const host = typeof document === 'undefined' ? undefined : document.body
  return host ? createPortal(dialog, host) : dialog
}
