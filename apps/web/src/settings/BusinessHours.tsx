// Business hours, opt-in and workspace-wide. Turned on, the weekly hours reach the voice agent with each
// call (open now or not, when that changes) and the greeting may have an outside-hours variant. Off, the
// assistant says nothing about hours. Edited in BusinessHoursDialog (its grid and time zone are here);
// Assistant › Hours & holidays shows them in one line.
import { T, useT } from '@linedesk/i18n/react'
import { appLink } from '../ui/AppLink.tsx'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { useRun } from '../store.tsx'
import { Checkbox, Select } from '../ui/controls.tsx'
import { useAnchoredList } from '../ui/floating.ts'
import { Button } from '../ui/kit.tsx'
import { Loading, Skeleton } from '../ui/LoadStates.tsx'
import { Section } from './fields.tsx'
import {
  addSpan,
  canAddSpan,
  changeSpan,
  closeDay,
  copyDay,
  type DayHours,
  dayProblem,
  dayRows,
  endTimeOptions,
  hoursChanged,
  hoursProblem,
  openDay,
  removeSpan,
  spansOf,
  startTimeOptions,
  WEEK_ORDER,
  weekdayName,
  weekSummary,
} from './businessHoursModel.ts'
import './hoursGrid.css'
import { EditBusinessHours } from './BusinessHoursDialog.tsx'
import { patchWorkspaceSettings, useWorkspaceSettings } from './settings-api.ts'
import { TimeZonePicker } from './TimeZonePicker.tsx'
import { timeZoneLabel } from './timeZones.ts'

/** The hours as part of a page draft: loaded once, edited locally, saved with the rest of the page. */
export type HoursDraft = ReturnType<typeof useBusinessHours>

export function useBusinessHours() {
  const run = useRun()
  const settings = useWorkspaceSettings()
  const saved = settings.data?.businessHours ?? null
  // The edited grid; null while it matches what is saved (then a fresh answer shows as it arrives).
  const [draft, setDraft] = useState<DayHours[] | null>(null)
  const days = draft ?? dayRows(saved ?? [])
  const dirty = draft !== null && saved !== null && hoursChanged(saved, draft)
  // From the latest draft, so several changes in one event all count.
  const edit = (change: (current: DayHours[]) => DayHours[]) =>
    setDraft(current => change(current ?? dayRows(saved ?? [])))
  return {
    saved,
    days,
    timeZone: settings.data?.timeZone ?? '',
    on: settings.data?.businessHoursOn ?? false,
    /** Turns business hours on or off for the workspace, at once. */
    setOn: (next: boolean) => {
      patchWorkspaceSettings({ businessHoursOn: next })
      void run('workspace.updateSettings', { businessHoursOn: next })
    },
    loadError: settings.data ? null : settings.error,
    retry: settings.reload,
    dirty,
    problem: dirty ? hoursProblem(days) : null,
    /** Changes the week (a day opened, a range added, hours copied). */
    update: edit,
    discard: () => setDraft(null),
    /** Runs businessHours.set when the hours changed; call only when `problem` is null. */
    save: () => {
      if (!dirty) return
      const hours = spansOf(days)
      void run('businessHours.set', { hours })
      patchWorkspaceSettings({ businessHours: hours })
      setDraft(null)
    },
  }
}

type GridProps = {
  days: readonly DayHours[]
  /** Changes the week from the latest state (several changes in one event all count). */
  update: (change: (days: DayHours[]) => DayHours[]) => void
  canEdit: boolean
}

/**
 * The week, Monday first, like a calendar's weekly availability: a closed day says Closed with a + that opens it
 * (8:00 AM–5:00 PM); an open day lists its time ranges. The first range has Close day, Add hours and Copy to
 * other days; every further range has its own remove. A day whose ranges end before they start or overlap shows
 * why under it. Used in Settings (BusinessHoursDialog) and onboarding (PickupStep).
 */
export function HoursGrid({ days, update, canEdit }: GridProps) {
  const t = useT()
  const startOptions = startTimeOptions()
  const endOptions = endTimeOptions()
  const changeDay = (weekday: number, change: (day: DayHours) => DayHours) =>
    update(all => all.map(d => (d.weekday === weekday ? change(d) : d)))
  return (
    <div className="st-list bhg" role="group" aria-label={t('settings.hours.byDay')}>
      {WEEK_ORDER.map(weekday => {
        const day = days.find(d => d.weekday === weekday)!
        const name = weekdayName(weekday)
        const problem = dayProblem(day)
        const problemId = `bhg-problem-${weekday}`
        if (!day.spans.length)
          return (
            <div key={weekday} className="st-li bhg-day is-closed">
              <b>{name}</b>
              <div className="bhg-ranges">
                <div className="bhg-range">
                  <span className="bhg-closed">{t('settings.hours.closed')}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="plus"
                    title={t('settings.hours.openOn', { day: name })}
                    aria-label={t('settings.hours.openOn', { day: name })}
                    disabled={!canEdit}
                    onClick={() => changeDay(weekday, openDay)}
                  />
                </div>
              </div>
            </div>
          )
        return (
          <div key={weekday} className="st-li bhg-day">
            <b>{name}</b>
            <div className="bhg-ranges">
              {day.spans.map((span, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a range has no id; its place in the day is what the controls change
                <div key={i} className="bhg-range">
                  <span className="bhg-times" aria-describedby={problem ? problemId : undefined}>
                    <Select
                      size="sm"
                      value={span.start}
                      options={startOptions}
                      onChange={start => changeDay(weekday, d => changeSpan(d, i, { start }))}
                      label={
                        i === 0
                          ? t('settings.hours.dayOpens', { day: name })
                          : t('settings.hours.rangeOpens', { day: name, n: i + 1 })
                      }
                      disabled={!canEdit}
                    />
                    <span className="bhg-dash" aria-hidden="true">
                      –
                    </span>
                    <Select
                      size="sm"
                      value={span.end}
                      options={endOptions}
                      onChange={end => changeDay(weekday, d => changeSpan(d, i, { end }))}
                      label={
                        i === 0
                          ? t('settings.hours.dayCloses', { day: name })
                          : t('settings.hours.rangeCloses', { day: name, n: i + 1 })
                      }
                      disabled={!canEdit}
                    />
                  </span>
                  {i === 0 ? (
                    <span className="bhg-actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="ban"
                        title={t('settings.hours.closeOn', { day: name })}
                        aria-label={t('settings.hours.closeOn', { day: name })}
                        disabled={!canEdit}
                        onClick={() => changeDay(weekday, closeDay)}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="plus"
                        title={t('settings.hours.addRange', { day: name })}
                        aria-label={t('settings.hours.addRange', { day: name })}
                        disabled={!canEdit || !canAddSpan(day)}
                        onClick={() => changeDay(weekday, addSpan)}
                      />
                      <CopyDays
                        from={weekday}
                        days={days}
                        disabled={!canEdit}
                        onCopy={to => update(all => copyDay(all, weekday, to))}
                      />
                    </span>
                  ) : (
                    <span className="bhg-actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="close"
                        title={t('settings.hours.removeRange')}
                        aria-label={t('settings.hours.removeRangeOf', { day: name, n: i + 1 })}
                        disabled={!canEdit}
                        onClick={() => changeDay(weekday, d => removeSpan(d, i))}
                      />
                    </span>
                  )}
                </div>
              ))}
              {problem && (
                <p id={problemId} className="k-field-msg bhg-problem" role="alert">
                  {problem}
                </p>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Copy one day's hours to other days: a small list of the other weekdays with checkboxes (the open ones ticked
 * first) and Copy. Esc or a click outside closes it; the focus goes back to the button.
 */
function CopyDays({
  from,
  days,
  disabled,
  onCopy,
}: {
  from: number
  days: readonly DayHours[]
  disabled?: boolean
  onCopy: (to: number[]) => void
}) {
  const t = useT()
  const name = weekdayName(from)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<number[]>([])
  const root = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const headingId = useId()
  useAnchoredList(open, root, panel, { minWidth: 200, align: 'end' })
  const others = WEEK_ORDER.filter(w => w !== from)

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('input, button')?.focus()
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])

  const close = () => {
    setOpen(false)
    root.current?.querySelector<HTMLElement>('.bhg-copy-btn')?.focus()
  }
  const toggle = () => {
    if (!open) setPicked(others.filter(w => days.find(d => d.weekday === w)?.spans.length))
    setOpen(o => !o)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (open && e.key === 'Escape') {
      e.stopPropagation()
      close()
    }
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc for the list inside
    <span className="bhg-copy" ref={root} onKeyDown={onKeyDown}>
      <Button
        size="sm"
        variant="ghost"
        icon="copy"
        className="bhg-copy-btn"
        title={t('settings.hours.copyTip', { day: name })}
        aria-label={t('settings.hours.copyTip', { day: name })}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
      />
      {open && (
        <div
          ref={panel}
          popover="manual"
          className="k-menu k-menu-end k-float bhg-copy-panel"
          role="dialog"
          aria-labelledby={headingId}
        >
          <p id={headingId} className="bhg-copy-head">
            {t('settings.hours.copyTo')}
          </p>
          {others.map(w => (
            <Checkbox
              key={w}
              checked={picked.includes(w)}
              onChange={on => setPicked(p => (on ? [...p, w] : p.filter(x => x !== w)))}
            >
              {weekdayName(w)}
            </Checkbox>
          ))}
          <Button
            size="sm"
            variant="primary"
            className="bhg-copy-go"
            disabled={!picked.length}
            onClick={() => {
              onCopy(picked)
              close()
            }}
          >
            {t('settings.hours.copy')}
          </Button>
        </div>
      )}
    </span>
  )
}

/** The workspace's time zone as a searchable picker, with each zone's GMT offset and time now (TimeZonePicker). */
export function TimeZoneSelect({
  value,
  onChange,
  disabled,
  id,
  countryDefault,
}: {
  value: string
  onChange: (zone: string) => void
  disabled?: boolean
  id?: string
  /** The workspace country's zone, marked "(country default)" in the list and on the button. */
  countryDefault?: string | null
}) {
  return (
    <TimeZonePicker id={id} value={value} onChange={onChange} disabled={disabled} countryDefault={countryDefault} />
  )
}

/**
 * Assistant › Hours & holidays: the weekly hours in one line and whether they are used; "Edit business hours"
 * opens the same editor as everywhere else that depends on them (BusinessHoursDialog).
 */
export function BusinessHours({ canEdit }: { canEdit: boolean }) {
  const t = useT()
  const hours = useBusinessHours()
  const { saved, days, timeZone, loadError, on } = hours
  return (
    <Section
      learnMore="hours-and-holidays"
      id="st-hours"
      title={t('settings.hours.title')}
      description={on ? undefined : t('settings.hours.off')}
      help={t('settings.hours.help')}
      actions={
        <EditBusinessHours
          canEdit={canEdit}
          variant="button"
          label={on ? t('settings.hours.edit') : t('settings.hours.set')}
        />
      }
    >
      <Loading
        what={t('settings.hours.title')}
        loading={!saved}
        error={loadError}
        onRetry={() => void hours.retry()}
        skeleton={
          <>
            <Skeleton shape="text" width={300} />
            <Skeleton shape="text" width={190} />
          </>
        }
      >
        {/* Off: only "Off" and its button (LIN-692); the week and the time zone matter once hours are used. */}
        {on && <p className="bh-summary">{weekSummary(days)}</p>}
        {on && timeZone && <TimeZoneLine zone={timeZone} canEdit={canEdit} />}
      </Loading>
    </Section>
  )
}

/** The workspace's time zone in one quiet line; it is set in Workspace settings › General. */
function TimeZoneLine({ zone, canEdit }: { zone: string; canEdit: boolean }) {
  const t = useT()
  return (
    <p className="help bh-zone">
      {canEdit ? (
        <T
          k="settings.hours.timeZoneChange"
          values={{
            zone: timeZoneLabel(zone),
            link: appLink('#workspace/general/edit'),
          }}
        />
      ) : (
        t('settings.hours.timeZone', { zone: timeZoneLabel(zone) })
      )}
    </p>
  )
}
