// A white-label partner owner's setup by hand (#partner/setup, 2026-11-18), the fallback to the agent page
// (#partner/agent, agent-first): one flow of full-screen steps, as a Cloud sign-up's onboarding (onboarding/Frame.tsx).
// 1) Your brand: the name, logo and color the clients see, with a live preview. 2) Clients: none to
// UNPAID_PARTNER_CLIENTS drafts, each set up with the agent (the default) or by hand in its own workspace; both lead
// back here. 3) Activate White-label Cloud, the end of the setup: the drafts (each can be removed), the real total and
// Stripe Checkout. The agent page's Activate row and the partner area's Activate line open this same step (one
// Activate screen). Approval never stops anything here: it only gates the brand in emails, said
// quietly on the brand step. The top bar and the footer are the setup pages' own (SetupTopBar, SetupFoot).
import type { MyPartner, PartnerBrandData, PartnerClient, PartnerData } from '@linedesk/actions'
import { UNPAID_PARTNER_CLIENTS } from '@linedesk/actions'
import type { PlanPrices } from '@linedesk/db/types'
import type { MessageKey } from '@linedesk/i18n'
import { useT } from '@linedesk/i18n/react'
import { useEffect, useState } from 'react'
import { ColorField, nameProblem, parsedColor } from '../admin/Branding.tsx'
import { setQueryData, useQuery } from '../cachedQuery.ts'
import { goToCheckout } from '../checkout.ts'
import { isNativeApp } from '../native/mobile/platform.ts'

import { rememberDraftOpenedFrom } from '../onboarding/flow.ts'
import { SetupFoot } from '../onboarding/SetupFoot.tsx'
import { SetupPage, SetupTopBar } from '../onboarding/SetupTopBar.tsx'
import {
  backToPartnerAgent,
  openPartnerActivate,
  PARTNER_AGENT_HASH,
  PARTNER_SETUP_HASH,
  partnerActivateBack,
  rememberPartnerByHand,
} from '../onboarding/setup-choice.ts'
import { callAction } from '../settings/settings-api.ts'
import { switchToWorkspace } from '../shell/invitations.ts'
import { FormField, FormMessage, Input } from '../ui/form.tsx'
import { Button } from '../ui/kit.tsx'
import { Loading, SkeletonFields } from '../ui/LoadStates.tsx'
import { List, ListRow, MenuButton } from '../ui/list.tsx'
import { PlanCard, usePlanPrice } from '../ui/PlanCard.tsx'
import { usePrice } from '../ui/price.tsx'
import { InviteOwnerDialog, NewClientDialog, roomForClient, unpaidPartner } from './PartnerArea.tsx'
import {
  BRAND_QUERY,
  type Draft,
  draftOf,
  EmailSample,
  inputOf,
  LogoField,
  loadBrand,
  SignInSample,
} from './PartnerBrand.tsx'
import { loadClients, loadPartner, PARTNER_CLIENTS_QUERY, PARTNER_QUERY, partnerErrorText } from './partner-api.ts'
import '../admin/admin.css'
import '../onboarding/onboarding.css'
import './partner-brand.css'
import './partner-setup.css'
import { StepHead } from '../onboarding/Frame.tsx'
import { useSetupKeys } from '../onboarding/setup-keys.ts'

export type PartnerSetupStep = 'agency' | 'clients' | 'activate'

/**
 * The steps this partner goes through: Activate only while White-label Cloud waits for its owner's Checkout, and never
 * in the iOS and Android app, where nothing is bought (LIN-874): there the clients step ends the setup.
 */
export function partnerSetupSteps(data: Pick<PartnerData, 'bill'>): PartnerSetupStep[] {
  return data.bill?.status === 'pending_payment' && data.bill.mine && !isNativeApp()
    ? ['agency', 'clients', 'activate']
    : ['agency', 'clients']
}

/**
 * Where the setup opens: the step the hash names (`#partner/setup/<step>`), else the brand until it is saved, then
 * the clients. Activate is only ever opened on purpose (its own address, from the clients step, the agent page or the
 * partner area).
 */
export function partnerSetupStart(
  hash: string,
  steps: readonly PartnerSetupStep[],
  done: { brand: boolean },
): PartnerSetupStep {
  const named = hash.slice(PARTNER_SETUP_HASH.length + 1) as PartnerSetupStep
  if (hash.startsWith(`${PARTNER_SETUP_HASH}/`) && steps.includes(named)) return named
  return done.brand ? 'clients' : 'agency'
}

type PartnerPriceInfo = { interval: 'month' | 'year'; planCents: number; seatCents: number }

/** What White-label Cloud costs a month with this many client workspaces: the base fee and a seat each, in cents. */
export const partnerMonthCents = (price: PartnerPriceInfo, clients: number) =>
  price.planCents + price.seatCents * clients

/**
 * The small line under the real price a month, what it is made of: "$19 White-label Cloud + $11 for Maple Plumbing."
 * (one client by name, more by their number), or with none yet what each client workspace will add.
 */
export function usePartnerBreakdown() {
  const t = useT()
  const { money } = usePrice()
  return (price: PartnerPriceInfo, clients: readonly { name: string }[]) => {
    const plan = money(price.planCents)
    if (clients.length === 0) return t('team.partner.bill.breakdownNone', { plan, seat: money(price.seatCents) })
    if (clients.length === 1)
      return t('team.partner.bill.breakdownOne', { plan, seat: money(price.seatCents), name: clients[0]!.name })
    return t('team.partner.bill.breakdownMany', {
      plan,
      seats: money(price.seatCents * clients.length),
      count: clients.length,
    })
  }
}

/**
 * What Activate costs with these drafts, in the shared plan card (ui/PlanCard.tsx): the real charge a month as the
 * headline ("$30 a month"), then one grey line with what it is made of and when it is charged ("$19 White-label Cloud
 * + $11 for Maple Plumbing. Charged today, then every month."; on the yearly plan the year's total charged today), what
 * each client workspace includes, the tax line and "See all details". With the free trial (LIN-932) "14 days free" leads and
 * the charge waits for its end.
 */
export function PartnerTotal({
  price,
  prices,
  clients,
  trialDays = null,
  trialClientLimit = null,
}: {
  price: PartnerPriceInfo
  prices: PlanPrices | null | undefined
  clients: readonly { name: string }[]
  /** The free trial its Checkout starts (LIN-932): "14 days free" leads, charged when it ends; null: charged today. */
  trialDays?: number | null
  /** The most client workspaces during that trial, said under the plan. */
  trialClientLimit?: number | null
}) {
  const t = useT()
  const { money } = usePrice()
  const planPrice = usePlanPrice()
  const breakdown = usePartnerBreakdown()
  const total = money(partnerChargeCents(price, clients.length))
  const charged = trialDays
    ? price.interval === 'year'
      ? t('team.partner.setup.activate.chargedYearlyAfterTrial', { total })
      : t('team.partner.setup.activate.chargedMonthlyAfterTrial')
    : price.interval === 'year'
      ? t('team.partner.setup.activate.chargedYearlyNow', { total })
      : t('team.partner.setup.activate.chargedMonthlyNow')
  const limit =
    trialDays && trialClientLimit ? t('team.partner.setup.activate.trialClients', { limit: trialClientLimit }) : null
  return (
    <PlanCard
      trialDays={trialDays}
      price={planPrice(money(partnerMonthCents(price, clients.length)))}
      note={[breakdown(price, clients), charged, limit].filter(Boolean).join(' ')}
      prices={prices}
      each="client"
    />
  )
}

/** What the first year (or month) of White-label Cloud costs with this many client workspaces, in cents. */
export function partnerChargeCents(price: PartnerPriceInfo, clients: number) {
  return partnerMonthCents(price, clients) * (price.interval === 'year' ? 12 : 1)
}

/** The client workspaces in the order they were made. */
const inOrder = (clients: readonly PartnerClient[]) =>
  [...clients].sort((a, b) => a.createdAt.localeCompare(b.createdAt))

const goTo = (step: PartnerSetupStep) => {
  window.location.hash = `${PARTNER_SETUP_HASH}/${step}`
}
const finishLater = () => {
  window.location.hash = '#partner'
}

export function PartnerSetup({
  partner,
  onFirstWorkspace,
}: {
  partner: MyPartner
  /** The first client workspace was made while in no workspace: the session loads again (NoWorkspace). */
  onFirstWorkspace?: () => void
}) {
  const t = useT()
  const query = useQuery(PARTNER_QUERY(partner.id), () => loadPartner(partner.id))
  const brand = useQuery(BRAND_QUERY(partner.id), () => loadBrand(partner.id))
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const follow = () => setHash(window.location.hash)
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  const data = query.data
  const steps: readonly PartnerSetupStep[] = data
    ? partnerSetupSteps(data)
    : isNativeApp()
      ? ['agency', 'clients']
      : ['agency', 'clients', 'activate']
  const step = data && brand.data ? partnerSetupStart(hash, steps, { brand: !!brand.data.brand }) : 'agency'
  const index = steps.indexOf(step)

  // i18n-dynamic: team.partner.setup.step.*
  const label = t(`team.partner.setup.step.${step}` as MessageKey)
  return (
    // A partner's own setup: the install's brand, never its white-label one (brand.ts), even with a client workspace open.
    <SetupPage
      className="k-install-brand"
      label={t('team.partner.setup.title', { partner: partner.name })}
      bar={
        <SetupTopBar
          step={{ n: index + 1, m: steps.length, name: label }}
          // Activate is the end of the setup: no way off to the agent there, only Back.
          agentPath={step === 'activate' ? undefined : () => backToPartnerAgent(partner.id)}
          exit={{ kind: 'finish-later', onExit: finishLater, title: t('team.partner.setup.finishLaterTitle') }}
          brand="install"
          away
        />
      }
    >
      {!data || !brand.data ? (
        <Loading
          what={t('team.partner.page')}
          loading
          error={query.error ?? brand.error}
          onRetry={() => {
            void query.reload()
            void brand.reload()
          }}
          skeleton={<SkeletonFields fields={3} />}
        />
      ) : step === 'agency' ? (
        <AgencyStep
          data={data}
          brand={brand.data}
          onSaved={next => setQueryData(BRAND_QUERY(partner.id), next)}
          onNext={() => goTo('clients')}
          onAgentSetup={() => backToPartnerAgent(partner.id)}
        />
      ) : step === 'clients' ? (
        <ClientsStep
          data={data}
          last={!steps.includes('activate')}
          onFirstWorkspace={onFirstWorkspace}
          onBack={() => goTo('agency')}
          onNext={() => {
            // Activate's Back from here leads to this step again.
            if (steps.includes('activate')) openPartnerActivate(null)
            else finishLater()
          }}
        />
      ) : (
        <ActivateStep
          data={data}
          onBack={() => {
            window.location.hash = partnerActivateBack()
          }}
        />
      )}
    </SetupPage>
  )
}

/** Step 1: the name, logo and color the clients see, next to how their sign-in page and an email look with them. */
function AgencyStep({
  data,
  brand,
  onSaved,
  onNext,
  onAgentSetup,
}: {
  data: PartnerData
  brand: PartnerBrandData
  onSaved: (data: PartnerBrandData) => void
  onNext: () => void
  /** The first step: its back slot leads to the partner's AI agent setup, as on every setup's first page. */
  onAgentSetup: () => void
}) {
  const t = useT()
  const saved = draftOf(brand, data.partner.name)
  const [draft, setDraft] = useState<Draft>(saved)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const update = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }))
  const nameKey = nameProblem(draft.name)
  const invalid = !!nameKey || parsedColor(draft.color) === undefined
  const logo = draft.logo === undefined ? (brand.brand?.logoUrl ?? null) : draft.logo
  const dirty = !brand.brand || JSON.stringify(draft) !== JSON.stringify(saved)

  async function next() {
    if (busy || invalid) return
    if (!dirty || !brand.canEdit) return onNext()
    setBusy(true)
    setProblem(null)
    try {
      onSaved(await callAction<PartnerBrandData>('partnerBrand.set', inputOf(data.partner.id, draft)))
      onNext()
    } catch (err) {
      setProblem(partnerErrorText(err))
      setBusy(false)
    }
  }
  useSetupKeys({ onEnter: () => void next() })

  return (
    <>
      <div className="ob-body">
        <StepHead title={t('team.partner.setup.agency.title')} lede={t('team.partner.setup.agency.lede')} />
        <div className="ps-brand">
          <fieldset className="pb-fields" disabled={!brand.canEdit || busy}>
            <FormField id="ps-name" label={t('admin.branding.name')} error={nameKey && t(nameKey)}>
              <Input
                id="ps-name"
                value={draft.name}
                maxLength={40}
                invalid={!!nameKey}
                autoFocus
                onChange={e => update({ name: e.target.value })}
              />
            </FormField>
            <LogoField
              logo={logo}
              hasSaved={!!brand.brand?.logoUrl}
              readOnly={!brand.canEdit}
              onChange={next => update({ logo: next })}
            />
            <ColorField text={draft.color} onChange={color => update({ color })} />
          </fieldset>
          <section className="ps-preview" aria-label={t('admin.branding.preview')}>
            <SignInSample draft={draft} logo={logo} />
            <EmailSample draft={draft} logo={logo} />
          </section>
        </div>
        {data.partner.status === 'pending' && <p className="ob2-note">{t('team.partner.approvalPending')}</p>}
        {problem && <FormMessage>{problem}</FormMessage>}
      </div>
      <SetupFoot onContinue={() => void next()} canContinue={!invalid} busy={busy} agentBack={onAgentSetup} />
    </>
  )
}

/**
 * Step 2: the client workspaces, none to UNPAID_PARTNER_CLIENTS drafts before White-label Cloud runs. Before its
 * Checkout each row is set up with the agent (the default: the agent page with that client picked) or by hand (its own
 * onboarding, which comes back here at its end). Once it runs, what a client still needs comes next on its row: its
 * number, then its owner's invitation. Add client is the partner area's New client dialog, the one draft-limit sentence
 * as a fine note under it. None yet: Add client is the step's own action and "Later" the quiet way on.
 */
export function ClientsStep({
  data,
  last,
  onFirstWorkspace,
  onBack,
  onNext,
}: {
  data: PartnerData
  /** No Activate step after this one (White-label Cloud runs): Continue ends the setup. */
  last: boolean
  onFirstWorkspace?: () => void
  onBack: () => void
  onNext: () => void
}) {
  const t = useT()
  const unpaid = unpaidPartner(data)
  const clients = inOrder(data.clients)
  const room = roomForClient(data)
  // Once White-label Cloud runs: each client's number from the client list (the partner area's), to say what is next.
  const rows = useQuery(!unpaid && clients.length > 0 ? PARTNER_CLIENTS_QUERY(data.partner.id) : null, () =>
    loadClients(data.partner.id),
  )
  const [adding, setAdding] = useState(false)
  const [inviting, setInviting] = useState<PartnerClient | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  /**
   * Opens a client: on the agent page with it picked, in its own workspace's onboarding by hand, or on its phone page
   * for its number.
   */
  async function open(client: PartnerClient, way: 'agent' | 'hand' | 'number') {
    if (opening) return
    setOpening(`${way}:${client.id}`)
    setProblem(null)
    if (way !== 'number') rememberPartnerByHand(data.partner.id, way === 'hand')
    // Its setup ends back on this step (onboarding/flow.ts).
    rememberDraftOpenedFrom(client.id, location.hash)
    try {
      // By hand: the client workspace opens on its onboarding (it ends back on this step, Onboarding.tsx).
      await switchToWorkspace(
        client.id,
        way === 'agent' ? PARTNER_AGENT_HASH : way === 'number' ? '#workspace/phone' : undefined,
      )
    } catch (err) {
      setProblem(partnerErrorText(err))
      setOpening(null)
    }
  }
  const empty = clients.length === 0
  useSetupKeys(adding || inviting ? {} : { onEnter: empty ? () => setAdding(true) : onNext, onEscape: onBack })

  const actionsFor = (c: PartnerClient) => {
    // A draft: the partner area's one "Set up ▾" menu (ClientTable), the agent first.
    if (unpaid)
      return (
        <MenuButton
          label={t('team.partner.clients.setUp')}
          chevron
          variant="secondary"
          align="end"
          disabled={!!opening}
          title={t('team.partner.clients.setUpTip', { name: c.name })}
          items={[
            { id: 'agent', label: t('team.partner.setup.clients.withAgent'), onSelect: () => void open(c, 'agent') },
            { id: 'hand', label: t('team.partner.setup.clients.byHand'), onSelect: () => void open(c, 'hand') },
          ]}
        />
      )
    const row = rows.data?.clients.find(r => r.id === c.id)
    return (
      <>
        {c.owner === null && data.role === 'owner' && (
          <Button size="sm" variant="ghost" disabled={!!opening} onClick={() => setInviting(c)}>
            {t('team.partner.clients.inviteOwner')}
          </Button>
        )}
        {row && !row.number && (
          <Button
            size="sm"
            variant="secondary"
            busy={opening === `number:${c.id}`}
            disabled={!!opening}
            onClick={() => void open(c, 'number')}
          >
            {t('team.partner.setup.clients.addNumber')}
          </Button>
        )}
      </>
    )
  }
  const subFor = (c: PartnerClient) => {
    if (unpaid) return undefined
    if (c.owner === null) return t('team.partner.clients.noOwner')
    if ('invited' in c.owner) return t('team.partner.clients.ownerInvited', { email: c.owner.invited })
    return t('team.partner.clients.ownerIs', { name: c.owner.name || c.owner.email })
  }

  return (
    <>
      <div className="ob-body">
        <StepHead title={t('team.partner.setup.clients.title')} lede={t('team.partner.setup.clients.lede')} />
        {clients.length > 0 && (
          <List label={t('team.partner.setup.clients.title')} className="ps-clients">
            {clients.map(c => (
              <ListRow key={c.id} title={c.name} sub={subFor(c)} actions={actionsFor(c)} />
            ))}
          </List>
        )}
        <div className="ps-add">
          <Button
            size="sm"
            variant={empty ? 'primary' : 'ghost'}
            icon="plus"
            disabled={!room}
            title={room ? undefined : t('team.partner.clients.setupLimit', { limit: UNPAID_PARTNER_CLIENTS })}
            onClick={() => setAdding(true)}
          >
            {t('team.partner.setup.clients.add')}
          </Button>
          {/* Before the Checkout: the one draft-limit sentence, also why Add client is greyed at the cap. */}
          {unpaid && (
            <p className="ps-fine">{t('team.partner.clients.setupLimit', { limit: UNPAID_PARTNER_CLIENTS })}</p>
          )}
        </div>
        {problem && <FormMessage>{problem}</FormMessage>}
      </div>
      {empty ? (
        <SetupFoot onBack={onBack} onSkipStep={onNext} laterTitle={t('team.partner.setup.clients.laterTitle')} />
      ) : (
        <SetupFoot onBack={onBack} onContinue={onNext} label={last ? t('onboarding.frame.done') : undefined} />
      )}
      {adding && (
        <NewClientDialog
          data={data}
          onFirstWorkspace={onFirstWorkspace}
          returnHash={`${PARTNER_SETUP_HASH}/clients`}
          onOpen={() => {}}
          onInvite={() => {}}
          onClose={() => setAdding(false)}
          onMade={() => setAdding(false)}
        />
      )}
      {inviting && (
        <InviteOwnerDialog
          partnerId={data.partner.id}
          client={inviting}
          onClose={() => setInviting(null)}
          onSent={() => {}}
        />
      )}
    </>
  )
}

/**
 * Step 3, the end of the setup: White-label Cloud's real charge a month with the drafts it starts with and what it is
 * made of, and Stripe Checkout. Only Back and Activate: the agent page's Activate row and the partner area's Activate
 * card open this same step. A draft is removed in the partner area's client list (its "…" menu), not here.
 */
export function ActivateStep({ data, onBack }: { data: PartnerData; onBack: () => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function activate() {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await goToCheckout(data.partner.id)
    } catch {
      setProblem(t('auth.checkout.startFailed'))
      setBusy(false)
    }
  }
  useSetupKeys({ onEnter: () => void activate(), onEscape: onBack })

  return (
    <>
      <div className="ob-body">
        <StepHead title={t('team.partner.setup.activate.title')} lede={t('team.partner.setup.activate.lede')} />
        <PartnerTotal
          price={data.bill!.price}
          prices={data.bill!.prices}
          clients={inOrder(data.clients)}
          trialDays={data.bill!.trialDays}
          trialClientLimit={data.bill!.trialClientLimit}
        />
        {problem && <FormMessage>{problem}</FormMessage>}
      </div>
      <SetupFoot
        onBack={onBack}
        onContinue={() => void activate()}
        busy={busy}
        label={t('team.partner.bill.activateButton')}
        hint={t('onboarding.activate.cardHint')}
      />
    </>
  )
}
