// Server admin › Partners, a partner row's "Review brand…" (docs/white-label.md, S4; security review of #1111, M-2): the
// partner's brand, the change it waits to have reviewed next to the version its clients see now. An instance admin
// approves a change (clients and their emails get it from then on) or removes the brand (clients see this server's
// again), each with an optional reason for the audit log. The language model checks every change first and approves it
// without serious concerns; only a change it flagged or could not check waits and puts its partner on the "Waiting for
// approval" view, with the model's concerns in this dialog.
import {
  PARTNER_BRAND_REVIEW_CODES,
  type PartnerBrand,
  type PartnerBrandReview,
  type PartnerBrandReviewList,
} from '@linedesk/actions'
import type { MessageKey } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { type FormEvent, useState } from 'react'
import { changedFields, type ReviewedField } from '../partner/brandChanges.ts'
import { useSupportAccess } from '../supportAccess.ts'
import { Dialog, FormField, FormMessage, Textarea } from '../ui/form.tsx'
import { Badge, Button, cx, Note } from '../ui/kit.tsx'
import { SubPage } from '../ui/SubPage.tsx'
import { runAdmin } from './api.ts'
import { errorText } from './notify.ts'
import { day, EMPTY } from './parts.tsx'
import './partner-brands.css'

export const BRAND_REVIEWS = 'admin.partners.brands'
export const loadBrandReviews = async () => (await runAdmin('partnerBrand.reviews', {})) as PartnerBrandReviewList

// i18n-dynamic: admin.partners.brands.error.*
/** A refusal's own text (the partner changed its brand meanwhile, the brand is gone), else the server's. */
function reviewErrorText(err: unknown, t: ReturnType<typeof useT>) {
  const code = (err as { code?: string }).code
  if (code && (PARTNER_BRAND_REVIEW_CODES as readonly string[]).includes(code))
    return t(`admin.partners.brands.error.${code}` as MessageKey)
  return errorText(err)
}

/**
 * One partner's brand on a sub page of Partners (`#admin/partners?brand=<partner id>`, LIN-957): what waits for review
 * next to what clients see now, with Approve and Remove brand. Both offer an optional reason (ReviewDialog, a dialog
 * over the page) and close the page when done.
 */
export function BrandDialog({
  brand,
  onClose,
  onDone,
}: {
  brand: PartnerBrandReview
  onClose: () => void
  onDone: (text: string) => Promise<void>
}) {
  const t = useT()
  const supportAccess = useSupportAccess()
  const [asking, setAsking] = useState<'approve' | 'reset' | null>(null)
  return (
    <>
      <SubPage
        back={t('admin.sections.partners.label')}
        size="lg"
        title={t('admin.partners.brandTitle', { name: brand.partner })}
        description={t('admin.partners.brandDescription')}
        onClose={onClose}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={supportAccess}
              title={t('admin.partners.brands.resetTip', { name: brand.partner })}
              onClick={() => setAsking('reset')}
            >
              {t('admin.partners.brands.reset')}
            </Button>
            {brand.state !== 'approved' && (
              <Button
                variant="primary"
                disabled={supportAccess}
                title={t('admin.partners.brands.approveTip', { name: brand.partner })}
                onClick={() => setAsking('approve')}
              >
                {t('admin.partners.brands.approve')}
              </Button>
            )}
          </>
        }
      >
        <div className="apb-head">
          <StateBadge brand={brand} />
          <span className="adm-sub">{t('admin.partners.brands.changedAt', { day: day(brand.updatedAt) })}</span>
        </div>
        <AiReviewNote brand={brand} />
        <div className="apb-versions">
          {brand.state !== 'approved' && (
            <Version
              title={t('admin.partners.brands.draft')}
              brand={brand.draft}
              changed={new Set(changedFields(brand.draft, brand.approved))}
            />
          )}
          <Version title={t('admin.partners.brands.approved')} brand={brand.approved} at={brand.approvedAt} />
        </div>
      </SubPage>
      {asking && <ReviewDialog brand={brand} action={asking} onClose={() => setAsking(null)} onDone={onDone} />}
    </>
  )
}

function StateBadge({ brand }: { brand: PartnerBrandReview }) {
  const t = useT()
  if (brand.state === 'approved')
    return (
      <Badge tone="ok">
        {t(
          brand.aiReview?.state === 'approved'
            ? 'admin.partners.brands.stateAiApproved'
            : 'admin.partners.brands.stateApproved',
        )}
      </Badge>
    )
  if (brand.aiReview?.state === 'checking')
    return <Badge tone="outline">{t('admin.partners.brands.stateChecking')}</Badge>
  if (brand.state === 'pending') return <Badge tone="info">{t('admin.partners.brands.statePending')}</Badge>
  return <Badge tone="outline">{t('admin.partners.brands.stateNone')}</Badge>
}

/** Why a change waits for a person: the automatic check's concerns, or that it could not check. */
function AiReviewNote({ brand }: { brand: PartnerBrandReview }) {
  const t = useT()
  const review = brand.aiReview
  if (brand.state === 'approved' || !review) return null
  if (review.state === 'checking') return <Note>{t('admin.partners.brands.aiChecking')}</Note>
  if (review.state === 'flagged')
    return (
      <Note tone="warning" title={t('admin.partners.brands.aiFlagged')}>
        <ul className="apb-concerns">
          {review.concerns.map(c => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </Note>
    )
  if (review.state === 'held') return <Note>{t('admin.partners.brands.aiHeld')}</Note>
  return <Note>{t('admin.partners.brands.aiFailed')}</Note>
}

/**
 * One version of a brand: what a person checks for a borrowed name, logo, address or link. `changed`: on the version
 * that waits for review, the fields that differ from what clients see now, marked so the reviewer sees the change.
 */
function Version({
  title,
  brand,
  at,
  changed,
}: {
  title: string
  brand: PartnerBrand | null
  at?: string | null
  changed?: ReadonlySet<ReviewedField>
}) {
  const t = useT()
  const mark = (field: ReviewedField, className?: string) =>
    cx(className, changed?.has(field) && 'is-changed') || undefined
  const tag = (field: ReviewedField) =>
    changed?.has(field) ? <span className="apb-tag">{t('admin.partners.brands.changed')}</span> : null
  return (
    <div className="apb-version">
      <p className="apb-version-title">
        {title}
        {at && <span className="adm-sub-inline"> · {day(at)}</span>}
      </p>
      {!brand ? (
        <p className="adm-sub">{t('admin.partners.brands.noneApproved')}</p>
      ) : (
        <dl className="apb-facts">
          <dt>{t('admin.branding.name')}</dt>
          <dd className={mark(changed?.has('logo') ? 'logo' : 'name', 'apb-name')}>
            {brand.logoUrl && <img className="apb-logo" src={brand.logoUrl} alt="" />}
            {brand.name}
            {tag('name') ?? tag('logo')}
          </dd>
          <dt>{t('team.partner.brand.supportEmail')}</dt>
          <dd className={mark('supportEmail')}>
            {brand.supportEmail ?? EMPTY}
            {tag('supportEmail')}
          </dd>
          <dt>{t('team.partner.brand.termsUrl')}</dt>
          <dd className={mark('termsUrl', 'apb-link')}>
            {brand.termsUrl ?? EMPTY}
            {tag('termsUrl')}
          </dd>
          <dt>{t('team.partner.brand.privacyUrl')}</dt>
          <dd className={mark('privacyUrl', 'apb-link')}>
            {brand.privacyUrl ?? EMPTY}
            {tag('privacyUrl')}
          </dd>
        </dl>
      )}
    </div>
  )
}

/** Approve or remove a brand: both offer a reason (optional), kept in the audit log. */
function ReviewDialog({
  brand,
  action,
  onClose,
  onDone,
}: {
  brand: PartnerBrandReview
  action: 'approve' | 'reset'
  onClose: () => void
  onDone: (text: string) => Promise<void>
}) {
  const t = useT()
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const approve = action === 'approve'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const why = reason.trim().length > 500 ? t('admin.bills.reason.long') : null
    setReasonError(why)
    if (why || busy) return
    const note = reason.trim() || undefined
    setProblem(null)
    setBusy(true)
    try {
      if (approve)
        await runAdmin('partnerBrand.approve', {
          partnerId: brand.partnerId,
          revision: brand.revision,
          contentHash: brand.contentHash,
          reason: note,
        })
      else await runAdmin('partnerBrand.reset', { partnerId: brand.partnerId, reason: note })
      await onDone(
        t(approve ? 'admin.partners.brands.approveDone' : 'admin.partners.brands.resetDone', {
          name: brand.partner,
        }),
      )
    } catch (err) {
      setProblem(reviewErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={t(approve ? 'admin.partners.brands.approveTitle' : 'admin.partners.brands.resetTitle', {
        name: brand.partner,
      })}
      description={t(approve ? 'admin.partners.brands.approveText' : 'admin.partners.brands.resetText')}
      onClose={onClose}
      onSubmit={e => void submit(e)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.action.cancel')}
          </Button>
          <Button type="submit" variant={approve ? 'primary' : 'danger'} busy={busy}>
            {t(approve ? 'admin.partners.brands.approve' : 'admin.partners.brands.reset')}
          </Button>
        </>
      }
    >
      <FormField
        id="apb-reason"
        label={t('admin.bills.reason.label')}
        aside={t('admin.partners.brands.reasonAside')}
        error={reasonError}
      >
        <Textarea
          id="apb-reason"
          rows={2}
          value={reason}
          invalid={!!reasonError}
          placeholder={t('admin.bills.reason.placeholder')}
          onChange={e => setReason(e.target.value)}
        />
      </FormField>
      {problem && <FormMessage>{problem}</FormMessage>}
    </Dialog>
  )
}
