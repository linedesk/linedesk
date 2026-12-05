// One line per setting in its own card, as on Server admin › Features (LIN-810), Call quality, Sign-up & access,
// Billing and Workspace and User settings (LIN-837): a SettingRow (its name, what it does, its state as a badge) with
// Change opening its settings in place. The settings are the cards they always were, shown without their own title
// (CardInline). A line that opens a page of its own is a `LinkLine`; an area's label above its lines a `LineGroup`.
import { useT } from '@linedesk/i18n/react'
import { type ReactNode, useId, useState } from 'react'
import { CardInline } from './form.tsx'
import { type HelpContent, HelpTip, helpContent } from './HelpTip.tsx'
import { Badge, Button, cx } from './kit.tsx'
import { Skeleton } from './LoadStates.tsx'
import { SettingRow, type SettingRowProps } from './SettingRow.tsx'

/**
 * A line's state in a word or two; null while it loads. `danger` for a state that needs the admin (sign-up closed),
 * `warning` for one that needs a look soon (bills owing money). `value`: not a status but a value (a language, a number
 * of days, an amount), shown as grey text instead of a badge (badges are only for status).
 */
export type LineState = { text: string; on: boolean; danger?: boolean; warning?: boolean; value?: boolean } | null

const stateTone = (state: NonNullable<LineState>) =>
  state.danger ? 'danger' : state.warning ? 'warning' : state.on ? 'ok' : 'neutral'

type HeadProps = {
  title: string
  summary: ReactNode
  help?: HelpContent
  /** `undefined`: a line with no state of its own (no badge, no skeleton). */
  state: LineState | undefined
  action: ReactNode
}

/** The line itself: a SettingRow with its state as a badge and its button at the right. */
function LineHead({ title, summary, help, state, action }: HeadProps) {
  return (
    <SettingRow
      title={title}
      description={summary}
      help={help}
      control={
        <>
          {state?.value ? (
            <span className="k-setrow-value">{state.text}</span>
          ) : state ? (
            <Badge tone={stateTone(state)}>{state.text}</Badge>
          ) : (
            state === null && <Skeleton width={72} height={20} className="sk-round" />
          )}
          {action}
        </>
      }
    />
  )
}

type LineProps = {
  title: string
  summary: ReactNode
  help?: HelpContent
  /** `undefined`: a line with no state of its own (Export calls). */
  state: LineState | undefined
  open: boolean
  onToggle: () => void
  /** A line that only shows numbers (Reply delay, Flagged calls) opens with Show, not Change. */
  view?: boolean
  /** The button's word when it is neither Change nor Show (Export calls: Export). */
  label?: string
  children: ReactNode
}

/** One line: its name, what it does and its state; Change (or Show) opens its settings under the line, Close folds them. */
export function FeatureLine({ title, summary, help, state, open, onToggle, view, label, children }: LineProps) {
  const t = useT()
  const bodyId = useId()
  return (
    <section className="k-card k-feature" aria-label={title}>
      <LineHead
        title={title}
        summary={summary}
        help={help}
        state={state}
        action={
          <Button
            size="sm"
            variant={open ? 'ghost' : 'secondary'}
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
          >
            {open
              ? t('admin.features.close')
              : (label ?? (view ? t('admin.features.show') : t('admin.features.change')))}
          </Button>
        }
      />
      {open && (
        <div id={bodyId} className="k-feature-body">
          <CardInline.Provider value={true}>{children}</CardInline.Provider>
        </div>
      )}
    </section>
  )
}

type LinkLineProps = Omit<HeadProps, 'action'> & {
  /** The page the line opens (a hash link, so ⌘-click opens a new tab). */
  href: string
  /** The button's word: Open, or what the page is for (Connect, Change). */
  label: string
}

/** A line that opens a page of its own instead of settings in place (Billing's parts): its button is a link. */
export function LinkLine({ href, label, ...head }: LinkLineProps) {
  return (
    <section className="k-card k-feature" aria-label={head.title}>
      <LineHead
        {...head}
        action={
          <a className="k-btn k-btn-secondary k-btn-sm" href={href}>
            <span>{label}</span>
          </a>
        }
      />
    </section>
  )
}

/**
 * An area's label above its lines or cards (Phone, Voice, …; Providers' categories, the Prompt's groups): quiet words,
 * never capitals. `after`: a status in normal weight after the label; `help`: a (?) at the end.
 */
export function LineGroup({
  id,
  children,
  after,
  help,
  as: Tag = 'h3',
}: {
  /** For a group that names its section (`aria-labelledby`). */
  id?: string
  children: ReactNode
  after?: ReactNode
  help?: HelpContent
  as?: 'h2' | 'h3'
}) {
  return (
    <Tag id={id} className="k-line-group">
      {after || help ? <span>{children}</span> : children}
      {after && <span className="k-line-group-after">{after}</span>}
      {help && <HelpTip {...helpContent(help)} />}
    </Tag>
  )
}

/** Which lines of a page are open; `first` opens some on arrival (a link to one setting). */
export function useOpenLines<Id extends string>(first: readonly Id[] = []) {
  const [open, setOpen] = useState<ReadonlySet<Id>>(() => new Set(first))
  return (id: Id) => ({
    open: open.has(id),
    onToggle: () =>
      setOpen(prev => {
        const next = new Set(prev)
        if (!next.delete(id)) next.add(id)
        return next
      }),
  })
}

export const onOff = (on: boolean | undefined, t: ReturnType<typeof useT>): LineState =>
  on === undefined ? null : { text: on ? t('admin.features.on') : t('admin.features.off'), on }

type ListLineProps = Omit<SettingRowProps, 'control' | 'as' | 'className'> & {
  open: boolean
  onToggle: () => void
  /** Close or Esc while open, when it does more than fold (a new transfer contact with nothing in it goes away). */
  onClose?: () => void
  /** The button's word when closed: Change, or what opening it is for (Answer, Review). */
  label?: string
  /** The button's name for screen readers when the row's title alone doesn't say it ("Change Mike Brennan"). */
  buttonLabel?: string
  buttonId?: string
  /** Controls before the button (status badges) and after it (the row's switch, at the right end). */
  before?: ReactNode
  after?: ReactNode
  className?: string
  children: ReactNode
}

/**
 * A FeatureLine as one row of a list inside a card (a transfer contact, a question and its answer): the same row and
 * Change/Close, its settings opening under it; rows divided by hairlines, no card of its own (no cards in cards).
 */
export function ListLine({
  open,
  onToggle,
  onClose,
  label,
  buttonLabel,
  buttonId,
  before,
  after,
  className,
  children,
  ...row
}: ListLineProps) {
  const t = useT()
  const bodyId = useId()
  const close = onClose ?? onToggle
  return (
    <div
      role="group"
      aria-label={typeof row.title === 'string' ? row.title : undefined}
      className={cx('k-list-line', open && 'is-open', className)}
      onKeyDown={e => {
        // Esc closes the open row (a list or menu inside it closes first and marks the key as handled).
        if (e.key !== 'Escape' || !open || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <SettingRow
        {...row}
        control={
          <>
            {before}
            <Button
              id={buttonId}
              size="sm"
              variant={open ? 'ghost' : 'secondary'}
              aria-expanded={open}
              aria-controls={bodyId}
              aria-label={open ? undefined : buttonLabel}
              onClick={open ? close : onToggle}
            >
              {open ? t('admin.features.close') : (label ?? t('admin.features.change'))}
            </Button>
            {after}
          </>
        }
      />
      {open && (
        <div id={bodyId} className="k-feature-body">
          {children}
        </div>
      )}
    </div>
  )
}
