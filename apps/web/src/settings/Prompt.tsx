// Settings › Assistant › Prompt (LIN-964, the template model): one page, two tabs (keys 1 and 2).
// Basics, for every owner: the greeting (spoken word for word), the global instructions (plain text, the business's own
// words) and the presets as cards (a switch, an example, the editable text). Advanced, for developers and agencies: the
// assistant prompt in one editor with its `{{variables}}`, the template it started from, and folded sections for the
// variables, the tool descriptions and a preview of the full prompt (assistant.fullPrompt).
// Texts save with the page's Save (promptDraft.ts); switches and Start again save at once, with Undo.
import {
  type AssistantFullPromptData,
  EDITABLE_TOOL_KEYS,
  EDITABLE_TOOLS,
  type EditableTool,
  PRESET_KEYS,
  PRESET_TEXTS,
  type PresetKey,
  PROMPT_SLOTS,
  PROMPT_SYSTEM_VARIABLES,
  presetOn,
  TEMPLATE_KEYS,
  type TemplateKey,
} from '@linedesk/actions'
import type { Assistant } from '@linedesk/db/types'
import { T, useFormat, useT } from '@linedesk/i18n/react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useRun } from '../store.tsx'
import { AppLink, appLink } from '../ui/AppLink.tsx'
import { Select, Switch } from '../ui/controls.tsx'
import { FoldOut } from '../ui/FoldOut.tsx'
import { Input, Textarea } from '../ui/form.tsx'
import { Button, cx, Note } from '../ui/kit.tsx'
import type { Undoable } from './CallEmails.tsx'
import { Section } from './fields.tsx'
import { type PickerVariable, PromptEditor } from './PromptEditor.tsx'
import { type PromptDraft, promptSize, type VariableProblem } from './promptDraft.ts'
import { callAction, useWriteAction } from './settings-api.ts'
import './prompt.css'

export type PromptTab = 'basics' | 'advanced'
/** The Advanced tab's part of the hash: `#assistant/<id>/prompt/advanced`. */
export const ADVANCED_ITEM = 'advanced'

type Props = {
  assistant: Assistant
  /** The assistant's name as the page says it. */
  name: string
  tab: PromptTab
  onTab: (tab: PromptTab) => void
  canEdit: boolean
  toast: (text: string) => void
  undoable?: Undoable
  /** The greeting card (the assistant's draft owns it, AssistantSettings). */
  greeting: ReactNode
  /** The global instructions: the business's own text of the business info. */
  instructions: string
  onInstructions: (text: string) => void
  draft: PromptDraft
  setDraft: (change: (d: PromptDraft) => PromptDraft) => void
  /** Save was tried: the variables' problems show. */
  problems: VariableProblem[]
  /** Start again ran: the draft's prompt and variables follow the saved ones once (AssistantSettings). */
  onTemplateApplied: () => void
}

export function PromptSection(props: Props) {
  const t = useT()
  const { tab, onTab } = props
  // 1 and 2 switch the tabs, not while typing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === '1') onTab('basics')
      else if (e.key === '2') onTab('advanced')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onTab])
  return (
    <>
      <div className="pr-tabs" role="tablist" aria-label={t('settings.prompt.tabs.label')}>
        <button
          type="button"
          role="tab"
          className="pr-tab"
          aria-selected={tab === 'basics'}
          title={t('common.withKey', { label: t('settings.prompt.tab.basics'), key: '1' })}
          onClick={() => onTab('basics')}
        >
          {t('settings.prompt.tab.basics')}
        </button>
        <button
          type="button"
          role="tab"
          className="pr-tab"
          aria-selected={tab === 'advanced'}
          title={t('common.withKey', { label: t('settings.prompt.tab.advanced'), key: '2' })}
          onClick={() => onTab('advanced')}
        >
          {t('settings.prompt.tab.advanced')}
          <span className="pr-tab-sub">{t('settings.prompt.tab.advancedSub')}</span>
        </button>
      </div>
      {tab === 'basics' ? <Basics {...props} /> : <Advanced {...props} />}
    </>
  )
}

// --- Basics ------------------------------------------------------------------------------------

function Basics(props: Props) {
  const t = useT()
  const { name } = props
  return (
    <>
      {props.greeting}
      <Section id="pr-global" title={t('settings.prompt.global.title')}>
        <div className="pr-field">
          <Textarea
            id="pr-global-text"
            rows={7}
            className="pr-global"
            aria-label={t('settings.prompt.global.label')}
            value={props.instructions}
            onChange={e => props.onInstructions(e.target.value)}
            placeholder={t('settings.prompt.global.placeholder')}
          />
          <span className="help">{t('settings.prompt.global.help', { name })}</span>
        </div>
      </Section>
      <Presets {...props} />
    </>
  )
}

/** A preset's switch shows the new state at once; the row follows when the server confirmed it. */
function usePresetSwitches(assistant: Assistant) {
  const [pending, setPending] = useState<Partial<Record<PresetKey, boolean>>>({})
  useEffect(() => {
    setPending(p => {
      const left = Object.fromEntries(
        Object.entries(p).filter(([k, on]) => presetOn(assistant.presets, k as PresetKey) !== on),
      )
      return Object.keys(left).length === Object.keys(p).length ? p : left
    })
  }, [assistant.presets])
  const isOn = (key: PresetKey) => pending[key] ?? presetOn(assistant.presets, key)
  return { isOn, setPending: (key: PresetKey, on: boolean) => setPending(p => ({ ...p, [key]: on })) }
}

function Presets(props: Props) {
  const t = useT()
  const run = useRun()
  const { assistant, name, canEdit } = props
  const switches = usePresetSwitches(assistant)
  const [open, setOpen] = useState<ReadonlySet<PresetKey>>(new Set())
  const business =
    assistant.variables?.find(v => v.name === 'business_name')?.value.trim() || t('settings.prompt.example.theBusiness')
  const known = useKnown(props)

  function toggle(key: PresetKey, on: boolean) {
    // i18n-dynamic: settings.prompt.preset.*
    const preset = t(`settings.prompt.preset.${key}.label`)
    switches.setPending(key, on)
    void run('assistant.setPreset', { assistantId: assistant.id, key, on })
    const label = t(on ? 'settings.prompt.preset.on' : 'settings.prompt.preset.off', { preset })
    const undo = () => {
      switches.setPending(key, !on)
      void run('assistant.setPreset', { assistantId: assistant.id, key, on: !on })
    }
    if (props.undoable) props.undoable(label, '', undo)
    else props.toast(label)
  }

  return (
    <Section
      id="pr-presets"
      title={t('settings.prompt.presets.title')}
      description={t('settings.prompt.presets.description', { name })}
    >
      <div className="pr-grid">
        {PRESET_KEYS.map(key => {
          const on = switches.isOn(key)
          const preset = t(`settings.prompt.preset.${key}.label`)
          const text = props.draft.presetTexts[key]
          const isOpen = open.has(key)
          return (
            <div key={key} className={cx('pr-card', on && 'is-on')}>
              <div className="pr-card-top">
                <b>{preset}</b>
                <Switch
                  on={on}
                  label={preset}
                  title={t('settings.prompt.preset.switchTip', { preset })}
                  disabled={!canEdit}
                  onChange={next => toggle(key, next)}
                />
              </div>
              <span className="help">{t(`settings.prompt.preset.${key}.description`)}</span>
              <div className="pr-bubble">
                <span className="pr-bubble-caller">
                  {t('settings.prompt.example.caller', { text: t(`settings.prompt.preset.${key}.caller`) })}
                </span>
                <span>
                  {t('settings.prompt.example.assistant', {
                    name,
                    text: t(`settings.prompt.preset.${key}.reply`, { name, business }),
                  })}
                </span>
              </div>
              <div>
                <button
                  type="button"
                  className="pr-view"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen(s => {
                      const next = new Set(s)
                      if (isOpen) next.delete(key)
                      else next.add(key)
                      return next
                    })
                  }
                >
                  {t(isOpen ? 'settings.prompt.preset.hide' : 'settings.prompt.preset.view')}
                </button>
              </div>
              {isOpen && (
                <div className="pr-card-text">
                  <PromptEditor
                    id={`pr-preset-${key}`}
                    label={t('settings.prompt.preset.textLabel', { preset })}
                    value={text ?? PRESET_TEXTS[key].text}
                    onChange={v => props.setDraft(d => ({ ...d, presetTexts: { ...d.presetTexts, [key]: v } }))}
                    known={known}
                    disabled={!canEdit}
                  />
                  <div className="pr-card-foot">
                    {text !== null && text !== PRESET_TEXTS[key].text ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="restart"
                        disabled={!canEdit}
                        onClick={() => props.setDraft(d => ({ ...d, presetTexts: { ...d.presetTexts, [key]: null } }))}
                      >
                        {t('settings.prompt.preset.backToDefault')}
                      </Button>
                    ) : (
                      <span className="help">{t('settings.prompt.preset.default')}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}

// --- Advanced ----------------------------------------------------------------------------------

/** The names a `{{…}}` may use: the call's, the slots and the draft's own variables. */
function useKnown(props: Pick<Props, 'draft'>): ReadonlySet<string> {
  const own = props.draft.variables.map(v => v.name.trim()).join(' ')
  return useMemo(() => new Set<string>([...PROMPT_SYSTEM_VARIABLES, ...own.split(' ').filter(Boolean)]), [own])
}

function Advanced(props: Props) {
  const t = useT()
  const { draft, name, canEdit } = props
  const known = useKnown(props)
  const picker = useMemo<PickerVariable[]>(
    () => [
      ...PROMPT_SLOTS.map(n => ({ name: n, group: 'slot' as const })),
      ...draft.variables
        .filter(v => v.name.trim())
        .map(v => ({ name: v.name.trim(), group: 'own' as const, hint: v.value })),
      // i18n-dynamic: settings.prompt.vars.desc.*
      ...PROMPT_SYSTEM_VARIABLES.map(n => ({
        name: n,
        group: 'call' as const,
        hint: t(`settings.prompt.vars.desc.${n}`),
      })),
    ],
    [draft.variables, t],
  )
  return (
    <>
      <Section id="pr-prompt" title={t('settings.prompt.editor.title')}>
        <TemplateLine {...props} />
        <PromptEditor
          id="pr-prompt-text"
          label={t('settings.prompt.editor.label')}
          value={draft.prompt}
          onChange={v => props.setDraft(d => ({ ...d, prompt: v }))}
          known={known}
          slots
          variables={picker}
          placeholder={t('settings.prompt.editor.empty')}
          disabled={!canEdit}
          tall
        />
        <p className="help pr-slots">
          <T k="settings.prompt.editor.slots" values={{ code: chunks => <code className="pe-slot">{chunks}</code> }} />
        </p>
      </Section>
      <section className="k-card pr-folds">
        <PromptFold
          title={t('settings.prompt.vars.title')}
          meta={t('settings.prompt.vars.meta', {
            own: draft.variables.filter(v => v.name.trim()).length,
            call: PROMPT_SYSTEM_VARIABLES.length,
          })}
          open={props.problems.length > 0 || undefined}
        >
          <Variables {...props} />
        </PromptFold>
        <PromptFold
          title={t('settings.prompt.tools.title')}
          meta={t('settings.prompt.tools.meta', { count: EDITABLE_TOOL_KEYS.length })}
        >
          <Tools {...props} />
        </PromptFold>
        <PromptFold title={t('settings.prompt.preview.title')} meta={t('settings.prompt.preview.meta', { name })}>
          {open => open && <Preview assistant={props.assistant} />}
        </PromptFold>
      </section>
      <p className="help pr-api">
        <T
          k="settings.prompt.api"
          values={{ api: appLink('#integrations/rest-api'), mcp: appLink('#integrations/mcp') }}
        />
      </p>
    </>
  )
}

/** One folded part of Advanced: closed at first, its title and a short count on one line. */
function PromptFold({
  title,
  meta,
  open,
  children,
}: {
  title: string
  meta: string
  open?: boolean
  children: ReactNode | ((open: boolean) => ReactNode)
}) {
  const [isOpen, setOpen] = useState(!!open)
  useEffect(() => {
    if (open) setOpen(true)
  }, [open])
  return (
    <FoldOut
      className="pr-fold"
      open={isOpen}
      onToggle={setOpen}
      summary={
        <>
          <span className="pr-fold-title">{title}</span>
          <span className="pr-fold-meta">{meta}</span>
        </>
      }
    >
      {typeof children === 'function' ? children(isOpen) : children}
    </FoldOut>
  )
}

function TemplateLine(props: Props) {
  const t = useT()
  const write = useWriteAction()
  const run = useRun()
  const { assistant, canEdit } = props
  const current = assistant.template as TemplateKey | null
  const [pick, setPick] = useState<TemplateKey>(current && TEMPLATE_KEYS.includes(current) ? current : 'take_messages')
  const [busy, setBusy] = useState(false)
  // i18n-dynamic: settings.prompt.template.*
  const labelOf = (key: TemplateKey) => t(`settings.prompt.template.${key}`)

  async function startAgain() {
    const before = { prompt: assistant.prompt ?? '', variables: assistant.variables ?? [] }
    setBusy(true)
    try {
      await write('assistant.applyTemplate', { assistantId: assistant.id, template: pick })
      props.onTemplateApplied()
    } catch (e) {
      props.toast((e as Error).message)
      return
    } finally {
      setBusy(false)
    }
    const label = t('settings.prompt.template.applied', { template: labelOf(pick) })
    const undo = () => {
      props.onTemplateApplied()
      void run('assistant.setPrompt', { assistantId: assistant.id, prompt: before.prompt })
      void run('assistant.setVariables', { assistantId: assistant.id, variables: before.variables })
    }
    if (props.undoable) props.undoable(label, '', undo)
    else props.toast(label)
  }

  return (
    <div className="pr-template">
      <span className="help">
        {current && TEMPLATE_KEYS.includes(current)
          ? t('settings.prompt.template.current', { template: labelOf(current) })
          : t('settings.prompt.template.none')}
      </span>
      <span className="pr-grow" />
      <Select
        size="sm"
        label={t('settings.prompt.template.label')}
        value={pick}
        disabled={!canEdit}
        align="end"
        options={TEMPLATE_KEYS.map(key => ({ value: key, label: labelOf(key) }))}
        onChange={setPick}
      />
      <Button
        size="sm"
        variant="secondary"
        icon="restart"
        busy={busy}
        disabled={!canEdit}
        title={t('settings.prompt.template.startAgainTip')}
        onClick={() => void startAgain()}
      >
        {t('settings.prompt.template.startAgain')}
      </Button>
    </div>
  )
}

function Variables(props: Props) {
  const t = useT()
  const run = useRun()
  const { draft, canEdit, assistant } = props
  const rows = draft.variables
  const setRows = (change: (v: typeof rows) => typeof rows) =>
    props.setDraft(d => ({ ...d, variables: change(d.variables) }))
  const problemOf = (i: number) => {
    const p = props.problems.find(x => x.index === i)
    if (!p) return null
    // i18n-dynamic: settings.prompt.vars.problem.*
    return t(`settings.prompt.vars.problem.${p.kind}`, { name: p.name })
  }
  const memory = assistant.contact_memory !== false
  function setMemory(on: boolean) {
    void run('assistant.setContactMemory', { assistantId: assistant.id, on })
    const label = t(on ? 'settings.prompt.memory.on' : 'settings.prompt.memory.off')
    const undo = () => void run('assistant.setContactMemory', { assistantId: assistant.id, on: !on })
    if (props.undoable) props.undoable(label, '', undo)
    else props.toast(label)
  }
  return (
    <div className="pr-vars">
      <div className="pr-sub">
        <b>{t('settings.prompt.vars.own')}</b>
        <span className="help">
          <T k="settings.prompt.vars.ownHelp" />
        </span>
      </div>
      {rows.length === 0 && <p className="help">{t('settings.prompt.vars.none')}</p>}
      {rows.map((v, i) => {
        const problem = problemOf(i)
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is typed, so not a key
          <div key={i} className="pr-var">
            <Input
              size="sm"
              className="pr-var-name"
              aria-label={t('settings.prompt.vars.name')}
              placeholder={t('settings.prompt.vars.name')}
              invalid={!!problem}
              value={v.name}
              disabled={!canEdit}
              onChange={e => setRows(list => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <Input
              size="sm"
              aria-label={t('settings.prompt.vars.value')}
              placeholder={t('settings.prompt.vars.value')}
              value={v.value}
              disabled={!canEdit}
              onChange={e => setRows(list => list.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
            />
            <Button
              size="sm"
              variant="ghost"
              icon="close"
              disabled={!canEdit}
              aria-label={t('settings.prompt.vars.remove', { name: v.name || '…' })}
              title={t('settings.prompt.vars.remove', { name: v.name || '…' })}
              onClick={() => setRows(list => list.filter((_, j) => j !== i))}
            />
            {problem && <span className="pr-var-problem">{problem}</span>}
          </div>
        )
      })}
      <div>
        <Button
          size="sm"
          variant="secondary"
          icon="plus"
          disabled={!canEdit}
          onClick={() => setRows(list => [...list, { name: '', value: '' }])}
        >
          {t('settings.prompt.vars.add')}
        </Button>
      </div>
      <div className="pr-sub">
        <b>{t('settings.prompt.vars.call')}</b>
        <span className="help">{t('settings.prompt.vars.callHelp')}</span>
      </div>
      <dl className="pr-call-vars">
        {PROMPT_SYSTEM_VARIABLES.map(n => (
          <div key={n}>
            <dt>
              <code className="pe-variable">{`{{${n}}}`}</code>
            </dt>
            <dd>{t(`settings.prompt.vars.desc.${n}`)}</dd>
          </div>
        ))}
      </dl>
      <div className="pr-memory">
        <div>
          <b>{t('settings.prompt.memory.label')}</b>
          <span className="help">{t('settings.prompt.memory.help')}</span>
        </div>
        <Switch on={memory} label={t('settings.prompt.memory.label')} disabled={!canEdit} onChange={setMemory} />
      </div>
    </div>
  )
}

function Tools(props: Props) {
  const t = useT()
  const { draft, canEdit, name } = props
  const known = useKnown(props)
  const setText = (tool: EditableTool, text: string | null) =>
    props.setDraft(d => ({ ...d, toolTexts: { ...d.toolTexts, [tool]: text } }))
  return (
    <div className="pr-tools">
      <p className="help">{t('settings.prompt.tools.help', { name })}</p>
      {EDITABLE_TOOL_KEYS.map(tool => {
        const own = draft.toolTexts[tool]
        const edited = own !== null && own.trim() !== '' && own !== EDITABLE_TOOLS[tool]
        return (
          <FoldOut
            key={tool}
            className="pr-tool"
            summary={
              <>
                {/* i18n-dynamic: settings.prompt.tools.tool.* */}
                <span>{t(`settings.prompt.tools.tool.${tool}`)}</span>
                <code className="pr-tool-key">{tool}</code>
                {edited && <span className="pr-tool-edited">{t('settings.prompt.tools.edited')}</span>}
              </>
            }
          >
            <PromptEditor
              id={`pr-tool-${tool}`}
              label={t(`settings.prompt.tools.tool.${tool}`)}
              value={own ?? EDITABLE_TOOLS[tool]}
              onChange={v => setText(tool, v)}
              known={known}
              disabled={!canEdit}
            />
            <div className="pr-card-foot">
              {edited ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="restart"
                  disabled={!canEdit}
                  onClick={() => setText(tool, null)}
                >
                  {t('settings.prompt.preset.backToDefault')}
                </Button>
              ) : (
                <span className="help">{t('settings.prompt.preset.default')}</span>
              )}
            </div>
          </FoldOut>
        )
      })}
    </div>
  )
}

/** What the assistant reads on a sample call, from the saved settings; read again when they change. */
function Preview({ assistant }: { assistant: Assistant }) {
  const t = useT()
  const format = useFormat()
  const [known, setKnown] = useState(false)
  const [data, setData] = useState<AssistantFullPromptData | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const sample = known
    ? {
        callerNumber: '(503) 555-0142',
        callerFirstName: t('settings.prompt.preview.sampleFirst'),
        callerLastName: t('settings.prompt.preview.sampleLast'),
      }
    : {}
  const key = `${assistant.id}:${assistant.version}:${known}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names everything the preview depends on
  useEffect(() => {
    let live = true
    setProblem(null)
    callAction<AssistantFullPromptData>('assistant.fullPrompt', { assistantId: assistant.id, ...sample })
      .then(d => live && setData(d))
      .catch(e => live && setProblem((e as Error).message))
    return () => {
      live = false
    }
  }, [key])
  const size = data ? promptSize(data.text) : null
  return (
    <div className="pr-preview">
      <div className="pr-preview-head">
        <span className="help">{t('settings.prompt.preview.sample')}</span>
        <div className="pr-seg" role="group">
          <button type="button" aria-pressed={!known} onClick={() => setKnown(false)}>
            {t('settings.prompt.preview.newCaller')}
          </button>
          <button type="button" aria-pressed={known} onClick={() => setKnown(true)}>
            {t('settings.prompt.preview.knownContact')}
          </button>
        </div>
        <span className="pr-grow" />
        {size && (
          <span className="help">
            {t('settings.prompt.preview.stats', {
              words: size.words,
              tokens: size.tokens,
            })}
          </span>
        )}
      </div>
      {problem && <Note tone="danger">{problem}</Note>}
      {data && data.missing.length > 0 && (
        <p className="help">
          {t('settings.prompt.preview.missing', { names: format.list(data.missing.map(n => `{{${n}}}`)) })}
        </p>
      )}
      <pre className="pr-full" aria-busy={!data}>
        {data?.text ?? ''}
      </pre>
      <span className="help">{t('settings.prompt.preview.saved')}</span>
    </div>
  )
}

/** Business info points to where the business's own text moved. */
export function GlobalMovedNote({ assistantId, name }: { assistantId: string; name: string }) {
  return (
    <p className="help">
      <T
        k="settings.knowledge.globalMoved"
        values={{ name, link: chunks => <AppLink to={`#assistant/${assistantId}/prompt`}>{chunks}</AppLink> }}
      />
    </p>
  )
}
