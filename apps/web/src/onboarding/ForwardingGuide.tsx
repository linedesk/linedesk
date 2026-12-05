// The forwarding instructions for one line: a country picker, a carrier picker that searches that country's guides
// (and the apps for every country), then the one instruction for the chosen carrier (codes to type in the phone app,
// with Copy, a tap-to-dial link on Android and a QR code on laptops; or numbered settings steps for phone systems), how to turn it off and check it, and what
// typically goes wrong. Used by onboarding and Settings › Phone numbers.
import {
  abroadWarning,
  type ForwardingGuide,
  type ForwardingMode,
  findGuide,
  forwardingCountries,
  forwardingGuideById,
  forwardingInstructions,
  type ForwardingPath,
  forwardingPath,
  guideCountry,
  guideInCountry,
  guideKindForLine,
  guideKindLabels,
  guideModes,
  guidesForCountry,
  hasForwardingCountry,
  isFallbackGuide,
  OTHER_COUNTRY,
  phoneCountryName,
  preselectForwardingCountry,
  type ResolvedCode,
  searchForwardingGuides,
} from '@linedesk/actions'
import { T, useT } from '@linedesk/i18n/react'
import { Fragment, type KeyboardEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { intlLocale } from '../i18n/format.ts'
import { i18n } from '../i18n/index.tsx'
import { useWorkspaceSettings } from '../settings/settings-api.ts'
import { useAssistantName, useAssistants } from '../store.tsx'
import { ExternalLink } from '../ui/AppLink.tsx'
import { optionGroups } from '../ui/controls.tsx'
import { FoldOut } from '../ui/FoldOut.tsx'
import { useActiveOptionInView, useAnchoredList } from '../ui/floating.ts'
import { Card } from '../ui/form.tsx'
import { Button, cx, Icon } from '../ui/kit.tsx'
import { SettingRow, SettingRows } from '../ui/SettingRow.tsx'
import { encodeQr, qrPath } from '../ui/qr.ts'
import { useMediaQuery } from '../ui/useMediaQuery.ts'
import { CopyButton } from './Frame.tsx'
import { dialPath } from './flow.ts'
import { type GuidePickedBy, ownerPick } from './forwarding-check.ts'
import './forwarding-guide.css'
import { readStored, writeStored } from '../safeStorage.ts'
import { usePhoneFormat } from '../workspaceLocale.ts'

const guideKey = (numberId: string) => `linedesk.forwardingGuide.${numberId}`
const guideByKey = (numberId: string) => `linedesk.forwardingGuideBy.${numberId}`

/**
 * The guide picked for a number, remembered in this browser so Settings shows the carrier chosen in onboarding,
 * with who picked it (the owner in the picker, or a carrier lookup) and the guide the owner picked by hand, if any.
 * null until the owner picks one or a lookup finds it: no carrier is assumed. Storage can be missing or blocked: then
 * nothing is remembered.
 */
export function useForwardingGuide(
  numberId: string,
): [string | null, (guideId: string, by?: GuidePickedBy) => void, string | null] {
  const [state, setState] = useState<{ id: string | null; byOwner: string | null }>(() => {
    const saved = readStored('local', guideKey(numberId))
    if (!saved || !forwardingGuideById(saved)) return { id: null, byOwner: null }
    return { id: saved, byOwner: ownerPick(saved, readStored('local', guideByKey(numberId))) }
  })
  const pick = (id: string, by: GuidePickedBy = 'owner') => {
    setState({ id, byOwner: by === 'owner' ? id : null })
    // Not remembered where storage is blocked; the pick still applies on this page.
    writeStored('local', guideKey(numberId), id)
    writeStored('local', guideByKey(numberId), by === 'lookup' ? 'lookup' : null)
  }
  return [state.id, pick, state.byOwner]
}

/**
 * The line under a guide in the picker: for a phone system, which calls it can forward (missed calls, every call, or
 * both), since that decides whether it fits the number's mode; else the kind of line and its network.
 */
const guideDescription = (g: ForwardingGuide, t: ReturnType<typeof useT>) => {
  if (g.kind === 'phone_system') {
    const modes = guideModes(g)
    if (modes.length > 0)
      return t('onboarding.forwarding.systemModes', {
        modes: modes.length > 1 ? 'both' : modes[0] === 'forward_all' ? 'all' : 'missed',
      })
  }
  return g.network
    ? t('onboarding.forwarding.guideNetwork', { kind: guideKindLabels[g.kind], network: g.network })
    : guideKindLabels[g.kind]
}

const countryKey = (numberId: string) => `linedesk.forwardingCountry.${numberId}`

/**
 * The country whose carriers the guide lists for a number: the one picked for it in this browser, else the country of
 * the guide picked, else the most likely one (preselectForwardingCountry: the workspace's country as set, the
 * assistant number's country, the workspace's, the business number's, the browser's locale, the US). Worked out on every render, so it follows the
 * workspace settings once they load, until the owner picks one.
 */
function useForwardingCountry(numberId: string, e164: string, guideId: string | null): [string, (c: string) => void] {
  const [picked, setPicked] = useState<string | null>(() => {
    const saved = readStored('local', countryKey(numberId))
    return saved && (saved === OTHER_COUNTRY || hasForwardingCountry(saved)) ? saved : null
  })
  const settings = useWorkspaceSettings().data
  const businessNumber = (useAssistants()[0]?.business_profile as { phone?: string } | undefined)?.phone
  const guide = guideId ? findGuide(guideId) : undefined
  const country =
    picked ??
    (guide ? guideCountry(guide) : null) ??
    preselectForwardingCountry({
      country: settings?.country ?? null,
      assistantNumber: e164,
      workspaceCountry: settings?.holidays?.country ?? null,
      businessNumber,
      locale: typeof navigator === 'undefined' ? null : navigator.language,
    })
  const pick = (code: string) => {
    setPicked(code)
    writeStored('local', countryKey(numberId), code)
  }
  return [country, pick]
}

/**
 * The country and guide picked for a number. The guide shown is only one of the country's: after the owner switches
 * the country, the carrier picker is empty until they pick one there. A guide picked elsewhere (a carrier lookup
 * of the business number) brings its own country with it.
 */
export function useForwardingPick(number: { id: string; e164: string }) {
  const [guideId, setGuideId, pickedByOwner] = useForwardingGuide(number.id)
  const [country, setCountry] = useForwardingCountry(number.id, number.e164, guideId)
  const saved = guideId ? findGuide(guideId) : undefined
  const guide = saved && guideInCountry(saved, country) ? saved : undefined
  const setGuide = (id: string, by?: GuidePickedBy) => {
    const g = findGuide(id)
    const home = g && !guideInCountry(g, country) ? guideCountry(g) : null
    if (home) setCountry(home)
    setGuideId(id, by)
  }
  // The business line's type from the carrier lookup (ForwardingCheck `onLineType`): the list and the steps follow it.
  const [lineType, setLineType] = useState<string | null>(null)
  return { country, setCountry, guide, guideId: guide?.id ?? null, setGuide, pickedByOwner, lineType, setLineType }
}

/** `group`: the heading the item is listed under (Carriers, Phone systems); consecutive items share one. */
type PickerItem = { id: string; name: string; description?: string; group?: string }

/**
 * A search field with a list: typing filters it, arrow keys move, Enter picks, Esc closes. The carrier picker and
 * the country picker.
 */
function SearchPicker({
  value,
  items,
  onChange,
  id,
  label,
  placeholder,
  listLabel,
  empty,
  className,
}: {
  /** null: none picked yet, the field shows empty. */
  value: string | null
  /** The items matching what was typed, best first; all of them for an empty search. */
  items: (query: string) => PickerItem[]
  onChange: (id: string) => void
  id: string
  /** The field's name when no visible <label htmlFor={id}> names it. */
  label?: string
  placeholder: string
  listLabel: string
  empty: string
  className?: string
}) {
  const current = value ? items('').find(i => i.id === value) : undefined
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const matches = useMemo(() => items(query), [items, query])
  useAnchoredList(open, root, list, { match: true })

  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  })
  const pointAt = useActiveOptionInView(open, listId, active, setActive)

  function show() {
    setQuery('')
    setActive(
      Math.max(
        0,
        items('').findIndex(i => i.id === value),
      ),
    )
    setOpen(true)
  }
  function close() {
    setOpen(false)
    setQuery('')
  }
  function pick(item: PickerItem) {
    close()
    input.current?.blur()
    if (item.id !== value) onChange(item.id)
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return show()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive(i => Math.min(matches.length - 1, Math.max(0, i + step)))
    } else if (e.key === 'Enter' && open) {
      // The step's own Enter (continue) must not fire while picking.
      e.preventDefault()
      e.stopPropagation()
      const item = matches[active]
      if (item) pick(item)
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  return (
    <div className={cx('k-select fg-picker', className)} ref={root}>
      <span className="k-input fg-search">
        <Icon name="search" size={14} />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={open ? query : (current?.name ?? '')}
          // Focus alone (a dialog focuses its first field) doesn't open the list; typing replaces the shown name.
          onFocus={e => e.target.select()}
          onClick={() => !open && show()}
          onChange={e => {
            // Typing while the list is closed starts a new search, not one after the shown name.
            const typed = e.target.value
            const name = current?.name ?? ''
            setQuery(!open && name && typed.startsWith(name) ? typed.slice(name.length) : typed)
            setActive(0)
            setOpen(true)
          }}
          onKeyDown={onKey}
          onBlur={() => open && close()}
        />
        <Icon name="down" size={14} />
      </span>
      {open && (
        <div
          ref={list}
          id={listId}
          popover="manual"
          className="k-select-list fg-list k-float"
          role="listbox"
          aria-label={listLabel}
        >
          {matches.length === 0 && <div className="fg-empty">{empty}</div>}
          {optionGroups(matches).map(run => {
            const options = run.options.map((item, j) => {
              const i = run.start + j
              return (
                <div
                  key={item.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={item.id === value}
                  className={cx('k-select-opt', i === active && 'active')}
                  onMouseEnter={() => pointAt(i)}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => pick(item)}
                >
                  <span className="k-select-opt-t">
                    <span>{item.name}</span>
                    {item.description && <small>{item.description}</small>}
                  </span>
                  {item.id === value && <Icon name="check" size={14} />}
                </div>
              )
            })
            if (run.group === undefined) return <Fragment key={run.start}>{options}</Fragment>
            const headingId = `${listId}-g${run.start}`
            return (
              <div key={run.start} role="group" aria-labelledby={headingId} className="k-select-group">
                <div id={headingId} role="presentation" className="k-select-group-h">
                  {run.group}
                </div>
                {options}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * The carriers and phone systems of `country`. Typing filters by name, former name or network ("openphone",
 * "metro", "verizon network").
 */
export function CarrierPicker({
  value,
  onChange,
  id,
  label,
  country,
  lineType,
}: {
  value: string | null
  onChange: (guideId: string) => void
  id: string
  label?: string
  country: string
  /** The business line's type from the carrier lookup: carriers of its kind are listed first. */
  lineType?: string | null
}) {
  const t = useT()
  const items = useCallback(
    (query: string) =>
      searchForwardingGuides(query, country, lineType).map(g => ({
        id: g.id,
        name: g.name,
        description: guideDescription(g, t),
        group:
          g.kind === 'phone_system'
            ? t('onboarding.forwarding.groupSystems')
            : t('onboarding.forwarding.groupCarriers'),
      })),
    [country, t, lineType],
  )
  // The catch-all of the line's kind ("Another landline carrier" for a landline), else the cell one.
  const fallbacks = guidesForCountry(country).filter(isFallbackGuide)
  const fallback =
    (guideKindForLine(lineType) === 'landline' ? fallbacks.find(g => g.kind === 'landline') : undefined) ??
    fallbacks.find(g => g.kind === 'mobile' && /other-mobile$/.test(g.id))
  return (
    <SearchPicker
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      items={items}
      placeholder={t('onboarding.forwarding.carrierSearch')}
      listLabel={t('onboarding.forwarding.carrierList')}
      empty={t('onboarding.forwarding.carrierEmpty', {
        fallback: fallback?.name ?? t('onboarding.forwarding.carrierFallback'),
      })}
    />
  )
}

/** Countries with guides by their name in the reader's language, A–Z, then "Other country". */
const countryOptions = (otherDescription: string): readonly PickerItem[] => [
  ...forwardingCountries
    .map(c => ({ id: c.code, name: phoneCountryName(c.code, i18n()) }))
    .sort((a, b) => a.name.localeCompare(b.name, intlLocale())),
  { id: OTHER_COUNTRY, name: i18n().t('onboarding.forwarding.otherCountry'), description: otherDescription },
]
const countryWords = (name: string) => ` ${name.toLowerCase()}`

/** Countries with guides, then "Other country". Typing filters by name or code ("ger", "de"). */
function searchCountries(options: readonly PickerItem[], typed: string): PickerItem[] {
  const query = typed.trim().toLowerCase()
  if (!query) return [...options]
  return options.filter(
    c => countryWords(c.name).includes(` ${query}`) || c.id.toLowerCase() === query || c.id === OTHER_COUNTRY,
  )
}

/** The country first, then its carriers and phone systems, side by side. */
export function GuidePickers({
  id,
  label,
  country,
  onCountry,
  guideId,
  onGuide,
  lineType,
}: {
  id: string
  label?: string
  country: string
  onCountry: (country: string) => void
  guideId: string | null
  onGuide: (guideId: string) => void
  /** The business line's type from the carrier lookup (CarrierPicker). */
  lineType?: string | null
}) {
  const t = useT()
  const otherDescription = t('onboarding.forwarding.otherCountryDescription')
  const countries = useCallback(
    (typed: string) => searchCountries(countryOptions(otherDescription), typed),
    [otherDescription],
  )
  return (
    <div className="fg-pickers">
      <SearchPicker
        id={`${id}-country`}
        label={t('onboarding.forwarding.country')}
        className="fg-country"
        value={country}
        onChange={onCountry}
        items={countries}
        placeholder={t('onboarding.forwarding.country')}
        listLabel={t('common.phone.countries')}
        empty={t('onboarding.forwarding.countryEmpty', { other: t('onboarding.forwarding.otherCountry') })}
      />
      <CarrierPicker id={id} label={label} value={guideId} onChange={onGuide} country={country} lineType={lineType} />
    </div>
  )
}

/**
 * One line when the assistant's number is in another country than the business line: forwarding then goes abroad
 * (it can cost extra), or, with a carrier that forwards only within its country, won't work at all. Nothing otherwise.
 */
export function AbroadWarning({
  e164,
  country,
  guide,
}: {
  e164: string
  country: string
  guide?: ForwardingGuide | null
}) {
  const warning = abroadWarning(e164, country, guide)
  if (!warning) return null
  return (
    <p
      className={cx('fg-abroad', warning.kind === 'blocked' && 'blocked')}
      role={warning.kind === 'blocked' ? 'alert' : 'status'}
    >
      {warning.text}
    </p>
  )
}

/** A QR code as an inline SVG; scanning it opens `text` (a tel: link) on the phone. */
export function QrCode({ text, size = 148, label }: { text: string; size?: number; label: string }) {
  const qr = useMemo(() => encodeQr(text), [text])
  const units = qr.size + 8
  return (
    <svg className="fg-qr" width={size} height={size} viewBox={`0 0 ${units} ${units}`} role="img" aria-label={label}>
      <rect width={units} height={units} fill="#fff" />
      <path d={qrPath(qr)} fill="#000" shapeRendering="crispEdges" />
    </svg>
  )
}

const codesText = (codes: readonly ResolvedCode[]) => codes.map(c => c.code).join(', ')

/**
 * The instruction for `guide` to forward to `e164` in `mode`, as one card: the code as a row with Copy (and Dial on
 * Android), how to turn it off said once, one help line; the QR code and "Good to know" folded away. `compact`
 * (Settings) also folds a phone system's steps.
 */
export function ForwardingSteps({
  guide,
  mode,
  e164,
  country,
  compact,
  testable = true,
  lineType,
  onMode,
}: {
  guide: ForwardingGuide
  mode: ForwardingMode
  e164: string
  /**
   * The business line's type from the carrier lookup: the heading speaks of the phone the line is (a desk phone for a
   * landline, a cell phone for a mobile), and a cell carrier's codes picked for a landline (or the other way) say so.
   */
  lineType?: string | null
  /** The country picked, which decides how the number is written in the codes. */
  country?: string
  compact?: boolean
  /** "Check forwarding" follows the steps (owners and admins): a phone system's steps end with "Then test forwarding". */
  testable?: boolean
  /**
   * Switches the number's way (owners and admins): to the other forwarding mode, or to giving out the assistant's own
   * number ('new'). Without it the other ways are only said, not offered as a button.
   */
  onMode?: (mode: ForwardingMode | 'new') => void
}) {
  const t = useT()
  const way = forwardingPath(guide, mode)
  const steps = way.kind === 'steps' ? forwardingInstructions(guide, mode, e164, country, i18n()) : null
  // The way that works on every phone is typing the code in the Phone app: an iPhone blocks links that turn on call
  // forwarding (Apple's call forwarding guide), so a tel: link (Dial, the QR code) is only an extra for Android. A
  // laptop shows a QR code (folded away) that opens the dialer on an Android phone.
  const coarse = useMediaQuery('(pointer: coarse)')
  const path = dialPath(navigator.userAgent, navigator.maxTouchPoints ?? 0, coarse)

  const system = guide.kind === 'phone_system'
  if (way.kind !== 'steps')
    return <OtherWays guide={guide} mode={mode} path={way} e164={e164} country={country} onMode={onMode} />
  // A mode the guide has always has its instructions (forwardingInstructions); never reached.
  if (!steps) return null
  // Only part of the calls you miss has a code (no busy code): said plainly, under the codes there are.
  const missing = way.missing.length > 0 && (
    <p className="help" role="status">
      {t('onboarding.forwarding.path.missing', {
        carrier: guide.name,
        part: way.missing.includes('busy') ? 'busy' : 'noAnswer',
      })}
    </p>
  )

  const mobile = guide.kind === 'mobile'
  const line = guideKindForLine(lineType)
  // The phone the codes are dialled on: the looked-up line's, else the guide's kind.
  const onCell = line ? line === 'mobile' : mobile
  // A carrier of the other kind than the line (Verizon's cell codes for a landline): its codes may be refused.
  const otherKind = line !== null && guide.kind !== 'phone_system' && guide.kind !== line
  const extras = (guide.pitfalls.length > 0 || guide.sources.length > 0) && (
    // Good to know: closed, with the sources inside (help on demand, rule 16).
    <FoldOut className="fg-more" summary={t('onboarding.forwarding.goodToKnow')}>
      {guide.pitfalls.length > 0 && (
        <ul>
          {guide.pitfalls.map(p => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <Sources guide={guide} />
    </FoldOut>
  )
  if (steps.how !== 'dial')
    return (
      <Card className="fg-guide" title={t('onboarding.forwarding.titleSettings', { where: steps.where })}>
        {steps.portal ? (
          <SystemSteps
            guide={guide}
            portal={steps.portal}
            steps={steps.on}
            mainNumber={steps.mainNumber}
            open={!compact}
          />
        ) : (
          <StepList steps={steps.on} />
        )}
        {system && testable && <p className="fg-then">{t('onboarding.forwarding.thenTest')}</p>}
        <p className="help">
          {steps.check
            ? t('onboarding.forwarding.settingsOffCheck', { steps: steps.off.join(' '), where: steps.check })
            : t('onboarding.forwarding.settingsOff', { steps: steps.off.join(' ') })}
        </p>
        {guide.note && <p className="help">{guide.note}</p>}
        {missing}
        <div className="fg-folds">{extras}</div>
      </Card>
    )

  // How to turn it off (and check it): said once, under the only code, or under the list of codes.
  const off = (
    <T
      k={
        steps.off.length > 0
          ? steps.check.length > 0
            ? 'onboarding.forwarding.offCodesCheck'
            : 'onboarding.forwarding.offCodes'
          : steps.check.length > 0
            ? 'onboarding.forwarding.offAskCheck'
            : 'onboarding.forwarding.offAsk'
      }
      values={{
        off: codesText(steps.off),
        check: codesText(steps.check),
        carrier: guide.name,
        code: chunks => <code>{chunks}</code>,
      }}
    />
  )
  const single = steps.on.length === 1
  const qr = mobile && path === 'qr'
  return (
    <Card
      className="fg-guide"
      title={
        onCell
          ? t('onboarding.forwarding.titleMobile', { count: steps.on.length })
          : t('onboarding.forwarding.titleDesk', { count: steps.on.length })
      }
    >
      {otherKind && (
        <p className="help" role="status">
          {t('onboarding.forwarding.otherKind', { carrier: guide.name, line })}
        </p>
      )}
      <SettingRows className="fg-codes">
        {steps.on.map(c => (
          <SettingRow
            key={c.code}
            title={<span className="fg-code">{c.code}</span>}
            description={
              single ? (
                <>
                  {c.when && `${t('onboarding.forwarding.whenSentence', { when: c.when })} `}
                  {off}
                </>
              ) : (
                c.when
              )
            }
            control={
              <>
                {mobile && path === 'dial' && (
                  <a
                    className="k-btn k-btn-secondary k-btn-sm"
                    href={c.href}
                    title={t('onboarding.forwarding.dialTitle')}
                  >
                    <Icon name="phone" size={14} />
                    <span>{t('onboarding.forwarding.dial')}</span>
                  </a>
                )}
                <CopyButton text={c.code} label={t('common.copy.copy')} />
              </>
            }
          />
        ))}
      </SettingRows>
      {!single && <p className="help">{off}</p>}
      <p className="help">
        {mobile && path === 'copy' ? t('onboarding.forwarding.typeHelp') : t('onboarding.forwarding.dialHelp')}
      </p>
      {guide.note && <p className="help">{guide.note}</p>}
      {missing}
      <div className="fg-folds">
        {qr && (
          <FoldOut className="fg-scan" summary={t('onboarding.forwarding.scanToDial')}>
            <div className="fg-qrs">
              {steps.on.map(c => (
                <figure key={c.code} className="fg-qr-box">
                  <QrCode text={c.href} size={120} label={t('onboarding.forwarding.qrLabel', { code: c.code })} />
                  {!single && <figcaption>{c.code}</figcaption>}
                </figure>
              ))}
            </div>
          </FoldOut>
        )}
        {extras}
      </div>
    </Card>
  )
}

/**
 * The guide has no way for the mode chosen (forwardingPath): what it is, then the real choices as rows (design rule
 * of LIN-1015): the other mode with its codes, one click to switch; a request to send the carrier, with Copy; and, when
 * nothing is known, the assistant's own number instead. "Check forwarding" follows outside, as for every guide.
 */
function OtherWays({
  guide,
  mode,
  path,
  e164,
  country,
  onMode,
}: {
  guide: ForwardingGuide
  mode: ForwardingMode
  path: Exclude<ForwardingPath, { kind: 'steps' }>
  e164: string
  country?: string
  onMode?: (mode: ForwardingMode | 'new') => void
}) {
  const t = useT()
  const assistant = useAssistantName()
  const phone = usePhoneFormat()
  const number = phone(e164)
  const wants = mode === 'forward_all' ? 'all' : 'missed'
  const other = path.kind === 'switch' ? forwardingInstructions(guide, path.mode, e164, country, i18n()) : null
  const otherWord = path.kind === 'switch' && path.mode === 'forward_all' ? 'all' : 'missed'
  const request = t('onboarding.forwarding.path.request', { mode: wants, number })
  return (
    <Card className="fg-guide fg-other">
      <p className="fg-none">
        {guide.note ??
          (path.kind === 'switch'
            ? t('onboarding.forwarding.path.noCode', { carrier: guide.name, mode: wants })
            : t('onboarding.forwarding.noSteps', { carrier: guide.name }))}
      </p>
      <SettingRows className="fg-ways">
        {path.kind === 'switch' && (
          <SettingRow
            title={t('onboarding.forwarding.path.switchTitle', { mode: otherWord })}
            description={
              <>
                {t('onboarding.forwarding.path.switchWhat', { mode: otherWord, assistant })}
                {other?.how === 'dial' && other.on.length > 0 && (
                  <>
                    {' '}
                    <T
                      k="onboarding.forwarding.path.switchCodes"
                      values={{ count: other.on.length, codes: codesText(other.on), code: c => <code>{c}</code> }}
                    />
                  </>
                )}
              </>
            }
            control={
              onMode && (
                <Button size="sm" variant="primary" onClick={() => onMode(path.mode)}>
                  {t('onboarding.forwarding.path.switchAction', { mode: otherWord })}
                </Button>
              )
            }
          />
        )}
        {path.ask && (
          <SettingRow
            title={t('onboarding.forwarding.path.askTitle', { carrier: guide.name, mode: wants })}
            description={<span className="fg-request">{request}</span>}
            control={<CopyButton text={request} label={t('common.copy.copy')} />}
          />
        )}
        {path.kind === 'ask' && onMode && (
          <SettingRow
            title={t('onboarding.forwarding.path.newTitle', { assistant })}
            description={t('onboarding.forwarding.path.newWhat', { assistant, number })}
            control={
              <Button size="sm" onClick={() => onMode('new')}>
                {t('onboarding.forwarding.path.newAction', { assistant })}
              </Button>
            }
          />
        )}
      </SettingRows>
      <Sources guide={guide} />
    </Card>
  )
}

function StepList({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="fg-steps">
      {steps.map(s => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  )
}

/**
 * A phone system's steps, the way a key's are (design rule 17, WhereToGetIt): a button to the page where the setting
 * is, in a new tab, and the steps folded below it ("Step by step", open in onboarding), with the main number or call
 * queue and the vendor's own help page.
 */
function SystemSteps({
  guide,
  portal,
  steps,
  mainNumber,
  open,
}: {
  guide: ForwardingGuide
  portal: { url: string; label: string }
  steps: readonly string[]
  /** The same for the main number or a call queue, with the number written in. */
  mainNumber?: string
  open: boolean
}) {
  const t = useT()
  const help = guide.sources[0]

  return (
    <div className="fg-system">
      <a
        className="k-btn k-btn-secondary k-btn-sm"
        href={portal.url}
        target="_blank"
        rel="noreferrer"
        title={t('settings.keyConnect.opensInNewTab')}
      >
        {t('onboarding.forwarding.openPortal', { portal: portal.label })} ↗
      </a>
      <FoldOut className="fg-stepwise" defaultOpen={open} summary={t('settings.keyConnect.stepByStep')}>
        <StepList steps={steps} />
        {mainNumber && <p className="help">{mainNumber}</p>}
        {help && (
          <p className="help">
            <T
              k="onboarding.forwarding.officialHelp"
              values={{
                system: guide.name,
                link: chunks => <ExternalLink href={help.url}>{chunks}</ExternalLink>,
              }}
            />
          </p>
        )}
      </FoldOut>
    </div>
  )
}

function Sources({ guide }: { guide: ForwardingGuide }) {
  if (guide.sources.length === 0) return null
  const links = (
    <>
      {guide.sources.map((s, i) => (
        <span key={s.url}>
          {i > 0 && ', '}
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.label}
          </a>
        </span>
      ))}
    </>
  )
  return (
    <p className="fg-src">
      <T k="onboarding.forwarding.source" values={{ links }} />
    </p>
  )
}
