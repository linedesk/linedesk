// The text editor of the template model (LIN-964): a plain textarea over a copy of its text that marks the
// `{{variables}}` (known ones grey, unknown ones underlined, the two slot lines in their own colour), and a list of the
// variables that opens when `{{` is typed (or with Insert variable). The textarea grows with its text; the box scrolls.
import { useT } from '@linedesk/i18n/react'
import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import { Button, cx } from '../ui/kit.tsx'
import { promptTokens, variableQuery } from './promptDraft.ts'

export type PickerVariable = { name: string; group: 'slot' | 'own' | 'call'; hint?: string }

type Props = {
  id: string
  value: string
  onChange: (value: string) => void
  label: string
  /** The names that are filled in (own and call variables); every other `{{name}}` is marked unknown. */
  known: ReadonlySet<string>
  /** Mark `{{presets}}` and `{{global_instructions}}` lines as slots (the assistant prompt only). */
  slots?: boolean
  /** What the `{{` list offers; none: no list and no Insert variable. */
  variables?: readonly PickerVariable[]
  placeholder?: string
  disabled?: boolean
  /** The box's height before it scrolls. */
  tall?: boolean
}

export function PromptEditor({
  id,
  value,
  onChange,
  label,
  known,
  slots,
  variables,
  placeholder,
  disabled,
  tall,
}: Props) {
  const t = useT()
  const area = useRef<HTMLTextAreaElement>(null)
  const [query, setQuery] = useState<{ start: number; typed: string } | null>(null)
  const [active, setActive] = useState(0)
  const tokens = useMemo(() => promptTokens(value, known, !!slots), [value, known, slots])
  const matches = useMemo(
    () => (query && variables ? variables.filter(v => v.name.startsWith(query.typed)) : []),
    [query, variables],
  )

  const look = (el: HTMLTextAreaElement) => {
    if (!variables) return
    const q = el.selectionStart === el.selectionEnd ? variableQuery(el.value, el.selectionStart) : null
    setQuery(q)
    if (q?.typed !== query?.typed) setActive(0)
  }

  function insert(name: string) {
    const el = area.current
    if (!el || !query) return
    const end = el.selectionStart
    // A `}}` right after the caret (typed before) is kept as the variable's end.
    const after = value.slice(end).startsWith('}}') ? end + 2 : end
    const next = `${value.slice(0, query.start)}{{${name}}}${value.slice(after)}`
    const caret = query.start + name.length + 4
    onChange(next)
    setQuery(null)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!query || !matches.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      insert(matches[Math.min(active, matches.length - 1)]!.name)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setQuery(null)
    }
  }

  function openPicker() {
    const el = area.current
    if (!el) return
    const at = el.selectionStart ?? value.length
    const next = `${value.slice(0, at)}{{${value.slice(el.selectionEnd ?? at)}`
    onChange(next)
    setQuery({ start: at, typed: '' })
    setActive(0)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(at + 2, at + 2)
    })
  }

  // i18n-dynamic: settings.prompt.editor.*
  const groupLabel = {
    slot: t('settings.prompt.editor.slot'),
    own: t('settings.prompt.editor.own'),
    call: t('settings.prompt.editor.call'),
  }
  return (
    <div className="pe">
      <div className={cx('pe-box', tall && 'pe-tall', disabled && 'is-disabled')}>
        <div className="pe-layers">
          <div className="pe-hl" aria-hidden="true">
            {tokens.map((tok, i) =>
              tok.kind === 'text' ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one text, rebuilt on each change
                <span key={i}>{tok.text}</span>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one text, rebuilt on each change
                <mark key={i} className={`pe-${tok.kind}`}>
                  {tok.text}
                </mark>
              ),
            )}
            {/* A last empty line still takes its height. */}
            {'\u200b'}
          </div>
          <textarea
            id={id}
            ref={area}
            className="pe-ta"
            value={value}
            aria-label={label}
            placeholder={placeholder}
            disabled={disabled}
            spellCheck={false}
            onChange={e => {
              onChange(e.target.value)
              look(e.target)
            }}
            onKeyDown={onKeyDown}
            onKeyUp={e => {
              if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) look(e.currentTarget)
            }}
            onClick={e => look(e.currentTarget)}
            onBlur={() => setTimeout(() => setQuery(null), 150)}
          />
        </div>
      </div>
      {variables && query && (
        <div className="pe-picker" role="listbox" aria-label={t('settings.prompt.editor.pickerLabel')}>
          {matches.length ? (
            matches.map((v, i) => (
              <button
                key={v.name}
                type="button"
                role="option"
                aria-selected={i === active}
                className={cx('pe-option', i === active && 'is-active')}
                onMouseDown={e => e.preventDefault()}
                onClick={() => insert(v.name)}
              >
                <code className={`pe-${v.group === 'slot' ? 'slot' : 'variable'}`}>{`{{${v.name}}}`}</code>
                <span className="pe-option-hint">{v.hint ?? ''}</span>
                <span className="pe-option-group">{groupLabel[v.group]}</span>
              </button>
            ))
          ) : (
            <div className="pe-option is-empty">{t('settings.prompt.editor.noMatch')}</div>
          )}
        </div>
      )}
      {variables && (
        <div className="pe-bar">
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            onMouseDown={e => e.preventDefault()}
            onClick={openPicker}
            title={t('settings.prompt.editor.insertTip')}
          >
            {t('settings.prompt.editor.insert')} <code className="pe-braces">{'{{ }}'}</code>
          </Button>
        </div>
      )}
    </div>
  )
}
