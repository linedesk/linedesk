// Assistant settings by topic, one section at a time (#assistant/<id>/<section>): general (name, greeting,
// languages), How <name> did (owners and admins: calls to look at and questions to answer), business info, hours
// and holidays, rules (AI disclosure, tone, behaviour checklist), transfers (transfer contacts), call emails (who gets
// the email about which call, CallEmails.tsx), booking, voice and call quality, and Advanced (talking speed, silence on the line).
// The assistant's own fields are one local draft: Save runs assistant.update through the outbox; a section
// with unsaved changes keeps a dot in the nav. Hours, holidays, booking and texts save on their own.

import {
  AI_DISCLOSURE_MODES,
  type AiDisclosure,
  type AssistantLanguages,
  aiDisclosureRisk,
  BEHAVIOURS,
  type BehaviourId,
  COMMUNICATION_STYLES,
  type CommunicationStyle,
  DEFAULT_SILENCE_REMINDER,
  disclosesAtStart,
  greetingWithDisclosure,
  inEeaOrUk,
  INTERRUPTION_LEVELS,
  type InterruptionLevel,
  type Language,
  mainLanguageOf,
  mentionsRecording,
  otherLanguagesOf,
  type PipelinesSetUp,
  phoneCountryName,
  RECORDINGS_NOT_KEPT,
  TALKING_SPEED_PCT_DEFAULT,
  TALKING_SPEED_PCT_MAX,
  TALKING_SPEED_PCT_MIN,
  templateNames,
  type VoiceOptionsData,
  withDisclosure,
  withoutConsentQuestion,
  withoutDisclosure,
  withoutRecordingSentence,
  withRecordingSentence,
} from '@linedesk/actions'
import type { Assistant, PhoneNumber } from '@linedesk/db/types'
import type { PhoneSetupStatus } from '../auth.ts'
import { languageInSentence, languageLabel, type MessageKey, msg } from '@linedesk/i18n'
import { T, useFormat, useLocale, useT } from '@linedesk/i18n/react'
import {
  type CSSProperties,
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { i18n } from '../i18n/index.tsx'
import { BackToIntegrations } from '../integrations/fromIntegrations.tsx'
import { renameInGreeting } from '../onboarding/flow.ts'
import { useOutboundCountries } from '../onboarding/outbound-number.ts'
import { openGroupCount } from '../review/reviewModel.ts'
import { useAssistants, useRows, useRun } from '../store.tsx'
import { appLink } from '../ui/AppLink.tsx'
import { RadioCard, Select, Switch } from '../ui/controls.tsx'
import { FormMessage, Input, onSaveKey, SaveBar, Textarea, FormField } from '../ui/form.tsx'
import { Button, Icon, Note } from '../ui/kit.tsx'
import { Loading, LoadProblem, Skeleton, useLoading, useLoadState } from '../ui/LoadStates.tsx'
import { type SearchOption, SearchSelect } from '../ui/SearchSelect.tsx'
import { SettingRow } from '../ui/SettingRow.tsx'
import {
  type PageSection,
  SettingsLayout,
  scrollToWhileSettling,
  sectionHash,
  sectionParts,
  useSection,
} from '../ui/SettingsLayout.tsx'
import { StatusMark } from '../ui/StatusMark.tsx'
import { useWorkspaceCountry, useWorkspaceLanguage } from '../workspaceLocale.ts'
import { AgentSetupStrip } from './AgentChange.tsx'
import { AssistantHeader } from './AssistantHeader.tsx'
import {
  addableLanguages,
  anyModeOthers,
  behavioursToSave,
  type Draft,
  draftOf,
  draftProblem,
  isDirty,
  keepDraft,
  keptDraft,
  languagesProblem,
  languagesToSave,
  levelChoicesToSave,
  mainOf,
  mergeDraft,
  nameProblem,
  normalized,
  offeredLanguages,
  outsideToSave,
  pickedOthers,
  profileOf,
  type SilenceField,
  silenceIssue,
  silenceProblem,
  silenceToSave,
  spokenLength,
  staleGreetingName,
  transferProblem,
  transfersToSave,
  withLanguage,
  withMainLanguage,
  withoutLanguage,
  withPickedVoice,
} from './assistantDraft.ts'
import { canonicalAssistantHash, OLD_SECTIONS, WEBHOOK_ITEM } from './assistantLinks.ts'
import { AssistantPhone } from './AssistantPhone.tsx'
import { BusinessHours } from './BusinessHours.tsx'
import { EditBusinessHours } from './BusinessHoursDialog.tsx'
import { CalendarSettings } from './Calendar.tsx'
import { CallEmails, emailRuleWhenId, type Undoable } from './CallEmails.tsx'
import { CallQualitySettings, levelSavedNote } from './CallQuality.tsx'
import { CONNECT_RETURN_KEY, needsCalendar } from './calendarModel.ts'
import {
  countryDefaultOptions,
  FollowsLine,
  ReadOnlyNote,
  Section,
  SkeletonSection,
  TextArea,
  TextInput,
} from './fields.tsx'
import { Holidays, VacationMode } from './Holidays.tsx'
import { Knowledge } from './Knowledge.tsx'
import { countryNames, searchLanguages } from './languageSearch.ts'
import { MissingProviderNote } from './MissingProviderNote.tsx'
import { TransfersSummary } from './Summaries.tsx'
import { useWorkspaceSettings } from './settings-api.ts'
import { TestCallButton, useTestCall } from './TestCall.tsx'
import { Texts } from './Texts.tsx'
import { TestCallPanel } from './TestCallPanel.tsx'
import { TransferContacts, transferFieldId } from './TransferContacts.tsx'
import { RealtimeVoiceSettings, useVoiceOptions, VoiceLoading, VoiceSettings } from './VoiceSettings.tsx'
import { WEBHOOK_SECTION_ID, Webhooks } from './Webhooks.tsx'
import { FoldOutButton } from '../ui/FoldOut.tsx'

type SectionId =
  | 'phone'
  | 'general'
  | 'business'
  | 'hours'
  | 'rules'
  | 'transfers'
  | 'emails'
  | 'booking'
  | 'texts'
  | 'advanced'
/** Phone first: how calls reach the assistant (LIN-852). */
export const ASSISTANT_SECTIONS: readonly SectionId[] = [
  'phone',
  'general',
  'business',
  'hours',
  'rules',
  'transfers',
  'emails',
  'booking',
  'texts',
  'advanced',
]
/** Each section's name and line in the nav, in the active language. */
// i18n-dynamic: settings.assistant.section.*
const sectionsIn = (t: ReturnType<typeof useT>, name: string): readonly PageSection<SectionId>[] =>
  ASSISTANT_SECTIONS.map(id => ({
    id,
    label: t(`settings.assistant.section.${id}.label`),
    description: t(`settings.assistant.section.${id}.description`, { name }),
  }))

/**
 * The sections with their marks: Business info counts the open question groups (the questions callers asked that the
 * assistant could not answer) for owners and admins, who answer them there.
 */
function sectionsFor(
  sections: readonly PageSection<SectionId>[],
  canEdit: boolean,
  openItems: number,
  /** The words of the to-do mark on Booking & calendar; null without one. */
  bookingTodo: string | null = null,
): readonly PageSection<SectionId>[] {
  return sections.map(s =>
    s.id === 'business' && canEdit
      ? { ...s, count: openItems }
      : s.id === 'booking'
        ? { ...s, mark: bookingTodo ? <StatusMark state="partly" label={bookingTodo} /> : undefined }
        : s,
  )
}

/**
 * Whether Booking & calendar gets its to-do mark: no calendar account works, so the assistant cannot book. Only for
 * those who can connect one, and only once the accounts are loaded (no flash before).
 */
function useNeedsCalendar(canEdit: boolean): boolean {
  const loaded = useLoadState('calendar_connections') === 'ready'
  const connections = useRows('calendar_connections')
  return canEdit && loaded && needsCalendar(connections)
}

/**
 * Which pipelines this workspace may use (voice.options: those set up, narrowed to the instance admin's pick); null
 * while not known, and from an API of an older version (during an update), which only says whether a realtime model
 * is connected: then nothing is said about them.
 */
const pipelinesOf = (options: VoiceOptionsData | undefined): PipelinesSetUp | null => options?.pipelines ?? null

/** Neither way of answering is set up (known once the options came). */
const nothingAnswers = (setUp: PipelinesSetUp | null) => !!setUp && !setUp.realtime && !setUp.three_stage

/** Neither way of answering is set up: said in General, where the assistant is set up, not tucked away in Advanced. */
function NotAnswered({ setUp }: { setUp: PipelinesSetUp | null }) {
  const t = useT()
  if (!nothingAnswers(setUp)) return null
  return (
    <Section id="as-not-answered" title={t('settings.assistant.answering.title')}>
      <MissingProviderNote kind="answering" />
    </Section>
  )
}

/** Sections that save on their own, outside the assistant's draft. */
type OwnSection = 'phone' | 'hours' | 'booking' | 'texts'
const isOwnSection = (id: SectionId): id is OwnSection =>
  id === 'phone' || id === 'hours' || id === 'booking' || id === 'texts'
/** Which draft fields each section holds. */
const sectionFields: Record<Exclude<SectionId, OwnSection>, (keyof Draft)[]> = {
  business: ['instructions', 'website'],
  general: [
    'name',
    'greeting',
    'greeting_outside',
    'languages',
    'main_language_follows',
    'call_quality',
    'voice',
    'llm_model',
    'realtime_voice',
    'realtime_model',
  ],
  rules: ['ai_disclosure', 'communication_style', 'behaviours'],
  transfers: ['transfers'],
  emails: ['email_rules'],
  advanced: [
    'talking_speed_pct',
    'interruptions',
    'silence_first_gap_s',
    'silence_reminders',
    'silence_hang_up_s',
    'max_call_minutes',
    'silence_reminder',
    'silence_closing',
    'goodbye_line',
  ],
}

/** The assistant's name as the help texts say it, also while the name field is being edited. */
const assistantName = (draft: Draft, t: ReturnType<typeof useT>) =>
  draft.name.trim() || t('settings.assistant.name.fallback')
/** The name inside a sentence: "The tone Maya uses", or "your assistant" before it has one. */
const nameInSentence = (draft: Draft, t: ReturnType<typeof useT>) =>
  draft.name.trim() || t('settings.assistant.name.inSentence')

type SectionProps = { draft: Draft; set: <K extends keyof Draft>(key: K, value: Draft[K]) => void }
/** A change saved at once (a switch, a select, a pick): it turns the assistant's settings into the new ones. */
type SaveChange = (change: (d: Draft) => Draft) => void

/**
 * An optional greeting field: shown while it has text or was just added here; added with a starting text and
 * focused, removed by emptying it (empty means "not used" when saved). Hidden until added, so the section
 * starts with the one greeting every caller hears.
 */
function useOptionalGreeting(value: string, clear: () => void, start: () => void, fieldId: string) {
  const [added, setAdded] = useState(false)
  const shown = added || value.trim() !== ''
  // Emptied from outside the field (Cancel): it goes away; emptied by typing in it, it stays.
  useEffect(() => {
    if (!value.trim() && document.activeElement?.id !== fieldId) setAdded(false)
  }, [value, fieldId])
  const add = () => {
    start()
    setAdded(true)
    setTimeout(() => document.getElementById(fieldId)?.focus(), 0)
  }
  const remove = () => {
    clear()
    setAdded(false)
  }
  return { shown, add, remove }
}

/** The quiet × next to an optional greeting's label. */
function RemoveGreeting({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      icon="close"
      className="as-greet-remove"
      aria-label={label}
      title={label}
      onClick={onRemove}
    />
  )
}

function Greeting({
  draft,
  set,
  savedName,
  hoursOn,
  canEdit,
  recordCalls,
}: SectionProps & { savedName: string; hoursOn: boolean; canEdit: boolean; recordCalls: boolean }) {
  const t = useT()
  const recorded = useCallsRecorded(recordCalls)
  const stale = staleGreetingName(draft.greeting, savedName, draft.name)
  const name = assistantName(draft, t)
  const outsideGreeting = useOptionalGreeting(
    draft.greeting_outside,
    () => set('greeting_outside', ''),
    () => set('greeting_outside', draft.greeting),
    'as-greet-out',
  )
  // Without business hours there is no "closed": the outside greeting is neither shown nor offered.
  const outsideShown = hoursOn && outsideGreeting.shown
  const canAddOutside = hoursOn && !outsideGreeting.shown
  const nameError = nameProblem(draft.name)
  return (
    // The assistant's name and what it says first, in one card (the menu at the top only switches assistants).
    <Section id="as-greeting">
      <FormField id="as-name" label={t('settings.assistant.name.label')} error={nameError}>
        <TextInput
          id="as-name"
          value={draft.name}
          onChange={v => set('name', v)}
          invalid={!!nameError}
          placeholder="Maya"
        />
      </FormField>
      <FormField
        id="as-greet"
        label={t(outsideShown ? 'settings.assistant.greeting.labelDuringHours' : 'settings.assistant.greeting.label')}
        aside={draft.greeting.trim() ? spokenLength(draft.greeting) : undefined}
        error={draft.greeting.trim() ? null : t('settings.assistant.greeting.empty')}
      >
        <TextArea
          id="as-greet"
          value={draft.greeting}
          onChange={v => set('greeting', v)}
          invalid={!draft.greeting.trim()}
          placeholder={t('settings.assistant.greeting.placeholder', { name })}
        />
        <RecordingHint greeting={draft.greeting} recorded={recorded} onChange={v => set('greeting', v)} draft={draft} />
        <CallerDetailsHint greeting={draft.greeting} />
        {stale && (
          <span className="help as-stale">
            {t('settings.assistant.greeting.stale', { name: stale })}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => set('greeting', renameInGreeting(draft.greeting, stale, draft.name.trim()))}
            >
              {t('settings.assistant.greeting.useName', { name: draft.name.trim() })}
            </Button>
          </span>
        )}
      </FormField>
      {outsideShown && (
        <FormField
          id="as-greet-out"
          label={t('settings.assistant.greeting.outside')}
          labelAfter={<EditBusinessHours canEdit={canEdit} />}
          aside={
            <>
              {draft.greeting_outside.trim() && spokenLength(draft.greeting_outside)}
              <RemoveGreeting
                label={t('settings.assistant.greeting.removeOutside')}
                onRemove={outsideGreeting.remove}
              />
            </>
          }
        >
          <TextArea
            id="as-greet-out"
            value={draft.greeting_outside}
            onChange={v => set('greeting_outside', v)}
            placeholder={draft.greeting}
          />
          {!draft.greeting_outside.trim() && (
            <span className="help">{t('settings.assistant.greeting.outsideEmpty')}</span>
          )}
          <RecordingHint
            greeting={draft.greeting_outside}
            recorded={recorded}
            onChange={v => set('greeting_outside', v)}
            draft={draft}
          />
          <CallerDetailsHint greeting={draft.greeting_outside} />
        </FormField>
      )}
      {canAddOutside && (
        <div className="as-greet-add">
          <FoldOutButton onClick={outsideGreeting.add}>{t('settings.assistant.greeting.addOutside')}</FoldOutButton>
        </div>
      )}
    </Section>
  )
}

/**
 * A greeting with caller details from the webhook ({{name}}) says them before the caller has told who they are, and
 * caller ID can be faked: the owner should only put in what anyone calling from that number may hear.
 */
function CallerDetailsHint({ greeting }: { greeting: string }) {
  const t = useT()
  if (!templateNames(greeting).length) return null
  return <span className="help">{t('settings.assistant.greeting.callerDetails')}</span>
}

/** The behaviour checklist: plain-language switches that add a line to the assistant's instructions; each saves at once. */
function Behaviours({ draft, set, change }: SectionProps & { change: SaveChange }) {
  const t = useT()
  return (
    <Section
      learnMore="rules-and-ai-disclosure"
      id="as-behaviour"
      title={t('settings.assistant.rules.title')}
      help={t('settings.assistant.rules.help', { name: assistantName(draft, t) })}
    >
      <div className="k-setrows as-checklist">
        <AiDisclosureRow draft={draft} change={change} />
        <SettingRow
          title={t('settings.assistant.rules.style')}
          description={t('settings.assistant.rules.styleDescription', { name: nameInSentence(draft, t) })}
          control={
            <Select
              id="as-style"
              size="sm"
              align="end"
              value={draft.communication_style}
              options={COMMUNICATION_STYLES.map(style => ({ value: style, label: t(STYLE_LABELS[style]) }))}
              onChange={style => set('communication_style', style)}
              label={t('settings.assistant.rules.style')}
            />
          }
        />
        {BEHAVIOURS.map(b => (
          <SettingRow
            key={b.id}
            title={t(BEHAVIOUR_LABELS[b.id])}
            aside={draft.behaviours[b.id] === b.on ? undefined : t('settings.assistant.rules.changed')}
            control={
              <Switch
                label={t(BEHAVIOUR_LABELS[b.id])}
                on={draft.behaviours[b.id]}
                onChange={on => set('behaviours', { ...draft.behaviours, [b.id]: on })}
              />
            }
          />
        ))}
      </div>
    </Section>
  )
}

/** This assistant's calls are recorded: the server records, the workspace keeps recordings, the assistant records. */
function useCallsRecorded(recordCalls: boolean): boolean {
  const settings = useWorkspaceSettings().data
  return recordCalls && (settings?.recordingOn ?? true) && settings?.recordingRetentionDays !== RECORDINGS_NOT_KEPT
}

const RECORDING_HINT_KEY = 'linedesk.recordingHintHidden'

function readRecordingHintHidden(): boolean {
  try {
    return localStorage.getItem(RECORDING_HINT_KEY) === '1'
  } catch {
    return false
  }
}

function rememberRecordingHintHidden() {
  try {
    localStorage.setItem(RECORDING_HINT_KEY, '1')
  } catch {
    // Private windows: hidden for this visit only.
  }
}

/**
 * The recording notice is part of the greeting text (LIN-819): what the field says is what callers hear. While calls
 * are recorded and the greeting does not say so, a warning offers to add the sentence before its closing question
 * (legal review 2026-11-17, A4: callers must be told; one line, hidden for good with its X, per browser); while they are not and it still says so, a quiet line offers to
 * take it out. An empty greeting (the outside-hours one: the same as during hours) shows nothing.
 */
function RecordingHint({
  greeting,
  recorded,
  onChange,
  draft,
}: {
  greeting: string
  recorded: boolean
  onChange: (greeting: string) => void
  draft: Draft
}) {
  const t = useT()
  const country = useWorkspaceSettings().data?.resolvedCountry
  const [hidden, setHidden] = useState(readRecordingHintHidden)
  if (!greeting.trim()) return null
  const says = mentionsRecording(greeting)
  if (recorded && !says) {
    if (hidden) return null
    // One line under the field; the legal reason is its tooltip. The X hides it for good in this browser.
    const why = t(
      inEeaOrUk(country)
        ? 'settings.assistant.greeting.noRecordingNoticeEu'
        : 'settings.assistant.greeting.noRecordingNotice',
    )
    return (
      <span className="help as-recording-hint" title={why}>
        <span style={{ color: 'var(--warning)' }}>
          <Icon name="warning" size={14} />
        </span>{' '}
        {t('settings.assistant.greeting.recordingHint')}{' '}
        <Button size="sm" variant="ghost" onClick={() => onChange(withRecordingSentence(greeting, mainOf(draft)))}>
          {t('settings.assistant.greeting.addRecordingNotice')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon="close"
          title={t('settings.assistant.greeting.recordingHintHide')}
          aria-label={t('settings.assistant.greeting.recordingHintHide')}
          onClick={() => {
            rememberRecordingHintHidden()
            setHidden(true)
          }}
        />
      </span>
    )
  }
  if (!recorded && says)
    return (
      <span className="help as-recording-hint">
        <T k="settings.assistant.greeting.notRecorded" values={{ link: appLink('#workspace/general/recordings') }} />{' '}
        <Button size="sm" variant="ghost" onClick={() => onChange(withoutRecordingSentence(greeting))}>
          {t('settings.assistant.greeting.removeRecordingNotice')}
        </Button>
      </span>
    )
  return null
}

/** The checklist's switches as the page names them. */
const BEHAVIOUR_LABELS: Record<BehaviourId, MessageKey> = {
  ask_name: msg('settings.assistant.behaviour.askName'),
  offer_callback: msg('settings.assistant.behaviour.offerCallback'),
  confirm_number: msg('settings.assistant.behaviour.confirmNumber'),
  caller_history: msg('settings.assistant.behaviour.callerHistory'),
}
const DISCLOSURE_LABELS: Record<AiDisclosure, MessageKey> = {
  never_confirm: msg('settings.assistant.disclosure.neverConfirm'),
  never: msg('settings.assistant.disclosure.never'),
  when_asked: msg('settings.assistant.disclosure.whenAsked'),
  at_start: msg('settings.assistant.disclosure.atStart'),
  at_start_consent: msg('settings.assistant.disclosure.atStartConsent'),
}
const STYLE_LABELS: Record<CommunicationStyle, MessageKey> = {
  standard: msg('settings.assistant.style.standard'),
  professional: msg('settings.assistant.style.professional'),
  casual: msg('settings.assistant.style.casual'),
  formal: msg('settings.assistant.style.formal'),
  empathetic: msg('settings.assistant.style.empathetic'),
}

/**
 * AI disclosure, the first row of the checklist. Picking a mode that says it at the start writes the note (and in
 * the consent mode the consent question) into the greeting, where the owner can edit it; the call says the greeting
 * as saved. The other modes take them out. Every mode can be picked anywhere (the owner decides: personal use, demos);
 * a mode that may break the law where the workspace is gets a hint, and "not even when asked" a warning
 * (aiDisclosureRisk; legal review 2026-11-17, A2).
 */
export function AiDisclosureRow({ draft, change }: { draft: Draft; change: SaveChange }) {
  const t = useT()
  const risk = aiDisclosureRisk(draft.ai_disclosure, useWorkspaceSettings().data?.resolvedCountry)
  // The greeting changes with the mode: the saved one and, while it is being edited, the draft's (each by its own text).
  const pick = (mode: AiDisclosure) =>
    change(d => {
      const language = mainOf(d)
      const plain = withoutConsentQuestion(d.greeting, language)
      const greeting =
        mode === 'at_start_consent'
          ? greetingWithDisclosure(plain, d.name, mode, language)
          : disclosesAtStart(mode)
            ? withDisclosure(plain, d.name, language)
            : withoutDisclosure(plain, d.name, language)
      return { ...d, ai_disclosure: mode, greeting }
    })
  const name = nameInSentence(draft, t)
  const lawHint =
    risk.level === 'law'
      ? risk.eu
        ? t('settings.assistant.disclosure.lawEu')
        : t('settings.assistant.disclosure.lawUs')
      : null
  return (
    <>
      <SettingRow
        title={t('settings.assistant.disclosure.title')}
        description={t('settings.assistant.disclosure.description', { name })}
        note={lawHint}
        control={
          <Select
            id="as-ai-disclosure"
            size="sm"
            align="end"
            value={draft.ai_disclosure}
            options={AI_DISCLOSURE_MODES.map(mode => ({ value: mode, label: t(DISCLOSURE_LABELS[mode]) }))}
            onChange={pick}
            label={t('settings.assistant.disclosure.title')}
          />
        }
      />
      {risk.level === 'strong' && (
        <Note tone="warning">
          {risk.eu
            ? t('settings.assistant.disclosure.neverConfirmWarningEu', { name: assistantName(draft, t) })
            : t('settings.assistant.disclosure.neverConfirmWarning', { name: assistantName(draft, t) })}
        </Note>
      )}
    </>
  )
}

/** The three answers to "When a caller speaks another language", in the order the owner reads them. */
const SWITCH_MODES: { value: AssistantLanguages['mode']; title: MessageKey; description?: MessageKey }[] = [
  {
    value: 'english',
    title: msg('settings.assistant.languages.switch.none'),
    description: msg('settings.assistant.languages.switch.noneDescription'),
  },
  {
    value: 'any',
    title: msg('settings.assistant.languages.switch.any'),
    description: msg('settings.assistant.languages.switch.anyDescription'),
  },
  {
    value: 'allowed',
    title: msg('settings.assistant.languages.switch.allowed'),
  },
]

/** How many languages "Switch to the caller's language" names before "and N more"; all of them show once it is picked. */
const ANY_NAMES_SHOWN = 3

export function Languages({
  draft,
  set,
  onMainLanguage,
  onCountryLanguage,
  country,
  countryLanguage,
  installed,
  anyCovers,
}: SectionProps & {
  onMainLanguage: (code: Language) => void
  /** Back to following the workspace's country; none: can't change it (a member). */
  onCountryLanguage?: () => void
  /** The workspace's country in use, by name; null while it loads (no line yet). */
  country?: string | null
  /** The main language the country gives (mainLanguageOf with the workspace language). */
  countryLanguage?: Language
  installed?: readonly string[]
  /** What "Switch to the caller's language" covers on this install (voice.options anyLanguages); missing: every one offered. */
  anyCovers?: readonly string[]
}) {
  const ui = useLocale()
  const t = useT()
  const format = useFormat()
  const { mode } = draft.languages
  const main = mainOf(draft)
  const mainName = languageInSentence(main, ui)
  // Only languages a connected voice provider speaks (voice.options), and the ones already picked.
  const offered = offeredLanguages(installed, draft)
  // Each language in its own name and in the UI language ("Español · Spanish"), in the registry's order.
  // The country's language marked "(country default)", once the country is known.
  const languageOptions = countryDefaultOptions(
    offered.map(code => ({ value: code, label: languageLabel(code, ui) })),
    country ? countryLanguage : undefined,
    t,
  )
  // Searchable by a country too: "Mexico" finds Spanish (countries named in the UI language).
  const countries = useMemo(() => countryNames([format.region]), [format])
  const searchMain = useCallback(
    (options: readonly SearchOption[], query: string) => searchLanguages(options, query, countries, format.region),
    [countries, format],
  )
  // What "Switch to the caller's language" switches to. With a Flux model only Flux's languages; the others only when
  // picked (coordinator decision on LIN-268), so it is named, not left to read as the whole pick list.
  const anyOthers = anyModeOthers(anyCovers, offered, main)
  const anyLimited = !!anyCovers && offered.some(code => code !== main && !anyOthers.includes(code))
  const anyNames = anyOthers.map(code => languageInSentence(code, ui))
  // Picked, the list under it names them all; else the count and the first few, so the choice is clear before it.
  const anyDescription = !anyNames.length
    ? t('settings.assistant.languages.switch.anyDescription')
    : mode === 'any'
      ? t('settings.assistant.languages.switch.anyCount', { count: anyNames.length })
      : t('settings.assistant.languages.switch.anyCovers', {
          count: anyNames.length,
          languages: format.list(
            anyNames.length > ANY_NAMES_SHOWN + 1
              ? [
                  ...anyNames.slice(0, ANY_NAMES_SHOWN),
                  t('settings.assistant.languages.switch.anyMore', { count: anyNames.length - ANY_NAMES_SHOWN }),
                ]
              : anyNames,
          ),
        })
  const problem = languagesProblem(draft)
  return (
    <Section
      learnMore="greeting-and-languages"
      id="as-languages"
      title={t('settings.assistant.languages.title')}
      description={t('settings.assistant.languages.description')}
      help={{
        text: (
          <T
            k="settings.assistant.languages.help"
            values={{
              named: draft.name.trim() ? 'yes' : 'no',
              name: draft.name.trim(),
              link: appLink('#workspace/general/edit'),
            }}
          />
        ),
      }}
    >
      <div className="as-languages-main">
        <FormField id="as-languages-main" label={t('settings.assistant.languages.main')}>
          {/* Searchable: the list has every language a voice provider speaks, too long to scroll. */}
          <SearchSelect
            id="as-languages-main"
            label={t('settings.assistant.languages.main')}
            value={main}
            options={languageOptions}
            search={searchMain}
            listWidth={280}
            onChange={code => onMainLanguage(code as Language)}
          />
          {country && (
            <FollowsLine
              source="country"
              follows={draft.main_language_follows}
              sourceDefault={languageLabel(countryLanguage ?? 'en', ui)}
              controlId="as-languages-main"
              onReset={onCountryLanguage}
            />
          )}
        </FormField>
      </div>
      <fieldset className="as-languages-switch">
        <legend className="as-languages-q">{t('settings.assistant.languages.switch.label')}</legend>
        <div
          className="as-languages-modes k-radio-list"
          role="radiogroup"
          aria-label={t('settings.assistant.languages.switch.label')}
        >
          {SWITCH_MODES.map(m => (
            <Fragment key={m.value}>
              <RadioCard
                name="as-languages-mode"
                checked={mode === m.value}
                onPick={() => set('languages', { ...draft.languages, mode: m.value })}
                title={t(m.title, { language: mainName })}
                description={m.value === 'any' ? anyDescription : m.description && t(m.description)}
              />
              {/* Right under its answer, read-only: what it switches to, and how to get a language it leaves out. */}
              {m.value === 'any' && mode === 'any' && anyOthers.length > 0 && (
                <div className="as-languages-covered">
                  <ul className="as-languages-picked" aria-label={t('settings.assistant.languages.anyList')}>
                    {anyOthers.map(code => (
                      <li key={code} className="as-languages-chip">
                        {languageLabel(code, ui)}
                      </li>
                    ))}
                  </ul>
                  {anyLimited && <p className="k-field-desc">{t('settings.assistant.languages.anyNote')}</p>}
                </div>
              )}
            </Fragment>
          ))}
        </div>
        {mode === 'allowed' && (
          <PickedLanguages
            offered={offered}
            main={main}
            picked={pickedOthers(draft)}
            onChange={allowed => set('languages', { ...draft.languages, allowed })}
          />
        )}
        {/* An error, not a hint: Save is refused until it is fixed. */}
        {problem && (
          <span className="k-field-msg" role="alert">
            {problem}
          </span>
        )}
      </fieldset>
    </Section>
  )
}

/**
 * The languages the assistant may switch to: each a chip with a remove button, then a searchable "Add language" with
 * the ones offered that are neither the main language nor picked. Kept in the registry's order, as before.
 */
function PickedLanguages({
  offered,
  main,
  picked,
  onChange,
}: {
  offered: readonly Language[]
  main: Language
  picked: readonly Language[]
  onChange: (allowed: Language[]) => void
}) {
  const ui = useLocale()
  const t = useT()
  const addable = addableLanguages(offered, main, picked)
  return (
    <div className="as-languages-picked" role="group" aria-label={t('settings.assistant.languages.picked')}>
      {picked.map(code => {
        const label = languageLabel(code, ui)
        return (
          <span key={code} className="as-languages-chip">
            {label}
            <button
              type="button"
              className="as-languages-chip-x"
              title={t('settings.assistant.languages.remove', { language: label })}
              aria-label={t('settings.assistant.languages.remove', { language: label })}
              onClick={() => onChange(withoutLanguage(picked, code))}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        )
      })}
      {addable.length > 0 && (
        <span className="as-languages-add">
          <SearchSelect
            id="as-languages-add"
            value=""
            options={addable.map(code => ({ value: code, label: languageLabel(code, ui) }))}
            label={t('settings.assistant.languages.add')}
            empty={t('settings.assistant.languages.add')}
            listWidth={280}
            onChange={code => code && onChange(withLanguage(offered, main, picked, code as Language))}
          />
        </span>
      )}
    </div>
  )
}

/** How fast the assistant talks: a slider from 20% slower to 20% faster than the voice's own pace, Normal in the middle. */
function TalkingSpeedSection({ draft, set }: SectionProps) {
  const t = useT()
  const format = useFormat()
  const pct = draft.talking_speed_pct
  // "Normal", "8% slower", "15% faster".
  const by = format.number(Math.abs(pct - TALKING_SPEED_PCT_DEFAULT) / 100, { style: 'percent' })
  const label =
    pct === TALKING_SPEED_PCT_DEFAULT
      ? t('settings.assistant.speed.normal')
      : t(pct < TALKING_SPEED_PCT_DEFAULT ? 'settings.assistant.speed.slowerBy' : 'settings.assistant.speed.fasterBy', {
          percent: by,
        })
  return (
    <Section
      learnMore="silence-and-hanging-up"
      id="as-speed"
      title={t('settings.assistant.speed.title')}
      help={t('settings.assistant.speed.help')}
      // The value only once: at the default the "Normal" stop under the slider already says it.
      actions={pct !== TALKING_SPEED_PCT_DEFAULT && <span className="as-speed-value is-changed">{label}</span>}
    >
      <div className="as-speed">
        <input
          id="as-speed-range"
          type="range"
          min={TALKING_SPEED_PCT_MIN}
          max={TALKING_SPEED_PCT_MAX}
          step={1}
          value={pct}
          aria-label={t('settings.assistant.speed.title')}
          aria-valuetext={label}
          onChange={e => set('talking_speed_pct', Number(e.target.value))}
        />
        <div className="as-speed-stops">
          <span aria-hidden="true">{t('settings.assistant.speed.slower')}</span>
          <button
            type="button"
            className={pct === TALKING_SPEED_PCT_DEFAULT ? 'is-on' : undefined}
            disabled={pct === TALKING_SPEED_PCT_DEFAULT}
            title={t('settings.assistant.speed.back')}
            onClick={() => set('talking_speed_pct', TALKING_SPEED_PCT_DEFAULT)}
          >
            {t('settings.assistant.speed.normal')}
          </button>
          <span aria-hidden="true">{t('settings.assistant.speed.faster')}</span>
        </div>
      </div>
    </Section>
  )
}

const INTERRUPTION_TEXT: Record<InterruptionLevel, { label: MessageKey; description: MessageKey }> = {
  patient: {
    label: msg('settings.assistant.interruptions.patient.label'),
    description: msg('settings.assistant.interruptions.patient.description'),
  },
  normal: {
    label: msg('settings.assistant.interruptions.normal.label'),
    description: msg('settings.assistant.interruptions.normal.description'),
  },
  quick: {
    label: msg('settings.assistant.interruptions.quick.label'),
    description: msg('settings.assistant.interruptions.quick.description'),
  },
}

/**
 * What the assistant does when the caller talks over it: Patient, Normal or Quick, one segmented control (a radio
 * group: the arrow keys move the choice) with the picked level's line under it and each level's line as its tooltip.
 */
function InterruptionsSection({ draft, set }: SectionProps) {
  const t = useT()
  const name = assistantName(draft, t)
  const value = draft.interruptions
  const refs = useRef<Partial<Record<InterruptionLevel, HTMLButtonElement | null>>>({})
  const pick = (level: InterruptionLevel) => {
    set('interruptions', level)
    refs.current[level]?.focus()
  }
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step =
      e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    e.preventDefault()
    const at = INTERRUPTION_LEVELS.indexOf(value)
    pick(INTERRUPTION_LEVELS[(at + step + INTERRUPTION_LEVELS.length) % INTERRUPTION_LEVELS.length]!)
  }
  return (
    <Section
      id="as-interruptions"
      title={t('settings.assistant.interruptions.title')}
      help={t('settings.assistant.interruptions.help', { name })}
    >
      <div
        className="as-segmented"
        role="radiogroup"
        aria-label={t('settings.assistant.interruptions.title')}
        aria-describedby="as-interruptions-desc"
        onKeyDown={onKey}
      >
        {INTERRUPTION_LEVELS.map(level => {
          const on = level === value
          return (
            <button
              key={level}
              ref={el => {
                refs.current[level] = el
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              className={on ? 'is-on' : undefined}
              title={t(INTERRUPTION_TEXT[level].description, { name })}
              onClick={() => pick(level)}
            >
              {t(INTERRUPTION_TEXT[level].label)}
            </button>
          )
        })}
      </div>
      <p id="as-interruptions-desc" className="k-field-desc as-segmented-desc">
        {t(INTERRUPTION_TEXT[value].description, { name })}
      </p>
    </Section>
  )
}

/** A number in a settings sentence: a small field, labelled for screen readers by what it sets. */
function SentenceNumber({ id, label, value, onChange, invalid }: SentenceFieldProps) {
  return (
    <Input
      id={id}
      size="sm"
      className="as-inline as-inline-num"
      inputMode="numeric"
      aria-label={label}
      invalid={invalid}
      value={value}
      onChange={e => onChange(e.target.value)}
    />
  )
}

/** A short text in a settings sentence: as wide as what it says, up to the line. */
function SentenceText({ id, label, value, onChange, invalid, placeholder }: SentenceFieldProps) {
  const shown = value || placeholder || ''
  return (
    <Input
      id={id}
      size="sm"
      className="as-inline as-inline-text"
      // As wide as its words (a variable, so the phone layout can give it the whole line).
      style={{ '--as-inline-w': `calc(${Math.max(6, shown.length)} * 0.5em + 24px)` } as CSSProperties}
      aria-label={label}
      invalid={invalid}
      value={value}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
    />
  )
}

type SentenceFieldProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  placeholder?: string
}

/** Grows the closing text's box with what it says. */
function growBox(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight + 2}px`
}

/**
 * Silence on the line and Hanging up, as sentences with the values in them ("After [8] seconds of silence Maya asks
 * […], up to [2] times."): what it does is read once, in the controls themselves (LIN-766).
 */
function Advanced({ draft, set }: SectionProps) {
  const t = useT()
  const problem = silenceIssue(draft)
  const errorFor = (field: SilenceField) => (problem?.field === field ? problem.message : null)
  const errorsOf = (...fields: SilenceField[]) => {
    const message = fields.map(errorFor).find(Boolean)
    return message ? <FormMessage>{message}</FormMessage> : null
  }
  const name = assistantName(draft, t)
  const field = (key: keyof Draft & string) => ({
    value: String(draft[key] ?? ''),
    onChange: (v: string) => set(key, v as never),
  })
  return (
    <>
      <Section
        id="as-advanced"
        learnMore="silence-and-hanging-up"
        title={t('settings.assistant.silence.title')}
        help={t('settings.assistant.silence.help', { name })}
      >
        <p className="as-sentence">
          <T
            k="settings.assistant.silence.sentence"
            values={{
              name,
              gap: () => (
                <SentenceNumber
                  id="as-silence-gap"
                  label={t('settings.assistant.silence.gap')}
                  invalid={!!errorFor('gap')}
                  {...field('silence_first_gap_s')}
                />
              ),
              reminder: () => (
                <SentenceText
                  id="as-silence-reminder"
                  label={t('settings.assistant.silence.reminder')}
                  invalid={!!errorFor('reminder')}
                  placeholder={DEFAULT_SILENCE_REMINDER}
                  {...field('silence_reminder')}
                />
              ),
              times: () => (
                <SentenceNumber
                  id="as-silence-times"
                  label={t('settings.assistant.silence.times')}
                  invalid={!!errorFor('times')}
                  {...field('silence_reminders')}
                />
              ),
            }}
          />
        </p>
        <p className="help as-sentence-note">{t('settings.assistant.silence.notWhileTransferred')}</p>
        {errorsOf('gap', 'reminder', 'times')}
      </Section>
      <Section
        id="as-hang-up"
        learnMore="silence-and-hanging-up"
        title={t('settings.assistant.hangUp.title')}
        help={t('settings.assistant.hangUp.help', { name })}
      >
        <p className="as-sentence">
          <T
            k="settings.assistant.hangUp.goodbyeSentence"
            values={{
              name,
              goodbye: () => (
                <SentenceText
                  id="as-goodbye-line"
                  label={t('settings.assistant.hangUp.goodbye')}
                  invalid={!!errorFor('goodbye')}
                  {...field('goodbye_line')}
                />
              ),
            }}
          />
        </p>
        {errorsOf('goodbye')}
        <div className="as-sentence-block">
          <p className="as-sentence">
            <T
              k="settings.assistant.hangUp.silenceSentence"
              values={{
                name,
                seconds: () => (
                  <SentenceNumber
                    id="as-silence-hang-up"
                    label={t('settings.assistant.hangUp.afterSilence')}
                    invalid={!!errorFor('hangUp')}
                    {...field('silence_hang_up_s')}
                  />
                ),
              }}
            />
          </p>
          <Textarea
            id="as-silence-closing"
            ref={el => growBox(el)}
            className="as-closing"
            rows={1}
            aria-label={t('settings.assistant.hangUp.closing')}
            invalid={!!errorFor('closing')}
            value={draft.silence_closing}
            onChange={e => {
              set('silence_closing', e.target.value)
              growBox(e.target)
            }}
          />
        </div>
        {errorsOf('hangUp', 'closing')}
        <p className="as-sentence">
          <T
            k="settings.assistant.hangUp.longestSentence"
            values={{
              minutes: () => (
                <SentenceNumber
                  id="as-max-call"
                  label={t('settings.assistant.hangUp.longest')}
                  invalid={!!errorFor('longest')}
                  {...field('max_call_minutes')}
                />
              ),
            }}
          />
        </p>
        {errorsOf('longest')}
      </Section>
    </>
  )
}

/**
 * What assistant.update gets for `clean` (a normalized draft): only the fields that differ from `base`, so a save never
 * writes what it did not change (an API of the release before does not know every field; the server checks the
 * languages and the transfer numbers only when they change).
 */
function updateOf(clean: Draft, base: Draft): Record<string, unknown> {
  const fields = (d: Draft): Record<string, unknown> => ({
    name: d.name,
    greeting: d.greeting,
    ai_disclosure: d.ai_disclosure,
    communication_style: d.communication_style,
    business_profile: profileOf(d),
    ...outsideToSave(d),
    transfers: transfersToSave(d),
    ...silenceToSave(d),
    behaviours: behavioursToSave(d),
    ...languagesToSave(d),
    ...levelChoicesToSave(d),
    realtime_voice: d.realtime_voice,
    talking_speed_pct: d.talking_speed_pct,
    interruptions: d.interruptions,
    email_rules: d.email_rules,
  })
  const next = fields(clean)
  const before = fields(base)
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])),
  )
}

/** The draft's fields of one section on top of the saved assistant: what that section's Save writes. */
function sectionOf(saved: Draft, draft: Draft, section: Exclude<SectionId, OwnSection>): Draft {
  const picked = Object.fromEntries(sectionFields[section].map(key => [key, draft[key]]))
  return { ...saved, ...picked }
}

/** `isInstanceAdmin`: the member runs the server (a test call nobody answers says what to fix there). */
/** `agentChange`: owners and admins; the strip to finish the setup until go-live, then the top bar's buttons (AgentChange.tsx). */
/** `undoable`: a toast with Undo for a change the page undoes itself (removing a call email rule). */
type Props = {
  canEdit: boolean
  /** The person changes the workspace's settings (settings:write), also when support access keeps this tab read-only. */
  canManage?: boolean
  toast: (text: string) => void
  isInstanceAdmin?: boolean
  agentChange?: boolean
  undoable?: Undoable
  /** Where numbers can be bought or connected (Assistant › Phone's Add a number). */
  phoneSetup?: PhoneSetupStatus | null
  /** On a bill: what each number beyond the included one costs a month; null otherwise. */
  includedNumberMaxCents?: number | null
}

type FormProps = Props & {
  assistant: Assistant
  assistants: Assistant[]
  numbers: PhoneNumber[]
  onPick: (id: string) => void
}

function Form({
  assistant,
  assistants,
  numbers,
  onPick,
  canEdit,
  canManage = canEdit,
  toast,
  isInstanceAdmin = false,
  agentChange = false,
  undoable,
  phoneSetup = null,
  includedNumberMaxCents = null,
}: FormProps) {
  const t = useT()
  const run = useRun()
  const page = `assistant/${assistant.id}`
  const voiceOptions = useVoiceOptions().data
  const setUp = pipelinesOf(voiceOptions)
  const testCall = useTestCall(canEdit, assistant, isInstanceAdmin)
  // In-call SMS (LIN-941): only while a server admin has it on for the workspace.
  const textsOn = useWorkspaceSettings().data?.textsEnabled === true
  /** A save was refused over a transfer contact: its errors show from then on. */
  const [transferSaveTried, setTransferSaveTried] = useState(false)
  const [emailSaveTried, setEmailSaveTried] = useState(false)
  const workspaceLanguage = useWorkspaceLanguage()
  const workspaceCountry = useWorkspaceCountry()
  const savedJson = JSON.stringify(draftOf(assistant, workspaceLanguage))
  const saved = useMemo(() => JSON.parse(savedJson) as Draft, [savedJson])
  const [draft, setDraft] = useState(() => keptDraft(assistant.id) ?? saved) // an edit left unsaved earlier comes back
  const mergedFrom = useRef(saved)
  const dirty = isDirty(draft, saved)
  useEffect(() => keepDraft(assistant.id, dirty ? draft : null), [assistant.id, draft, dirty])
  useEffect(() => {
    // A change from elsewhere: untouched fields follow it, the user's unsaved edits stay.
    const previous = mergedFrom.current
    mergedFrom.current = saved
    if (previous !== saved) setDraft(d => mergeDraft(d, previous, saved))
  }, [saved])
  const set: SectionProps['set'] = (key, value) => setDraft(d => ({ ...d, [key]: value }))
  // The page follows the level picked here at once, before it is saved: Ultra answers with the realtime model's voices.
  const realtime = draft.call_quality === 'ultra'
  const openItems = openGroupCount(useRows('knowledge_questions'), assistant.id)
  const bookingTodo = useNeedsCalendar(canEdit)
    ? t('settings.assistant.section.booking.needsCalendar', { name: assistantName(saved, t) })
    : null
  const shown = useMemo(
    () =>
      sectionsFor(sectionsIn(t, assistantName(saved, t)), canEdit, openItems, bookingTodo).filter(
        s => s.id !== 'texts' || textsOn,
      ),
    [t, canEdit, openItems, bookingTodo, saved, textsOn],
  )
  const current = useSection(page, shown)
  // `#assistant/<id>/advanced/webhook` (also where the old Webhook section's links land): Advanced, at the webhook.
  const item = sectionParts(page, window.location.hash).item
  useEffect(() => {
    if (current === 'advanced' && item === WEBHOOK_ITEM) return scrollToWhileSettling(WEBHOOK_SECTION_ID)
  }, [current, item])
  const hoursOn = useBusinessHoursOn()
  const unsaved = useMemo(() => {
    const clean = [normalized(draft), normalized(saved)] as const
    const marked = new Set<SectionId>(
      (Object.keys(sectionFields) as Exclude<SectionId, OwnSection>[]).filter(id =>
        sectionFields[id].some(key => JSON.stringify(clean[0][key]) !== JSON.stringify(clean[1][key])),
      ),
    )
    return marked
  }, [draft, saved])

  const outboundCountries = useOutboundCountries()

  /** Shows the section a field is in, then puts the cursor there. */
  function goTo(section: SectionId, field: string) {
    if (section !== current) window.location.hash = sectionHash(page, section)
    setTimeout(() => document.getElementById(field)?.focus(), 0)
  }

  /**
   * Save writes the open section's text fields (the rest of the draft stays as it is, with its dot in the nav); a
   * switch, a select or a pick saves at once (saveNow). Hours, holidays, booking and texts save on their own.
   */
  function save(e: FormEvent) {
    e.preventDefault()
    if (isOwnSection(current)) return
    const next = sectionOf(saved, draft, current)
    // Name and greeting show their error under the field: go there instead of a toast that outlives the fix.
    if (nameProblem(next.name)) return goTo('general', 'as-name')
    if (!next.greeting.trim()) return goTo('general', 'as-greet')
    const transfer = transferProblem(next, outboundCountries)
    if (transfer) {
      setTransferSaveTried(true)
      return goTo('transfers', transferFieldId(transfer.index, transfer.field))
    }
    if (silenceProblem(next)) return goTo('advanced', 'as-silence-gap')
    if (languagesProblem(next)) return goTo('general', 'as-languages-mode')
    const noTopic = next.email_rules.rules.findIndex(r => !r.when.trim())
    if (noTopic >= 0) {
      setEmailSaveTried(true)
      return goTo('emails', emailRuleWhenId(noTopic))
    }
    const problem = draftProblem(next, outboundCountries)
    if (problem) return toast(problem)
    const clean = normalized(next)
    const changes = updateOf(clean, normalized(saved))
    if (Object.keys(changes).length) void run('assistant.update', { assistantId: assistant.id, ...changes })
    // The section shows what was saved, so it is not "dirty" any more; other sections keep their edits.
    setDraft(d => ({ ...d, ...Object.fromEntries(sectionFields[current].map(key => [key, clean[key]])) }))
    toast(t('settings.assistant.saved'))
  }

  /**
   * A switch, a select or a pick: saved at once, with Undo (rule 5). `change` turns an assistant's settings into the new
   * ones; it runs on the saved settings (what is written) and on the draft (so unsaved text edits stay). A change that
   * can't be saved yet (languages to pick without one picked) waits in the draft for Save.
   */
  function saveNow(change: (d: Draft) => Draft, note?: (next: Draft) => string | null) {
    const before = normalized(saved)
    const next = normalized(change(saved))
    setDraft(d => change(d))
    if (languagesProblem(next) || !canEdit) return
    const changes = updateOf(next, before)
    if (!Object.keys(changes).length) return
    void run('assistant.update', { assistantId: assistant.id, ...changes })
    const label = note?.(next) ?? t('settings.assistant.saved')
    const changed = (Object.keys(next) as (keyof Draft)[]).filter(
      key => JSON.stringify(next[key]) !== JSON.stringify(before[key]),
    )
    const undo = () => {
      setDraft(d => ({ ...d, ...Object.fromEntries(changed.map(key => [key, before[key]])) }))
      void run('assistant.update', { assistantId: assistant.id, ...updateOf(before, next) })
    }
    if (undoable) undoable(label, '', undo)
    else toast(label)
  }
  /** On a new level, what the calls cost now (or which level, where there are no prices). */
  const levelNote = (next: Draft) =>
    levelSavedNote(assistantName(next, t), next.call_quality, saved.call_quality, voiceOptions?.callQuality)
  /**
   * A new main language: its default texts. The voice follows in VoiceSettings, which switches it when it can't
   * perform the assistant's languages (the same for a change of the other languages).
   */
  function changeMainLanguage(code: Language) {
    saveNow(d => withMainLanguage(d, code))
  }
  /** "Use country default": the workspace language again, and it follows the country from then on. */
  function followCountryLanguage() {
    saveNow(d => withMainLanguage(d, mainLanguageOf(null, workspaceLanguage), true))
  }
  /** One of the fields that save at once (a switch, a select, a pick). */
  const setNow: SectionProps['set'] = (key, value) => saveNow(d => ({ ...d, [key]: value }))

  /** Cancel: the open section's fields as saved; the other sections keep their edits. */
  function cancel() {
    if (isOwnSection(current)) return
    setDraft(d => sectionOf(d, saved, current))
  }
  // The bar shows only for the open section's own unsaved edits; another section's keep their dot in the nav.
  const changed = !isOwnSection(current) && unsaved.has(current)

  // Hours and holidays have forms of their own; everything else is inside the draft's form.
  const body = (
    <>
      <fieldset className="st-fields" disabled={!canEdit}>
        {current === 'business' && (
          <Knowledge assistant={assistant} draft={draft} set={set} replace={setDraft} canEdit={canEdit} toast={toast} />
        )}
        {current === 'general' && (
          <>
            <Greeting
              draft={draft}
              set={set}
              savedName={assistant.name}
              hoursOn={hoursOn}
              canEdit={canEdit}
              recordCalls={assistant.record_calls !== false}
            />
            <Languages
              draft={draft}
              set={setNow}
              onMainLanguage={changeMainLanguage}
              onCountryLanguage={canEdit ? followCountryLanguage : undefined}
              country={workspaceCountry ? phoneCountryName(workspaceCountry.country, i18n()) : null}
              countryLanguage={mainLanguageOf(null, workspaceLanguage)}
              installed={voiceOptions?.languages}
              anyCovers={voiceOptions?.anyLanguages ?? voiceOptions?.languages}
            />
            <NotAnswered setUp={setUp} />
            <CallQualitySettings
              picks={draft}
              onChange={picks => saveNow(d => ({ ...d, ...picks }), levelNote)}
              name={assistantName(draft, t)}
              savedLevel={saved.call_quality}
            />
            {/* With nothing that answers, the note in Answering calls already names the missing voice: the Voice card
                would only say it again (one note per page). */}
            {!(nothingAnswers(setUp) && !realtime && voiceOptions && !voiceOptions.provider) && (
              <VoiceLoading>
                {realtime ? (
                  <RealtimeVoiceSettings
                    voice={draft.realtime_voice}
                    onPick={v => setNow('realtime_voice', v)}
                    canEdit={canEdit}
                    language={mainOf(draft)}
                    otherLanguages={otherLanguagesOf(draft.languages)}
                    assistantName={assistantName(draft, t)}
                  />
                ) : (
                  <VoiceSettings
                    assistantId={assistant.id}
                    voice={draft.voice}
                    onPick={v => saveNow(d => ({ ...d, voice: withPickedVoice(v, d.voice) }))}
                    canEdit={canEdit}
                    toast={toast}
                    language={mainOf(draft)}
                    otherLanguages={otherLanguagesOf(draft.languages)}
                    assistantName={assistantName(draft, t)}
                  />
                )}
              </VoiceLoading>
            )}
          </>
        )}
        {current === 'rules' && <Behaviours draft={draft} set={setNow} change={change => saveNow(change)} />}
        {current === 'transfers' && (
          <>
            <TransfersSummary name={assistantName(draft, t)} transfers={draft.transfers} hoursOn={hoursOn} />
            <TransferContacts
              transfers={draft.transfers}
              onChange={list => set('transfers', list)}
              hoursOn={hoursOn}
              assistantName={assistantName(draft, t)}
              showErrors={transferSaveTried}
            />
          </>
        )}
        {current === 'advanced' && (
          <>
            <TalkingSpeedSection draft={draft} set={set} />
            <InterruptionsSection draft={draft} set={set} />
            <Advanced draft={draft} set={set} />
          </>
        )}
      </fieldset>
      {/* Outside the fieldset: every member switches their own call emails here; the rules are read-only for members. */}
      {current === 'emails' && (
        <CallEmails
          name={assistantName(draft, t)}
          rules={draft.email_rules}
          onChange={update => setDraft(d => ({ ...d, email_rules: update(d.email_rules) }))}
          canEdit={canEdit}
          undoable={undoable}
          showErrors={emailSaveTried}
        />
      )}
      {current === 'booking' && (
        <CalendarSettings assistant={assistant} canEdit={canEdit} canManage={canManage} toast={toast} />
      )}
      {current === 'booking' && <BackToIntegrations key="booking" />}
      {current === 'texts' && <Texts assistant={assistant} canEdit={canEdit} undoable={undoable} toast={toast} />}
      {canEdit && <SaveBar dirty={changed} onCancel={cancel} />}
    </>
  )

  return (
    <SettingsLayout
      page={page}
      title={t('settings.assistant.title')}
      context={
        <AssistantHeader
          assistant={assistant}
          assistants={assistants}
          numbers={numbers}
          canEdit={canEdit}
          onPick={onPick}
          toast={toast}
        />
      }
      actions={<TestCallButton session={testCall} />}
      banner={
        <>
          {agentChange && (
            <AgentSetupStrip target={{ kind: 'assistant', assistantId: assistant.id }} name={assistant.name} />
          )}
          <TestCallPanel session={testCall} />
        </>
      }
      sections={shown}
      current={current}
      unsaved={unsaved}
    >
      {/* Members: why nothing here can change, once on top (the webhook's card in Advanced says it for itself). */}
      {!canEdit &&
        // Email notifications: every member switches their own row there.
        (current === 'emails' ? <Note tone="info">{t('settings.assistant.emails.readOnly')}</Note> : <ReadOnlyNote />)}
      {current === 'phone' ? (
        <AssistantPhone
          assistant={assistant}
          canEdit={canEdit}
          phoneSetup={phoneSetup}
          includedNumberMaxCents={includedNumberMaxCents}
        />
      ) : current === 'hours' ? (
        <>
          <BusinessHours canEdit={canEdit} />
          {/* Holidays close days only while hours are used (businessHoursFor); vacation mode works either way. */}
          {hoursOn && <Holidays canEdit={canEdit} toast={toast} />}
          <VacationMode canEdit={canEdit} toast={toast} />
        </>
      ) : (
        <>
          <form onSubmit={save} onKeyDown={e => onSaveKey(e, canEdit && changed)}>
            {body}
          </form>
          {/* The webhook saves on its own, so it sits outside the draft's form, last in Advanced. */}
          {current === 'advanced' && (
            <Webhooks assistantId={assistant.id} canEdit={canEdit} canManage={canManage} toast={toast} />
          )}
          {current === 'advanced' && <BackToIntegrations key="advanced" />}
        </>
      )}
    </SettingsLayout>
  )
}

/**
 * The calendar connect returns to `#assistant/calendar?…` (the API does not know which assistant):
 * back to the assistant it started from, with the result for the page to show.
 */
function returnFromCalendarConnect(assistants: Assistant[]) {
  const [path, query] = window.location.hash.replace(/^#/, '').split('?')
  if (path !== 'assistant/calendar' && path !== 'assistant/booking') return
  let id: string | null = null
  try {
    id = sessionStorage.getItem(CONNECT_RETURN_KEY)
    sessionStorage.removeItem(CONNECT_RETURN_KEY)
  } catch {}
  const assistant = assistants.find(a => a.id === id) ?? assistants[0]
  if (assistant) history.replaceState(null, '', `#assistant/${assistant.id}/booking${query ? `?${query}` : ''}`)
}

/** Old and short links in place (assistantLinks.ts): the address says what is on screen. */
function rewriteOldAssistantHash(assistants: Assistant[]) {
  const next = canonicalAssistantHash(
    window.location.hash,
    assistants.map(a => a.id),
  )
  if (next) history.replaceState(null, '', next)
}

/** The assistant the hash names (`#assistant/<id>/<section>`), else the workspace's first. */
function assistantInHash(assistants: Assistant[]): Assistant | undefined {
  const [, id] = window.location.hash.replace(/^#/, '').split('?')[0]!.split('/')
  return assistants.find(a => a.id === id) ?? assistants[0]
}

/** Whether the workspace uses business hours (Settings, Business hours): then greeting and instructions get an outside variant. */
const useBusinessHoursOn = (): boolean => useWorkspaceSettings().data?.businessHoursOn ?? false

/** How many cards each section shows, so its skeleton has the same number and nothing jumps when they arrive. */
const SECTION_CARDS: Record<SectionId, number> = {
  phone: 1,
  general: 4,
  business: 1,
  hours: 3,
  rules: 1,
  transfers: 1,
  emails: 3,
  booking: 3,
  texts: 1,
  advanced: 4,
}

/** The section the hash names (`#assistant/<id>/<section>` or `#assistant/<section>`, old ids too), else the first. */
function sectionInHash(): SectionId {
  const [, ...parts] = window.location.hash.replace(/^#/, '').split('?')[0]!.split('/')
  for (const part of parts.slice(0, 2)) {
    const id = OLD_SECTIONS[part] ?? part
    if (ASSISTANT_SECTIONS.includes(id as SectionId)) return id as SectionId
  }
  return ASSISTANT_SECTIONS[0]!
}

/**
 * Before the assistants first arrive on this device: the page's frame, never "No assistant yet". The header has the
 * real one's shape (the name, the row of number chips, the test call button) and the section one card per real card.
 */
function AssistantSkeleton({ slow }: { slow: boolean }) {
  const t = useT()
  if (slow) return <LoadProblem what={t('settings.assistant.load')} slow />
  const current = sectionInHash()
  return (
    <SettingsLayout
      page="assistant"
      title={t('settings.assistant.title')}
      context={
        <div className="as-head">
          <div className="as-title">
            <span className="as-name">
              <Skeleton shape="text" width={64} />
            </span>
          </div>
          <div className="as-numbers">
            <Skeleton width={120} height={24} />
          </div>
        </div>
      }
      actions={<Skeleton width={136} height={32} />}
      sections={sectionsIn(t, t('common.assistant.unnamed'))}
      current={current}
    >
      <Loading
        what={t('settings.assistant.load')}
        loading
        skeleton={Array.from({ length: SECTION_CARDS[current] }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder cards never reorder
          <SkeletonSection key={i} fields={1} />
        ))}
      />
    </SettingsLayout>
  )
}

export function AssistantSettings(props: Props) {
  const t = useT()
  const assistants = useAssistants()
  const loadState = useLoadState('assistants')
  const numbers = useRows('phone_numbers').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const [, rerender] = useState(0)
  useEffect(() => {
    const onHash = () => rerender(n => n + 1)
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  if (assistants.length) {
    returnFromCalendarConnect(assistants)
    rewriteOldAssistantHash(assistants)
  }
  const assistant = assistantInHash(assistants)
  // The skeleton stays until the gate lets it go (no flash, no blink), then the assistant's page takes its place.
  const held = useLoading(!assistant && loadState === 'loading').phase !== 'content'
  const onPick = useCallback((id: string) => {
    window.location.hash = `#assistant/${id}/${ASSISTANT_SECTIONS[0]!}`
  }, [])
  return (
    <div className="page">
      {assistant && !held ? (
        <Form
          key={assistant.id}
          assistant={assistant}
          assistants={assistants}
          numbers={numbers}
          onPick={onPick}
          {...props}
        />
      ) : loadState !== 'ready' || held ? (
        <AssistantSkeleton slow={loadState === 'slow'} />
      ) : (
        <div className="empty">
          <b>{t('settings.assistant.empty')}</b>
        </div>
      )}
    </div>
  )
}
