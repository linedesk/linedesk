// A small "Edit business hours" icon next to the words "business hours" in any setting that depends on them (outside-hours greeting and
// instructions, transfer, when an appointment type may be booked): the same editor as Settings ›
// Business hours on a sub page in place of the section (LIN-957), which goes back to it with the section's draft as it
// was. As there, the switch and the time zone save at once and the weekly grid is a draft with Cancel / Save (⌘S).
import { useT } from '@linedesk/i18n/react'
import { type KeyboardEvent, useEffect, useId, useState } from 'react'
import { useDialogFlag } from '../shell/dialogAddress.ts'
import { useRun } from '../store.tsx'
import { Switch } from '../ui/controls.tsx'
import { Button } from '../ui/kit.tsx'
import { Loading, SkeletonRows } from '../ui/LoadStates.tsx'
import { SubPage } from '../ui/SubPage.tsx'
import { HoursGrid, TimeZoneSelect, useBusinessHours } from './BusinessHours.tsx'
import { patchWorkspaceSettings } from './settings-api.ts'
import { keysText } from '../ui/keyLabels.ts'

type Props = {
  canEdit: boolean
  /** The tooltip and accessible name of the icon, or the button's text. */
  label?: string
  /**
   * `icon` (the default): a small pencil right next to the words "business hours" in a setting. `button`: a
   * labelled button, where the hours are the subject (Assistant › Hours & holidays).
   */
  variant?: 'icon' | 'button'
}

/**
 * Several pencils can sit on one section (one per transfer contact), and all of them see the same `?hours`: the one
 * clicked shows the page; after a reload or Forward, the first one mounted.
 */
let shownBy: string | null = null

/** Opens the business hours on their sub page, with its address (`?hours`): a link opens it, Back closes it. */
export function EditBusinessHours({ canEdit, label: given, variant = 'icon' }: Props) {
  const t = useT()
  const label = given ?? t('settings.hours.edit')
  const id = useId()
  const [open, show, hide] = useDialogFlag('hours')
  const [mine, setMine] = useState(false)
  useEffect(() => {
    if (open && shownBy === null) {
      shownBy = id
      setMine(true)
    } else if (!open && mine) {
      if (shownBy === id) shownBy = null
      setMine(false)
    }
  }, [open, mine, id])
  useEffect(
    () => () => {
      if (shownBy === id) shownBy = null
    },
    [id],
  )
  const openPage = () => {
    shownBy = id
    setMine(true)
    show()
  }
  return (
    <>
      {variant === 'icon' ? (
        <Button
          size="sm"
          variant="ghost"
          icon="pencil"
          className="bh-edit-icon"
          onClick={openPage}
          title={label}
          aria-label={label}
        />
      ) : (
        // An outlined button like "Choose holidays" beside it: the grey ghost button read as plain text (Tim, 2026-12-04).
        <Button size="sm" icon="pencil" onClick={openPage} title={t('settings.hours.changeTip')}>
          {label}
        </Button>
      )}
      {open && mine && <BusinessHoursDialog canEdit={canEdit} onClose={hide} />}
    </>
  )
}

/** The assistant section the pencil sits in, which the page goes back to (else Hours & holidays). */
function useBackLabel(): string {
  const t = useT()
  // `#assistant/<id>/<section>`: the pencils are all in an assistant's settings.
  const section = window.location.hash.replace(/^#/, '').split('?')[0]?.split('/')[2]
  if (section === 'general') return t('settings.assistant.section.general.label')
  if (section === 'transfers') return t('settings.assistant.section.transfers.label')
  if (section === 'booking') return t('settings.assistant.section.booking.label')
  return t('settings.assistant.section.hours.label')
}

function BusinessHoursDialog({ canEdit, onClose }: { canEdit: boolean; onClose: () => void }) {
  const t = useT()
  const run = useRun()
  const back = useBackLabel()
  const hours = useBusinessHours()
  const { saved, days, timeZone, on, dirty, problem } = hours
  const save = () => {
    if (problem) return
    hours.save()
    onClose()
  }
  const changeTimeZone = (zone: string) => {
    patchWorkspaceSettings({ timeZone: zone })
    void run('workspace.updateSettings', { timeZone: zone })
  }
  // Inside a page that is a form itself (Settings › Assistant): ⌘S saves the hours, not the page.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return
    e.preventDefault()
    e.stopPropagation()
    if (canEdit && dirty && !problem) save()
  }
  return (
    <SubPage
      back={back}
      title={t('settings.hours.title')}
      description={t('settings.hours.dialogDescription')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {dirty ? t('common.action.cancel') : t('common.action.close')}
          </Button>
          {canEdit && (
            <Button
              variant="primary"
              disabled={!dirty || !!problem}
              title={t('common.action.saveWithKey', { key: keysText('⌘S') })}
              onClick={save}
            >
              {t('common.action.save')}
            </Button>
          )}
        </>
      }
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: catches ⌘S from the fields inside */}
      <div className="bh-dialog" onKeyDown={onKeyDown}>
        <Loading
          what={t('settings.hours.title')}
          loading={!saved}
          error={hours.loadError}
          onRetry={() => void hours.retry()}
          skeleton={<SkeletonRows rows={7} columns={3} />}
        >
          <span className="bh-main">
            <span className="help">{t('settings.hours.use')}</span>
            <Switch on={on} onChange={hours.setOn} label={t('settings.hours.use')} disabled={!canEdit} />
          </span>
          {on ? (
            <>
              <HoursGrid days={days} update={hours.update} canEdit={canEdit} />
              <span className="st-tz">
                <span className="help" style={{ whiteSpace: 'nowrap' }}>
                  {t('settings.hours.timesIn')}
                </span>
                <TimeZoneSelect value={timeZone} onChange={changeTimeZone} disabled={!canEdit} />
              </span>
            </>
          ) : (
            <p className="help">{t('settings.hours.offNote')}</p>
          )}
        </Loading>
      </div>
    </SubPage>
  )
}
