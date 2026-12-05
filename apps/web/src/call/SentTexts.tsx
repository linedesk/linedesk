// The texts the assistant sent the caller on this call (LIN-941, text_messages): one card each, under the bookings, with
// the text's name, the exact words that went out and whether they did. Written by the server; read here like the call's
// bookings.
import type { TextMessage } from '@linedesk/db/types'
import { type MessageKey, msg } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { formatPhone } from '../inbox-model.ts'
import { useRows } from '../store.tsx'
import { Badge, Icon } from '../ui/kit.tsx'

const STATUS = {
  pending: msg('call.texted.status.pending'),
  sent: msg('call.texted.status.sent'),
  failed: msg('call.texted.status.failed'),
  opted_out: msg('call.texted.status.opted_out'),
  limited: msg('call.texted.status.limited'),
} satisfies Record<TextMessage['status'], MessageKey>

export function SentTexts({ callId }: { callId: string }) {
  const t = useT()
  const texts = useRows('text_messages')
    .filter(m => m.call_id === callId)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  return (
    <>
      {texts.map(text => (
        <section key={text.id} className="bkc txl" aria-label={t('call.texted.label')}>
          <div className="bkc-date">
            <Icon name="message" size={18} />
          </div>
          <div className="bkc-t">
            <b>{t('call.texted.line', { name: text.template_name, number: formatPhone(text.to_number) })}</b>
            <p>{text.body}</p>
          </div>
          <Badge tone={text.status === 'sent' ? 'neutral' : 'outline'} dot>
            {t(STATUS[text.status])}
          </Badge>
        </section>
      ))}
    </>
  )
}
