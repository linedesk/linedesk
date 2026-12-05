// Workspace settings › General › Export calls (a line under Calls, LIN-837): the calls of a date range as a CSV file
// (call.export, owners and admins; members don't get the line).
import type { CallExportData } from '@linedesk/actions'
import { useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { DateInput, FormField } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { callAction } from './settings-api.ts'

/** `disabledNote`: why the export cannot run here (support access): the fields show, Export is disabled, the note under it. */
type Props = { toast: (text: string) => void; disabledNote?: string | null }

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ExportCalls({ toast, disabledNote = null }: Props) {
  const t = useT()
  const today = new Date()
  const [from, setFrom] = useState(() => isoDay(new Date(today.getFullYear(), today.getMonth(), 1)))
  const [to, setTo] = useState(() => isoDay(today))
  const [busy, setBusy] = useState(false)
  async function run() {
    if (disabledNote) return
    setBusy(true)
    try {
      const data = await callAction<CallExportData>('call.export', { from, to })
      download(data.filename, data.csv ?? '')
      toast(
        data.truncated
          ? t('settings.export.truncated', { count: data.count })
          : t('settings.export.done', { count: data.count }),
      )
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="k-fields-row">
      <FormField id="ex-from" label={t('settings.export.from')}>
        <DateInput id="ex-from" value={from} max={to} onChange={setFrom} />
      </FormField>
      <FormField id="ex-to" label={t('settings.export.to')}>
        <DateInput id="ex-to" value={to} min={from} onChange={setTo} />
      </FormField>
      <Button
        busy={busy}
        disabled={busy || !from || !to || !!disabledNote}
        title={disabledNote ?? undefined}
        onClick={run}
      >
        {busy ? t('settings.export.exporting') : t('settings.export.button')}
      </Button>
      {disabledNote && <span className="help">{disabledNote}</span>}
    </div>
  )
}
