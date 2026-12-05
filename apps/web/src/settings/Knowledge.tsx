// Settings › Assistant › Business info (LIN-724): About the business as two parts, the business's own text (edited
// under Prompt › Global instructions since LIN-964, useBusinessText) and the questions and answers (aboutModel.ts), with Try a question, a health check and an editor in a side panel. The
// assistant still reads one text (draft.instructions, saved with Save); Write with help (WriteWithHelp.tsx) drafts it.
// Questions callers asked that it could not answer are the first rows, "No answer yet" (OpenQuestions.tsx, LIN-797).
import { INSTRUCTIONS_MAX, type KnowledgeImproveData, type QuestionGroup } from '@linedesk/actions'
import type { Assistant } from '@linedesk/db/types'
import { useT } from '@linedesk/i18n/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fmt } from '../i18n/format.ts'
import { Input, Textarea, FormField } from '../ui/form.tsx'
import { LinkButton } from '../ui/AppLink.tsx'
import { Badge, Button, cx, Icon } from '../ui/kit.tsx'
import { ListLine } from '../ui/FeatureLine.tsx'
import {
  type AboutIssue,
  type AboutParts,
  type AboutQuestion,
  answeredFrom,
  checkAbout,
  draftKey,
  joinAbout,
  keyAfter,
  newQuestion,
  parseAbout,
  shownText,
  withAnswered,
  written,
} from './aboutModel.ts'
import type { Draft } from './assistantDraft.ts'
import { Section } from './fields.tsx'
import { hasKnowledge } from './knowledgeModel.ts'
import { callAction } from './settings-api.ts'
import { WriteWithHelp } from './WriteWithHelp.tsx'
import { OpenQuestionRow, useOpenQuestions } from './OpenQuestions.tsx'
import { SuggestedRow, useSuggestions } from './SuggestedQuestions.tsx'
import { ListEmpty } from '../ui/list.tsx'
import { GlobalMovedNote } from './Prompt.tsx'
import './knowledge.css'

type Props = {
  assistant: Assistant
  draft: Draft
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void
  replace: (next: Draft) => void
  canEdit: boolean
  toast: (text: string) => void
}

const count = (n: number) => fmt().number(n)
/** The length shows only from this share of the limit on: below it, the number says nothing worth reading. */
const COUNT_FROM = 0.8
// i18n-dynamic: settings.knowledge.issue.*
/** Whether a text has what is searched for (nothing searched: every text). */
const matchesSearch = (text: string, search: string) =>
  !search.trim() || text.toLowerCase().includes(search.trim().toLowerCase())
/** The open-row key of an open question group, apart from the rows' own keys. */
const openKey = (g: QuestionGroup) => `open:${g.questionId}`
/** Long lists show this many suggestions and answers until Show more (LIN-809). */
const SUGGESTIONS_FIRST = 4
const ANSWERS_FIRST = 10
/** Search shows only from this many questions on; fewer fit on the screen. */
const SEARCH_FROM = 6
const issuesOf = (issues: AboutIssue[], key: string) => issues.filter(i => i.key === key)

/** A field's text as typed, spaces and line breaks included, while the stored value is the same text (shownText). */
function useTyped(stored: string, kind: 'line' | 'text'): [string, (typed: string) => void] {
  const [typed, setTyped] = useState(stored)
  return [shownText(typed, stored, kind), setTyped]
}

export function Knowledge(props: Props) {
  const t = useT()
  const { draft, set, canEdit } = props
  const empty = !hasKnowledge(draft)
  const name = draft.name.trim() || t('settings.knowledge.theAssistant')
  const [helping, setHelping] = useState(false)
  const parts = useMemo(() => parseAbout(draft.instructions), [draft.instructions])
  // Rows added on the page that have no text yet: not in the About text until they have a question and an answer.
  const [drafts, setDrafts] = useState<AboutQuestion[]>([])
  const all: AboutParts = { ...parts, questions: [...parts.questions, ...drafts] }
  const update = (next: AboutParts) => {
    set('instructions', joinAbout(next))
    setDrafts(next.questions.filter(q => !written(q)).map(q => ({ ...q, key: draftKey(q.key) })))
  }
  return (
    <Section
      learnMore="business-info"
      id="as-instructions"
      title={t('settings.knowledge.title')}
      description={empty ? t('settings.knowledge.emptyDescription') : t('settings.knowledge.aboutHint', { name })}
      actions={
        <Button
          size="sm"
          variant={empty ? 'primary' : 'secondary'}
          icon="spark"
          disabled={!canEdit}
          onClick={() => setHelping(true)}
          title={t('settings.knowledge.writeWithHelpTip')}
        >
          {t('settings.knowledge.writeWithHelp')}
        </Button>
      }
      help={t('settings.knowledge.help', { name })}
    >
      <GlobalMovedNote assistantId={props.assistant.id} name={name} />
      <Questions {...props} parts={all} update={update} name={name} addDraft={q => setDrafts(d => [...d, q])} />
      {draft.instructions.trim().length >= INSTRUCTIONS_MAX * COUNT_FROM && (
        <span className="help kn-total">
          {t('settings.knowledge.length', {
            count: count(draft.instructions.trim().length),
            max: count(INSTRUCTIONS_MAX),
          })}
        </span>
      )}
      {helping && <WriteWithHelp {...props} onClose={() => setHelping(false)} />}
    </Section>
  )
}

// --- What the assistant should know ---------------------------------------------------------

/**
 * The business's own text (everything but the question lines): Prompt › Global instructions edits it (LIN-964).
 * Returns the text as typed and its setter, which writes it back into the business info with the question lines.
 */
export function useBusinessText(
  instructions: string,
  set: (key: 'instructions', value: string) => void,
): [string, (text: string) => void] {
  const parts = useMemo(() => parseAbout(instructions), [instructions])
  const [text, setText] = useTyped(parts.profile, 'text')
  return [
    text,
    v => {
      setText(v)
      set('instructions', joinAbout({ ...parts, profile: v }))
    },
  ]
}

// --- Questions and answers -----------------------------------------------------------------

type QuestionsProps = Props & {
  parts: AboutParts
  update: (p: AboutParts) => void
  name: string
  addDraft: (q: AboutQuestion) => void
}

/** What the list shows: everything, or only one kind (the chips; one at a time). */
type Filter = 'open' | 'suggested' | 'check' | null

function Questions(props: QuestionsProps) {
  const { parts, name, canEdit } = props
  const t = useT()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>(null)
  const [open, setOpen] = useState<string | null>(null)
  // The editor stays the same while its row is open, also when the row's key changes (keyAfter), so the field being
  // typed in keeps its focus and text; opening a row starts a new one.
  const [opened, setOpened] = useState(0)
  const openRow = (key: string | null) => {
    setOpen(key)
    setOpened(n => n + 1)
  }
  const [trying, setTrying] = useState(false)
  // Long lists: the first rows of each kind, the rest behind Show more (LIN-809).
  const [allSuggestions, setAllSuggestions] = useState(false)
  const [allAnswers, setAllAnswers] = useState(false)
  // The open row stays open when the text is written and read back (keyAfter).
  const update = (next: AboutParts) => {
    props.update(next)
    setOpen(key => (key ? keyAfter(next, key) : key))
  }
  const added = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const issues = useMemo(() => checkAbout(parts), [parts])
  const flagged = new Set(issues.map(i => i.key))
  const filled = parts.questions.filter(q => q.line || q.question.trim())
  const groups = useOpenQuestions(props.assistant, canEdit).filter(g => matchesSearch(g.question, search))
  const sugg = useSuggestions(props.toast, canEdit)
  const suggestions = sugg.items.filter(x => matchesSearch(`${x.topic.example} ${x.topic.answer}`, search))
  const answers = parts.questions.filter(
    q => (filter !== 'check' || flagged.has(q.key)) && matchesSearch(`${q.question} ${q.answer}`, search),
  )
  // Searching or filtering shows every match; otherwise the lists are cut (rows added or open on the page stay).
  const whole = !!search.trim() || filter !== null
  const shownSuggestions = whole || allSuggestions ? suggestions : suggestions.slice(0, SUGGESTIONS_FIRST)
  const shownAnswers =
    whole || allAnswers ? answers : answers.filter((q, i) => i < ANSWERS_FIRST || !q.line || q.key === open)

  // "/" searches the questions (not while typing somewhere).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || el?.closest('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setQuestion = (key: string, change: Partial<AboutQuestion>) =>
    update({ ...parts, questions: parts.questions.map(q => (q.key === key ? { ...q, ...change } : q)) })
  const remove = (key: string) => {
    update({ ...parts, questions: parts.questions.filter(q => q.key !== key) })
    openRow(null)
  }
  const add = (question = '') => {
    const q = { ...newQuestion(++added.current), question }
    props.addDraft(q)
    openRow(q.key)
  }
  // The server added the answer to the saved text; the draft gets the same line, so unsaved edits keep it.
  const onAnswered = (question: string, answer: string) => {
    props.update(withAnswered(parts, question, answer))
    openRow(null)
  }

  const chip = (f: Exclude<Filter, null>, label: string, n: number, tone: 'warn' | 'info') =>
    n > 0 && (
      <button
        type="button"
        aria-pressed={filter === f}
        className={cx('kn-chip', `is-${tone}`, filter === f && 'is-on')}
        onClick={() => setFilter(filter === f ? null : f)}
      >
        {label} <span>{count(n)}</span>
      </button>
    )
  const more = (n: number, label: string, onClick: () => void) =>
    !whole && n > 0 && <LinkButton onClick={onClick}>{label}</LinkButton>
  const nothing = parts.questions.length === 0 && groups.length === 0 && suggestions.length === 0

  return (
    <div className="kn-block kn-qa">
      <div className="kn-block-head">
        <b>{t('settings.knowledge.qa.title')}</b>
        <Button
          size="sm"
          variant="ghost"
          icon="message"
          className="kn-head-first"
          aria-pressed={trying}
          disabled={!canEdit}
          onClick={() => setTrying(!trying)}
          title={t('settings.knowledge.try.tip', { name })}
        >
          {t('settings.knowledge.try.open')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon="plus"
          disabled={!canEdit}
          onClick={() => add()}
          title={t('settings.knowledge.qa.addTip')}
        >
          {t('settings.knowledge.qa.add')}
        </Button>
      </div>
      {trying && <TryQuestion {...props} onOpen={openRow} onAdd={add} onClose={() => setTrying(false)} />}
      {(filled.length > SEARCH_FROM || flagged.size > 0 || groups.length > 0 || suggestions.length > 0) && (
        <div className="kn-toolbar">
          {filled.length > SEARCH_FROM && (
            <Input
              ref={searchRef}
              size="sm"
              className="kn-search"
              start={<Icon name="search" size={14} />}
              placeholder={t('settings.knowledge.qa.search')}
              title={t('settings.knowledge.qa.searchTip')}
              aria-label={t('settings.knowledge.qa.search')}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          )}
          <div className="kn-chips" role="group">
            {chip('open', t('settings.knowledge.open.filter'), groups.length, 'warn')}
            {chip('suggested', t('settings.knowledge.sugg.filter'), suggestions.length, 'info')}
            {chip('check', t('settings.knowledge.qa.filter.check'), flagged.size, 'warn')}
          </div>
        </div>
      )}
      {nothing ? (
        <ListEmpty>{t('settings.knowledge.qa.empty', { name })}</ListEmpty>
      ) : (
        <>
          <div className="kn-qlist">
            {(filter === null || filter === 'open') &&
              groups.map(g => (
                <OpenQuestionRow
                  key={g.questionId}
                  group={g}
                  toast={props.toast}
                  onAnswered={onAnswered}
                  canEdit={canEdit}
                  open={open === openKey(g)}
                  onOpen={o => openRow(o ? openKey(g) : null)}
                />
              ))}
            {(filter === null || filter === 'suggested') &&
              shownSuggestions.map(x => (
                <SuggestedRow
                  key={`sugg:${x.index}`}
                  s={x}
                  assistantId={props.assistant.id}
                  canEdit={canEdit}
                  review={sugg.review}
                  open={open === `sugg:${x.index}`}
                  onOpen={o => openRow(o ? `sugg:${x.index}` : null)}
                  onAccepted={onAnswered}
                />
              ))}
            {(filter === null || filter === 'check') &&
              shownAnswers.map(q => (
                <QuestionLine
                  // The open row keeps its editor while its key changes as the text is written (keyAfter).
                  key={q.key === open ? `edit${opened}` : q.key}
                  {...props}
                  update={update}
                  q={q}
                  open={q.key === open}
                  issues={issuesOf(issues, q.key)}
                  onOpen={() => openRow(q.key)}
                  onChange={change => setQuestion(q.key, change)}
                  onRemove={() => remove(q.key)}
                  onClose={() => openRow(null)}
                />
              ))}
          </div>
          {whole && groups.length + suggestions.length + answers.length === 0 && (
            <ListEmpty>{t('settings.knowledge.qa.noMatch')}</ListEmpty>
          )}
          <div className="kn-mores">
            {more(
              suggestions.length - shownSuggestions.length,
              t('settings.knowledge.more.suggestions', {
                count: suggestions.length - shownSuggestions.length,
              }),
              () => setAllSuggestions(true),
            )}
            {more(
              answers.length - shownAnswers.length,
              t('settings.knowledge.more.answers', { count: answers.length }),
              () => setAllAnswers(true),
            )}
          </div>
        </>
      )}
    </div>
  )
}

// --- One question and its answer -----------------------------------------------------------------

type LineProps = QuestionsProps & {
  q: AboutQuestion
  open: boolean
  issues: AboutIssue[]
  onOpen: () => void
  onChange: (change: Partial<AboutQuestion>) => void
  onRemove: () => void
  onClose: () => void
}

/** A question and its answer as a line of the list; Change opens both fields under it (one row open at a time). */
function QuestionLine(props: LineProps) {
  const { q, open, issues, onOpen, onRemove, onClose, canEdit } = props
  const t = useT()
  return (
    <ListLine
      className="kn-q"
      open={open}
      onToggle={onOpen}
      onClose={onClose}
      title={q.question.trim() || t('settings.knowledge.qa.untitled')}
      description={q.answer || undefined}
      before={issues.map(i => (
        <Badge key={i.kind} tone="warning" dot>
          {t(`settings.knowledge.issue.${i.kind}`)}
        </Badge>
      ))}
    >
      <QuestionEditor {...props} />
      <div className="kn-qedit-foot">
        <Button size="sm" variant="secondary" icon="trash" disabled={!canEdit} onClick={onRemove}>
          {t('settings.knowledge.panel.delete')}
        </Button>
      </div>
    </ListLine>
  )
}

/** One question's fields, edited where its row is; a fix for each issue the check found above them. */
function QuestionEditor(props: LineProps) {
  const { q, issues, onChange, canEdit, parts, update } = props
  const t = useT()
  const first = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<AboutIssue['kind'] | null>(null)

  const [question, setQuestion] = useTyped(q.question, 'line')
  const [answer, setAnswer] = useTyped(q.answer, 'line')

  // A new row starts in its question field (once, when it is opened: a new editor each time, see opened).
  const isNew = useRef(!q.line)
  useEffect(() => {
    if (isNew.current) first.current?.focus()
  }, [])

  async function improve(issue: AboutIssue) {
    const other = issue.kind === 'duplicate' ? parts.questions.find(x => x.key === issue.other) : undefined
    setBusy(issue.kind)
    try {
      const items = [other, q]
        .filter((x): x is AboutQuestion => !!x)
        .map(x => ({ question: x.question, answer: x.answer }))
      const data = await callAction<KnowledgeImproveData>('knowledge.improve', {
        assistantId: props.assistant.id,
        kind: issue.kind === 'duplicate' ? 'merge' : issue.kind === 'long' ? 'shorten' : 'translate',
        items,
        ...(issue.kind === 'language' ? { language: issue.language } : {}),
      })
      update({
        ...parts,
        questions: parts.questions
          .filter(x => x.key !== other?.key)
          .map(x => (x.key === q.key ? { ...x, ...data } : x)),
      })
    } catch (e) {
      props.toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const otherOf = (i: AboutIssue) =>
    i.kind === 'duplicate' ? (parts.questions.find(x => x.key === i.other)?.question ?? '') : ''
  return (
    <>
      {issues.map(i => (
        <div key={i.kind} className="kn-issue">
          <Icon name="warning" size={14} />
          <span>{t(`settings.knowledge.issue.${i.kind}Text`, { other: otherOf(i) })}</span>
          <Button
            size="sm"
            variant="ghost"
            icon="spark"
            busy={busy === i.kind}
            disabled={!canEdit || (busy !== null && busy !== i.kind)}
            onClick={() => improve(i)}
            title={t('settings.knowledge.issue.helpTip')}
          >
            {t(`settings.knowledge.issue.${i.kind}Do`)}
          </Button>
        </div>
      ))}
      <FormField id="kn-question" label={t('settings.knowledge.panel.question')}>
        <Input
          id="kn-question"
          ref={first}
          value={question}
          disabled={!canEdit}
          onChange={e => {
            const v = e.target.value.replace(/"/g, '“')
            setQuestion(v)
            onChange({ question: v })
          }}
        />
      </FormField>
      <FormField id="kn-answer" label={t('settings.knowledge.panel.answer')}>
        <Textarea
          id="kn-answer"
          rows={4}
          value={answer}
          disabled={!canEdit}
          onChange={e => {
            setAnswer(e.target.value)
            onChange({ answer: e.target.value })
          }}
        />
      </FormField>
    </>
  )
}

// --- Try a question --------------------------------------------------------------------------

/** What the assistant answers a caller's question, with the text as it is now (saved or not), and the row it used. */
function TryQuestion(
  props: QuestionsProps & {
    onOpen: (key: string) => void
    onAdd: (question: string) => void
    onClose: () => void
  },
) {
  const { parts, name, canEdit, draft } = props
  const t = useT()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    question: string
    answer: string
  } | null>(null)
  const from = result ? answeredFrom(parts, result.question, result.answer) : null

  async function ask() {
    const question = text.trim()
    if (!question) return
    setBusy(true)
    try {
      const data = await callAction<{ answer: string }>('knowledge.try', {
        assistantId: props.assistant.id,
        question,
        instructions: draft.instructions,
      })
      setResult({ question, answer: data.answer })
    } catch (e) {
      props.toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="kn-try">
      {/* Not a form: the settings page is one (a nested form is invalid); Enter asks through onKeyDown. */}
      <div className="kn-try-row">
        <input
          autoFocus
          placeholder={t('settings.knowledge.try.placeholder')}
          aria-label={t('settings.knowledge.try.placeholder')}
          value={text}
          maxLength={300}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void ask()
            }
            if (e.key === 'Escape') props.onClose()
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          busy={busy}
          disabled={!canEdit || !text.trim()}
          onClick={() => void ask()}
          title={t('settings.knowledge.try.tip', { name })}
        >
          {t('settings.knowledge.try.ask', { name })}
        </Button>
      </div>
      {result && (
        <div className="kn-try-answer">
          <p>
            <b>{name}:</b> {result.answer}
          </p>
          {from ? (
            <p className="kn-try-from">
              <LinkButton onClick={() => props.onOpen(from.key)}>
                {t('settings.knowledge.try.from', { question: from.question })}
              </LinkButton>
            </p>
          ) : (
            <p className="kn-try-from">
              <LinkButton disabled={!canEdit} onClick={() => props.onAdd(result.question)}>
                {t('settings.knowledge.try.addAsQuestion')}
              </LinkButton>
            </p>
          )}
        </div>
      )}
    </div>
  )
}
