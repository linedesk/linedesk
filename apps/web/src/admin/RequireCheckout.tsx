// Server admin › Workspaces › Require checkout… (LIN-914): a workspace on no bill (free) goes behind the paywall
// (`billing.requireCheckout`). The shared confirm dialog: what changes, then the reason for the audit log.
import { useT } from '@linedesk/i18n/react'
import { useState } from 'react'
import { DangerConfirmDialog } from '../ui/DangerConfirmDialog.tsx'
import { type AdminWorkspace, runAdmin } from './api.ts'
import { newRequestId } from './billingModel.ts'
import type { Notify } from './notify.ts'

/** Whether the workspace can be put behind Checkout here: on no bill and with no partner (a partner's client pays there). */
export const mayRequireCheckout = (w: AdminWorkspace) => w.on_bill === false && !w.partner_id

export function RequireCheckoutDialog({
  workspace: w,
  onClose,
  notify,
  reload,
}: {
  workspace: AdminWorkspace
  onClose: () => void
  notify: Notify
  reload: () => Promise<void>
}) {
  const t = useT()
  // One per dialog: a retry after an error or a lost answer is the same request.
  const [requestId] = useState(newRequestId)
  return (
    <DangerConfirmDialog
      confirm={{
        text: t('admin.requireCheckout.text', { name: w.name }),
        list: [
          t('admin.requireCheckout.line.bill'),
          t('admin.requireCheckout.line.calls'),
          t('admin.requireCheckout.line.app'),
          t('admin.requireCheckout.line.stays'),
        ],
        after: t('admin.requireCheckout.after'),
        option: t('admin.requireCheckout.noTrial'),
        action: t('admin.requireCheckout.action'),
        busyAction: t('admin.requireCheckout.busy'),
        variant: 'danger',
        reason: {
          label: t('admin.bills.reason.label'),
          placeholder: t('admin.bills.reason.placeholder'),
          min: 3,
          max: 500,
        },
      }}
      run={async (noTrial, reason) => {
        await runAdmin('billing.requireCheckout', { workspaceId: w.id, noTrial, reason, requestId })
        await reload()
        notify(t('admin.requireCheckout.done', { name: w.name }))
        onClose()
      }}
      onClose={onClose}
    />
  )
}
