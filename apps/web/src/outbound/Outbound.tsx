// Outbound calls (LIN-873): the calls the assistant made towards a goal, newest first, and the open call beside the
// list (on a phone: the list, then the call full screen with Back). A running call shows its transcript as it grows
// (calls and transcript_segments are live tables) and takes instructions (call.guide); an ended call shows its
// summary. New call (N) dials (call.dial). Owners and admins only, once a server admin turned outbound calls on.
import { useDialogPlace } from '../shell/dialogAddress.ts'
import type { Call } from '@linedesk/db/types'
import { useT } from '@linedesk/i18n/react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useSegmentsByCall } from '../call/segments.ts'
import { formatPhone } from '../inbox-model.ts'
import { setPageKeys } from '../shell/keys.ts'
import { useRows } from '../store.tsx'
import { parseTs, timeLabel, untilLabel } from '../time.ts'
import { Button, cx } from '../ui/kit.tsx'
import { SubPageArea } from '../ui/SubPage.tsx'
import { PageTitle, ShortcutHints, ZeroState } from '../ui/listPage.tsx'
import { NewOutboundCall } from './NewOutboundCall.tsx'
import { OutboundStatus, useCalleeName } from './OutboundStatus.tsx'
import { useImpersonating } from '../supportAccess.ts'
import { OutboundDetail } from './OutboundDetail.tsx'
import { goalOfChain, isLive, outboundCallIdOf, outboundCalls, outboundHash } from './model.ts'
import './outbound.css'

type Props = { menu: ReactNode; toast: (text: string) => void; workspaceName: string }

/** The open call, from the hash (`#outbound/<id>`), so Back on a phone goes back to the list. */
function useOpenCallId(): string | null {
  const [id, setId] = useState(() => outboundCallIdOf(window.location.hash))
  useEffect(() => {
    const read = () => setId(outboundCallIdOf(window.location.hash))
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])
  return id
}

/** Opens a call (null: back to the list), as a new history entry. */
function open(id: string | null) {
  window.location.hash = outboundHash(id)
}

function Row({ call, answered, open, onOpen }: { call: Call; answered: boolean; open: boolean; onOpen: () => void }) {
  const t = useT()
  const who = useCalleeName(call)
  const goal = goalOfChain(call, useRows('calls'))
  const title = call.title ?? goal ?? who
  // Without a title or goal the name is the title: the line under it then gives the number (once).
  const number = formatPhone(call.to_number)
  const to = title !== who ? who : who !== number ? number : null
  const more = call.summary ?? (goal && call.title ? goal : null)
  return (
    <button
      type="button"
      className={cx('oc-row', open && 'is-open')}
      aria-current={open ? 'true' : undefined}
      onClick={onOpen}
    >
      <span className="oc-row-top">
        <b className="oc-row-title">{title}</b>
        <time className="oc-row-time">{timeLabel(parseTs(call.started_at))}</time>
      </span>
      <span className="oc-row-sub">{[to, more].filter(Boolean).join(' · ')}</span>
      <span className="oc-row-status">
        <OutboundStatus call={call} answered={answered} />
        {call.retry_state === 'scheduled' && call.retry_next_at && (
          <span className="oc-row-retry">
            {t('call.outbound.retry.next', { when: untilLabel(parseTs(call.retry_next_at)) })}
          </span>
        )}
      </span>
    </button>
  )
}

export function Outbound({ menu, toast, workspaceName }: Props) {
  const t = useT()
  const allCalls = useRows('calls')
  const calls = useMemo(() => outboundCalls(allCalls), [allCalls])
  const segments = useSegmentsByCall()
  const openId = useOpenCallId()
  const opened = openId ? calls.find(c => c.id === openId) : undefined
  // New call has its own address (`#outbound/new`): a link opens it, Back closes it. It is a sub page in place of the
  // list and the open call (LIN-957).
  const [dialing, showDialing, hideDialing] = useDialogPlace('outbound/new')
  const setDialing = (on: boolean) => (on ? showDialing() : hideDialing())
  const answered = (call: Call) => (segments.get(call.id) ?? []).some(s => s.speaker === 'caller')

  // A call just dialled shows up once the agent registers it (a second or two): it opens then.
  const waitingFor = useRef<string | null>(null)
  useEffect(() => {
    if (!waitingFor.current) return
    const found = calls.find(c => c.room === waitingFor.current)
    if (found) {
      waitingFor.current = null
      open(found.id)
    }
  }, [calls])

  // A real call to someone outside: never by an admin signed in as this person, also with edits (impersonation-guard.ts).
  const impersonating = useImpersonating()
  const keys = useRef<(key: string) => boolean>(() => false)
  keys.current = key => {
    const i = opened ? calls.indexOf(opened) : -1
    if (key === 'n' && !impersonating) setDialing(true)
    else if (key === 'j' || key === 'ArrowDown') open(calls[Math.min(calls.length - 1, i + 1)]?.id ?? null)
    else if (key === 'k' || key === 'ArrowUp') open(calls[Math.max(0, i - 1)]?.id ?? null)
    else if (key === 'i' && opened && isLive(opened)) document.getElementById('oc-guide')?.focus()
    else if (key === 'Escape' && opened) open(null)
    else return false
    return true
  }
  useEffect(() => {
    setPageKeys(key => keys.current(key))
    return () => setPageKeys(null)
  }, [])

  const newCall = t('call.outbound.new.title')
  return (
    <div className={cx('cv', 'oc', opened && 'oc-has-open')}>
      <div className="ib-head oc-head">
        {menu}
        <PageTitle title={t('call.outbound.title')} count={calls.length} />
        <div className="ib-right">
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            shortcut={['N']}
            aria-label={newCall}
            title={
              impersonating ? t('settings.testCall.supportAccess') : t('common.withKey', { label: newCall, key: 'N' })
            }
            disabled={impersonating}
            onClick={() => setDialing(true)}
          >
            <span className="oc-new-label">{newCall}</span>
          </Button>
        </div>
      </div>
      {/* Where New call opens as a sub page: in place of the list and the open call, under the header. */}
      <SubPageArea className="oc-area">
        <div className="oc-main">
          <div className="oc-list-pane">
            <div className="oc-list" role="list" aria-label={t('call.outbound.title')}>
              {calls.map(call => (
                <div role="listitem" key={call.id}>
                  <Row
                    call={call}
                    answered={answered(call)}
                    open={call.id === opened?.id}
                    onOpen={() => open(call.id)}
                  />
                </div>
              ))}
              {calls.length === 0 && (
                <ZeroState mark="phone" title={t('call.outbound.empty.title')} line={t('call.outbound.empty.line')} />
              )}
            </div>
            <ShortcutHints
              hints={[
                [['N'], t('call.outbound.new.title')],
                [['I'], t('call.outbound.guide.hint')],
                [['esc'], t('common.shortcut.close')],
              ]}
            />
          </div>
          {opened ? (
            <OutboundDetail
              key={opened.id}
              call={opened}
              segments={segments.get(opened.id) ?? []}
              answered={answered(opened)}
              onBack={() => open(null)}
            />
          ) : (
            <div className="oc-none">{calls.length > 0 && <span>{t('call.outbound.pick')}</span>}</div>
          )}
        </div>
        {dialing && !impersonating && (
          <NewOutboundCall
            workspaceName={workspaceName}
            onClose={() => setDialing(false)}
            onDialled={(room, to) => {
              setDialing(false)
              waitingFor.current = room
              toast(t('call.outbound.new.dialling', { number: formatPhone(to) }))
            }}
          />
        )}
      </SubPageArea>
    </div>
  )
}
