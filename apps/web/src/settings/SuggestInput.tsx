// A text field with suggestions under it that never takes over the field: what is typed stays, a suggestion only
// fills it faster (the business address from Google Places, the carrier's areas in the number request form). Built
// like AreaCodeInput (the same list in the top layer): arrow keys move, Enter picks, Esc closes the list; the field
// owns those keys while the list is open, so none reaches the app's shortcuts.
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Input } from '../ui/form.tsx'
import { useActiveOptionInView, useAnchoredList } from '../ui/floating.ts'
import { cx, Icon } from '../ui/kit.tsx'

export type Suggestion = { key: string; label: string; detail?: string }

type Props = {
  id: string
  value: string
  /** Typed: the text as it is (free typing always works). */
  onText: (text: string) => void
  suggestions: readonly Suggestion[]
  /** A suggestion was picked (click or Enter). */
  onPick: (suggestion: Suggestion) => void
  /** The suggestion the field holds now, marked in the list. */
  picked?: string
  /** The list's name for screen readers. */
  listLabel: string
  invalid?: boolean
  placeholder?: string
  autoComplete?: string
  /** A quiet line at the end of the open list (where the suggestions come from). */
  footer?: ReactNode
  /** Opens on focus or a click while there are suggestions (a pick list); off: only typing opens it. */
  openOnFocus?: boolean
  /** A chevron at the end, for a field that is mostly picked from (the area). */
  chevron?: boolean
}

export function SuggestInput({
  id,
  value,
  onText,
  suggestions,
  onPick,
  picked,
  listLabel,
  invalid,
  placeholder,
  autoComplete = 'off',
  footer,
  openOnFocus = false,
  chevron = false,
}: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const shown = open && suggestions.length > 0
  useAnchoredList(shown, root, list, { match: true })
  const pointAt = useActiveOptionInView(shown, listId, active, setActive)

  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  // New suggestions: none highlighted, so Enter still sends the form until an arrow key picks one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the list changes, which is what it resets for
  useEffect(() => setActive(-1), [suggestions])

  function pick(s: Suggestion) {
    setOpen(false)
    onPick(s)
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!suggestions.length) return
      e.preventDefault()
      e.stopPropagation()
      if (!open) return setOpen(true)
      setActive(i => (e.key === 'ArrowDown' ? Math.min(suggestions.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1)))
    } else if (e.key === 'Enter' && shown && suggestions[active]) {
      e.preventDefault()
      e.stopPropagation()
      pick(suggestions[active])
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    } else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <div className={cx('k-select', 'cn-pick', shown && 'open')} ref={root}>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        invalid={invalid}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && suggestions[active] ? `${listId}-${active}` : undefined}
        onFocus={() => openOnFocus && setOpen(true)}
        onClick={() => openOnFocus && setOpen(true)}
        onChange={e => {
          onText(e.target.value)
          setOpen(true)
        }}
        onKeyDown={onKey}
        end={chevron ? <Icon name="down" size={14} /> : undefined}
      />
      {shown && (
        <div
          ref={list}
          id={listId}
          popover="manual"
          role="listbox"
          aria-label={listLabel}
          className="k-select-list cn-list k-float"
        >
          {suggestions.map((s, i) => (
            <div
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={s.key === picked}
              className={cx('k-select-opt', i === active && 'active')}
              onMouseEnter={() => pointAt(i)}
              // Keeps the focus in the field, so the list does not close before the click.
              onMouseDown={e => e.preventDefault()}
              onClick={() => pick(s)}
            >
              <span className="k-select-opt-t">
                <span className="k-select-opt-l">{s.label}</span>
                {s.detail && <small>{s.detail}</small>}
              </span>
              {s.key === picked && <Icon name="check" size={14} />}
            </div>
          ))}
          {footer && <div className="cn-empty">{footer}</div>}
        </div>
      )}
    </div>
  )
}
