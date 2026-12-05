// Settings pages build on the kit's form pieces (ui/form.tsx); these keep the short names they use.

import { useT } from '@linedesk/i18n/react'
import { type ReactNode, useCallback, useState } from 'react'
import type { HelpArticle } from '../help.ts'
import { LinkButton } from '../ui/AppLink.tsx'
import type { SelectOption } from '../ui/controls.tsx'
import { Card, Input, Textarea } from '../ui/form.tsx'
import type { HelpContent } from '../ui/HelpTip.tsx'
import { Note } from '../ui/kit.tsx'
import { Skeleton, SkeletonFields } from '../ui/LoadStates.tsx'
import { useReadOnlySection } from './readOnly.ts'

type SectionProps = {
  id: string
  /** None: a card with only its fields, where the field labels say enough. */
  title?: string
  /** One short line. */
  description?: ReactNode
  /** Secondary detail, behind a (?) next to the title. */
  help?: HelpContent
  /** The help article about this section (help.ts). */
  learnMore?: HelpArticle
  actions?: ReactNode
  children: ReactNode
}

export function Section({ id, title, description, help, learnMore, actions, children }: SectionProps) {
  return (
    <Card
      id={id}
      className="st-sec"
      title={title}
      description={description}
      help={help}
      learnMore={learnMore}
      actions={actions}
    >
      {children}
    </Card>
  )
}

/**
 * For someone who can't change a section (a member, support access): one quiet note at its top, instead of the reason
 * under every field.
 */
export function ReadOnlyNote() {
  return <Note tone="info">{useReadOnlySection()}</Note>
}

type TextProps = {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
  invalid?: boolean
  disabled?: boolean
}

/** `size` as on Input: "sm" in a row of small selects and buttons (one height per row). */
export function TextInput({
  id,
  value,
  onChange,
  placeholder,
  label,
  invalid,
  disabled,
  size,
}: TextProps & { size?: 'sm' | 'md' }) {
  return (
    <Input
      id={id}
      size={size}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      invalid={invalid}
      disabled={disabled}
      onChange={e => onChange(e.target.value)}
    />
  )
}

export function TextArea({ id, value, onChange, placeholder, label, tall, invalid }: TextProps & { tall?: boolean }) {
  return (
    <Textarea
      id={id}
      className={tall ? 'ta-tall' : undefined}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      invalid={invalid}
      onChange={e => onChange(e.target.value)}
    />
  )
}

/**
 * A settings card whose title is not known yet (a whole section waits for data): the card itself, a short
 * grey title and `fields` labelled controls, each as tall as a FormField with its input.
 */
export function SkeletonSection({ fields = 2 }: { fields?: number }) {
  return (
    <Card className="st-sec">
      <Skeleton shape="title" />
      <SkeletonFields fields={fields} />
    </Card>
  )
}

/** An open/closed state (an Advanced disclosure) remembered in this browser; works without storage too. */
export function useRemembered(key: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  const remember = useCallback(
    (next: boolean) => {
      setOpen(next)
      try {
        localStorage.setItem(key, next ? '1' : '0')
      } catch {
        // Storage blocked: it is just not remembered.
      }
    },
    [key],
  )
  return [open, remember]
}

/**
 * The options of a field that follows the workspace's country, the country's own one marked: "Eastern Time (country
 * default)". The mark stays whether the field follows or was set by hand; none while the country's value is unknown.
 */
export function countryDefaultOptions<T extends string>(
  options: readonly SelectOption<T>[],
  countryDefault: T | null | undefined,
  t: ReturnType<typeof useT>,
): SelectOption<T>[] {
  return options.map(o =>
    countryDefault != null && o.value === countryDefault
      ? { ...o, label: t('settings.follows.countryDefaultOption', { value: o.label }) }
      : o,
  )
}

/** What a setting that follows another one follows: the workspace's country. */
export type FollowsSource = 'country'

type FollowsLineProps = {
  source: FollowsSource
  /** The value follows its source now; false: set by hand. */
  follows: boolean
  /** What the source gives now: the country's ("Eastern Time"). */
  sourceDefault: string
  /** The line names what follows, for a field of more than one part (the appointment value's currency). */
  what?: 'currency'
  /** Goes back to following; none: the viewer can't change it, and the line says what the default is instead. */
  onReset?: () => void
  /** In a SettingRow: a span under its description. */
  inline?: boolean
  /** The field's control: it gets the focus after the reset (the reset button itself goes away). */
  controlId?: string
}

/**
 * The one line for every setting whose value comes from another setting until someone sets it by hand
 * (docs/design-principles.md, help text). A value that follows the workspace's country has no line: its option says
 * "(country default)" instead (countryDefaultOptions). Set by hand: "Set by hand · Use country default (Eastern
 * Time)", the reset one click.
 * Under the field, in the muted helper style, never a badge or a colour.
 */
export function FollowsLine({ follows, sourceDefault, what, onReset, inline, controlId }: FollowsLineProps) {
  const t = useT()
  const reset = () => {
    onReset?.()
    if (controlId) setTimeout(() => document.getElementById(controlId)?.focus(), 0)
  }
  // Following the country: the picked option already says "(country default)", nothing more to say.
  if (follows) return null
  const body = (
    <>
      {t('settings.follows.setByHand', { what: what ?? 'value' })}
      <span aria-hidden="true"> · </span>
      {onReset ? (
        <LinkButton onClick={reset}>{t('settings.follows.useCountry', { value: sourceDefault })}</LinkButton>
      ) : (
        t('settings.follows.countryDefault', { value: sourceDefault })
      )}
    </>
  )
  return inline ? (
    <span className="help follows-line">{body}</span>
  ) : (
    <p className="k-field-desc follows-line">{body}</p>
  )
}
