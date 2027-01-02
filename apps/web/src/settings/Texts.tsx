// Settings › Assistant › In-call SMS (LIN-941): the texts the assistant may send a caller during a call. Each is a
// fixed text with {variables} the assistant fills in, or one the assistant writes from the business's instruction.
// Every text goes out as "<business>: <text> Reply STOP to opt out, HELP for help." (the editor previews it). Shown
// only while a server admin has In-call SMS on for the workspace. Edited in place: a row opens into its editor (one
// at a time), "Add text" opens a new row at the bottom, delete acts at once with undo. Saved with assistant.update (a
// patch, so the list changes at once), the whole list each time.
import {
  storedTemplate,
  TEXT_BODY_MAX,
  TEXT_FINAL_MAX,
  TEXT_NAME_MAX,
  TEXT_TEMPLATES_MAX,
  type TextTemplateProblem,
  textContentProblem,
  textNameProblem,
} from '@linedesk/actions'
import type { Assistant, TextTemplate } from '@linedesk/db/types'
import { type MessageKey, msg } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useWorkspaces } from '../shell/WorkspaceSwitcher.tsx'
import { useRun } from '../store.tsx'
import { RadioCard } from '../ui/controls.tsx'
import { FormField, Input, Textarea } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { EditButton, List, ListEmpty, ListRow } from '../ui/list.tsx'
import type { Undoable } from './CallEmails.tsx'
import { Section } from './fields.tsx'
import { keysText } from '../ui/keyLabels.ts'

const PROBLEM_TEXT: Record<TextTemplateProblem, MessageKey> = {
  nameMissing: msg('settings.assistant.texts.problem.nameMissing'),
  nameTooLong: msg('settings.assistant.texts.problem.nameTooLong'),
  sameName: msg('settings.assistant.texts.problem.sameName'),
  bodyMissing: msg('settings.assistant.texts.problem.bodyMissing'),
  bodyTooLong: msg('settings.assistant.texts.problem.bodyTooLong'),
  instructionMissing: msg('settings.assistant.texts.problem.instructionMissing'),
  instructionTooLong: msg('settings.assistant.texts.problem.instructionTooLong'),
  controlChars: msg('settings.assistant.texts.problem.controlChars'),
  braces: msg('settings.assistant.texts.problem.braces'),
  variableName: msg('settings.assistant.texts.problem.variableName'),
  tooManyVariables: msg('settings.assistant.texts.problem.tooManyVariables'),
  urlHttps: msg('settings.assistant.texts.problem.urlHttps'),
  urlInvalid: msg('settings.assistant.texts.problem.urlInvalid'),
  urlTooLong: msg('settings.assistant.texts.problem.urlTooLong'),
  shortener: msg('settings.assistant.texts.problem.shortener'),
  linkVariable: msg('settings.assistant.texts.problem.linkVariable'),
}

const MODE_TEXT = {
  fixed: msg('settings.assistant.texts.modeShort.fixed'),
  assistant: msg('settings.assistant.texts.modeShort.assistant'),
} satisfies Record<TextTemplate['mode'], MessageKey>

/** The row whose editor is open: a text's id, `new` (the add row at the bottom), or none. */
type Open = string | 'new' | null

const newTextId = () => `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`

/** The workspace's name, as every text starts with it. */
function useBusinessName(workspaceId: string): string {
  return useWorkspaces()?.find(w => w.id === workspaceId)?.name ?? ''
}

export function Texts({
  assistant,
  canEdit,
  undoable,
  toast,
}: {
  assistant: Assistant
  canEdit: boolean
  undoable?: Undoable
  toast: (text: string) => void
}) {
  const t = useT()
  const run = useRun()
  const texts = assistant.text_templates ?? []
  const business = useBusinessName(assistant.workspace_id)
  const [open, setOpen] = useState<Open>(null)
  const save = (next: TextTemplate[]) =>
    void run('assistant.update', { assistantId: assistant.id, text_templates: next })
  const full = texts.length >= TEXT_TEMPLATES_MAX
  const takenBesides = (id: string | null) => texts.filter(x => x.id !== id).map(x => x.name.toLowerCase())

  function remove(text: TextTemplate) {
    if (open === text.id) setOpen(null)
    save(texts.filter(x => x.id !== text.id))
    const label = t('settings.assistant.texts.removed', { name: text.name })
    const restore = () => save(texts)
    if (undoable) undoable(label, '', restore)
    else toast(label)
  }

  const editor = (text: TextTemplate | null) => (
    <TextEditor
      key={text?.id ?? 'new'}
      text={text}
      taken={takenBesides(text?.id ?? null)}
      business={business}
      onCancel={() => setOpen(null)}
      onSave={next => {
        save(text ? texts.map(x => (x.id === text.id ? next : x)) : [...texts, next])
        setOpen(null)
      }}
    />
  )

  return (
    <Section
      id="as-texts"
      learnMore="in-call-sms"
      title={t('settings.assistant.texts.title')}
      description={t('settings.assistant.texts.description', { name: assistant.name })}
      actions={
        canEdit && (
          <Button
            size="sm"
            icon="plus"
            onClick={() => setOpen('new')}
            disabled={full || open === 'new'}
            title={
              full
                ? t('settings.assistant.texts.full', { max: TEXT_TEMPLATES_MAX })
                : t('settings.assistant.texts.addTip')
            }
          >
            {t('settings.assistant.texts.add')}
          </Button>
        )
      }
    >
      <List label={t('settings.assistant.texts.title')}>
        {texts.length === 0 && open !== 'new' && <ListEmpty>{t('settings.assistant.texts.empty')}</ListEmpty>}
        {texts.map(text => (
          <ListRow
            key={text.id}
            className={open === text.id ? 'txt-row is-open' : 'txt-row'}
            title={text.name}
            sub={
              open === text.id
                ? undefined
                : `${t(MODE_TEXT[text.mode])} · ${text.mode === 'fixed' ? text.body : text.instruction}`
            }
            actions={
              canEdit && (
                <>
                  {open !== text.id && <EditButton name={text.name} onClick={() => setOpen(text.id)} />}
                  {/* At once, with Undo in the toast (no second click to confirm). */}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    aria-label={t('common.list.delete', { name: text.name })}
                    title={t('common.list.delete', { name: text.name })}
                    onClick={() => remove(text)}
                  />
                </>
              )
            }
            below={open === text.id && editor(text)}
          />
        ))}
        {open === 'new' && (
          <ListRow className="txt-row is-open" title={t('settings.assistant.texts.newRow')} below={editor(null)} />
        )}
      </List>
    </Section>
  )
}

/**
 * One text's editor, in its row: name, mode, the words (a fixed text or an instruction), the preview of the whole text
 * the caller gets, Cancel and Save. Enter in the name or ⌘/Ctrl+Enter saves, Esc cancels.
 */
function TextEditor({
  text,
  taken,
  business,
  onCancel,
  onSave,
}: {
  text: TextTemplate | null
  /** The other texts' names, lower case: a name is used once. */
  taken: string[]
  business: string
  onCancel: () => void
  onSave: (text: TextTemplate) => void
}) {
  const t = useT()
  const [name, setName] = useState(text?.name ?? '')
  const [mode, setMode] = useState<TextTemplate['mode']>(text?.mode ?? 'fixed')
  // Each mode keeps its own words while the switch goes back and forth.
  const [body, setBody] = useState(text?.body ?? '')
  const [instruction, setInstruction] = useState(text?.instruction ?? '')
  const [tried, setTried] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => nameRef.current?.focus(), [])
  const fixed = mode === 'fixed'
  const words = fixed ? body : instruction
  const nameCode = textNameProblem(name) ?? (taken.includes(name.trim().toLowerCase()) ? 'sameName' : null)
  const nameProblem = nameCode ? t(PROBLEM_TEXT[nameCode]) : null
  const contentCode = textContentProblem({ mode, body, instruction })
  const contentProblem = contentCode ? t(PROBLEM_TEXT[contentCode]) : null
  const id = text?.id ?? 'new'

  function submit() {
    setTried(true)
    if (nameProblem || contentProblem) return
    onSave(storedTemplate({ id: text?.id ?? newTextId(), name, mode, body, instruction }))
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.target === nameRef.current)) {
      // Also keeps Enter from sending the page's own form.
      e.preventDefault()
      e.stopPropagation()
      submit()
    }
  }

  const preview = t('settings.assistant.texts.previewFrame', {
    business,
    body: fixed ? body.trim().replaceAll('{business}', business) : t('settings.assistant.texts.previewWritten'),
  })
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Enter, ⌘/Ctrl+Enter and Esc for the fields inside
    <div className="txt-editor" onKeyDown={onKeyDown}>
      <FormField
        id={`tx-name-${id}`}
        label={t('settings.assistant.texts.name')}
        aside={t('settings.assistant.texts.nameAside')}
        error={tried ? nameProblem : null}
      >
        <Input
          id={`tx-name-${id}`}
          ref={nameRef}
          value={name}
          maxLength={TEXT_NAME_MAX}
          placeholder={t('settings.assistant.texts.namePlaceholder')}
          invalid={tried && !!nameProblem}
          onChange={e => setName(e.target.value)}
        />
      </FormField>
      <div className="k-radios" role="radiogroup" aria-label={t('settings.assistant.texts.mode.label')}>
        <RadioCard
          name={`tx-mode-${id}`}
          checked={fixed}
          onPick={() => setMode('fixed')}
          title={t('settings.assistant.texts.mode.fixed')}
          description={t('settings.assistant.texts.mode.fixedHelp')}
        />
        <RadioCard
          name={`tx-mode-${id}`}
          checked={!fixed}
          onPick={() => setMode('assistant')}
          title={t('settings.assistant.texts.mode.assistant')}
          description={t('settings.assistant.texts.mode.assistantHelp')}
        />
      </div>
      <FormField
        id={`tx-words-${id}`}
        label={fixed ? t('settings.assistant.texts.body') : t('settings.assistant.texts.instruction')}
        description={fixed ? t('settings.assistant.texts.bodyHint') : t('settings.assistant.texts.instructionHint')}
        aside={t('settings.assistant.texts.length', { count: words.trim().length, max: TEXT_BODY_MAX })}
        error={tried ? contentProblem : null}
      >
        <Textarea
          id={`tx-words-${id}`}
          rows={3}
          value={words}
          maxLength={TEXT_BODY_MAX}
          placeholder={
            fixed ? t('settings.assistant.texts.bodyPlaceholder') : t('settings.assistant.texts.instructionPlaceholder')
          }
          invalid={tried && !!contentProblem}
          onChange={e => (fixed ? setBody(e.target.value) : setInstruction(e.target.value))}
        />
      </FormField>
      <div className="txt-preview" aria-live="polite">
        <span className="txt-preview-label">
          {t('settings.assistant.texts.preview')}
          {fixed && ` · ${t('settings.assistant.texts.length', { count: preview.length, max: TEXT_FINAL_MAX })}`}
        </span>
        <p className={fixed ? undefined : 'txt-preview-written'}>{preview}</p>
      </div>
      <div className="txt-editor-actions">
        <Button
          size="sm"
          variant="ghost"
          onClick={onCancel}
          title={t('settings.assistant.texts.cancelTip', { key: 'Esc' })}
        >
          {t('common.action.cancel')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={submit}
          title={t('common.action.saveWithKey', { key: keysText('⌘↵') })}
        >
          {t('common.action.save')}
        </Button>
      </div>
    </div>
  )
}
