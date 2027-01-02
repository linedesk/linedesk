// The admin area talks to the API directly. Its rows cross workspaces, so they are not in the
// local store, and its writes skip the outbox on purpose: an outbox entry is kept in IndexedDB,
// and a provider key must never be stored in the browser.
import { StepUpRequired, stepUpOf, withPasskeyStepUp } from './PasskeyStepUp.tsx'
import { type MessageKey, msg } from '@linedesk/i18n'
import { fetchQuery } from '../cachedQuery.ts'
import { i18n } from '../i18n/index.tsx'
import {
  type AgentClient,
  type AgentSetupState,
  type BillingEventFilter,
  type BrandingInput,
  type CalendarTool,
  type CallQuality,
  type CalendarToolMode,
  type CountryHint,
  type InstallSetupState,
  type InstallStep,
  type MembershipRole,
  type ProviderCategory,
  type ProviderFailure,
  type ProviderName,
  type ProviderTestData,
  providerCategoryKeys,
  type SignupMode,
  type StatusGroups,
  type StatusInput,
  type StoredTest,
  type TranscriptService,
  type TryOutKind,
  type PromptTextKey,
  providers as providerRegistry,
} from '@linedesk/actions'
import type { AdminSecondFactor } from '../auth.ts'
import { workspaceHeaders } from '../tabWorkspace.ts'

export type AdminWorkspace = {
  id: string
  name: string
  created_at: string
  disabled_at: string | null
  members: number
  /** Members without another workspace (instance admins aside): deleting the workspace deletes their accounts. */
  members_only_here: number
  /** Every call it has, sample and test calls included: what deleting it removes. */
  calls_total: number
  contacts: number
  phone_numbers: string[]
  calls_30d: number
  last_call_at: string | null
  minutes_this_month: number
  /** The estimated cost of this UTC month's calls, the spending cap's measure. */
  cost_this_month: number
  /** null: no monthly spending cap. */
  spending_cap_usd: number | null
  /** Whether it is on a bill (absent from an older API): a workspace on no bill is free. */
  on_bill?: boolean
  /** Its white-label partner (absent from an older API); null: none. */
  partner_id?: string | null
  partner_name?: string | null
  /** Features a server admin turned on for it (absent from an older API: off). */
  outbound_calls_enabled?: boolean
  texts_enabled?: boolean
}

export type AdminUser = {
  id: string
  name: string
  email: string
  /** Their profile picture, null without one (absent from an older API). */
  avatar_url?: string | null
  created_at: string
  disabled_at: string | null
  last_sign_in_at: string | null
  instance_admin: boolean
  instance_admin_by_env: boolean
  workspaces: { id: string; name: string; role: string; member_id: string }[]
  /** Pending invitations to the user's address, from any workspace. */
  invitations: { id: string; workspace_id: string; workspace_name: string; role: string; expires_at: string }[]
  /** Their passkeys (absent from an older API): an instance admin's become their second factor. */
  passkeys?: { name: string | null; device_type: string; created_at: string | null }[]
  /**
   * The terms they accepted last (A9, LIN-420: at sign-up, activation, a billing consent or a new version), null when
   * none is recorded (absent from an older API).
   */
  terms?: { terms_version: string; privacy_version: string; source: string; accepted_at: string } | null
  /** Where they came from at sign-up (LIN-910): the first landing's campaign words and referring site's host; null: none recorded. */
  signup_utm_source?: string | null
  signup_utm_medium?: string | null
  signup_utm_campaign?: string | null
  signup_referrer?: string | null
}

/** The channel a sign-up came from: its utm_source, else the referring site's host; null when none was recorded. */
export const signupSource = (u: Pick<AdminUser, 'signup_utm_source' | 'signup_referrer'>): string | null =>
  u.signup_utm_source || u.signup_referrer || null

/**
 * Server admin › Users filter. `admins`: the server admins (instance admins). `noWorkspace`: accounts without a membership (kept on a removal or delete, or older
 * self-signed-up ones), so the admin can decide about each; nothing is deleted on its own (A9).
 */
export const USER_FILTERS = ['all', 'admins', 'noWorkspace'] as const
export type UserFilter = (typeof USER_FILTERS)[number]
export function filterUsers(users: readonly AdminUser[], filter: UserFilter): AdminUser[] {
  if (filter === 'admins') return users.filter(u => u.instance_admin)
  if (filter === 'noWorkspace') return users.filter(u => !u.workspaces.length)
  return [...users]
}

export type WorkspaceMember = {
  member_id: string
  user_id: string
  name: string
  email: string
  role: string
  joined_at: string
  /** Their profile picture, null without one (absent from an older API). */
  avatar_url?: string | null
}
export type WorkspaceInvitation = {
  id: string
  email: string
  role: string
  invited_by: string
  expires_at: string
  expired: boolean
}
export type WorkspaceMembers = { members: WorkspaceMember[]; invitations: WorkspaceInvitation[] }

export type UsageRow = {
  workspace_id: string
  workspace_name: string | null
  month: string
  calls: number
  minutes: number
  /** What the month's calls and phone numbers took from the prepaid balance, in micros; null without billing entries. */
  charged_micros: number | null
}

export type ProviderField = {
  field: string
  label: string
  secret: boolean
  /** What an empty field means, e.g. the default model. */
  hint: string | null
  source: 'app' | 'env' | null
  last4: string | null
  value: string | null
  updated_at: string | null
  updated_by: { id: string; name: string } | null
  /** The stored key in effect is this provider's (one-key mode: the realtime model's key). */
  key_from?: ProviderName | null
}
export type ProviderStatus = {
  provider: ProviderName
  label: string
  category: ProviderCategory
  fields: ProviderField[]
}
/** Per category: the provider in use (null: none set up) and whether an admin picked it. */
export type ActiveProviders = Record<ProviderCategory, { provider: ProviderName | null; chosen: boolean }>

export type ServiceStatus = { ok: boolean; message: string }

export type AdminOverview = {
  calls: { today: number; last7d: number; month: number }
  minutes: { today: number; last7d: number; month: number }
  costs: {
    /** A provider category, or after-call transcription (a feature using a connected service). */
    category: ProviderCategory | 'transcript'
    provider: ProviderName | null
    label: string | null
    minutes7d: number
    cost7d: number
    costMonth: number
  }[]
  workspaces: { total: number; disabled: number; new7d: number }
  users: { total: number; disabled: number; new7d: number }
  /** Providers failing now (absent from an older API). */
  failures?: ProviderFailure[]
}
export type HealthPart = 'api' | 'readSync' | 'livekit' | 'sip' | 'agent' | 'email'
export type AdminHealth = Record<HealthPart, ServiceStatus> & {
  /** LiveKit is set in .env at all (absent from an older API: assumed set). */
  livekitConfigured?: boolean
  /** LiveKit Cloud rather than LiveKit on the server (absent from an older API: not Cloud). */
  livekitCloud?: boolean
  /** Whether the inbound trunk takes calls only from the carriers' addresses; null or absent: nothing to say. */
  sipAllowlist?: ServiceStatus | null
  /** Workspaces' own phone systems on trusted addresses while LiveKit does not apply address lists (count only). */
  sipTrusted?: ServiceStatus | null
  /** How the server is installed (apps/api/src/install-type.ts): what to run when the voice agent is not running. */
  installType?: 'docker' | 'dev' | 'cloud' | 'unknown'
}
export type LivekitStatus = {
  url: string | null
  cloud?: boolean
  server: ServiceStatus
  sip: ServiceStatus
  allowlist?: ServiceStatus | null
}

export type AdminData = {
  workspaces: AdminWorkspace[]
  users: AdminUser[]
  providers: ProviderStatus[]
  activeProviders: ActiveProviders
  canStoreKeys: boolean
  /** Providers failing now: quota used up, key rejected (the API's provider_failures). */
  providerFailures: ProviderFailure[]
  /** The last test of each provider's keys in effect (provider_tests): every screen starts from it. */
  tests: Partial<Record<ProviderName, StoredTest>>
  /** What the status needs besides the providers: how assistants answer, email to the log, the dev carrier. */
  statusContext: StatusContext
}
export type StatusContext = Pick<StatusInput, 'assistantPipelines' | 'emailToLog' | 'devCarrier' | 'signInPending'>

/** Thrown when the admin area's sign-in has run out (more than 1 hour, 12 with a passkey) or the email is unconfirmed. */
export class AdminSignInRequired extends Error {
  readonly state: AdminSecondFactor
  constructor(message: string, state: AdminSecondFactor) {
    super(message)
    this.state = state
  }
}

const signInListeners = new Set<(state: AdminSecondFactor) => void>()

/**
 * The admin area and the setup pages listen here: once any admin request says the session no longer opens Admin,
 * the page turns into the passkey check (SecondFactorPrompt) instead of an error or a "Try again" that cannot work.
 */
export function watchAdminSignIn(listener: (state: AdminSecondFactor) => void): () => void {
  signInListeners.add(listener)
  return () => {
    signInListeners.delete(listener)
  }
}

async function body<T>(res: Response): Promise<T> {
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: string; code?: unknown; stepUp?: unknown; secondFactor?: unknown })
    | null
  if (json?.code === 'SECOND_FACTOR_REQUIRED') {
    const state: AdminSecondFactor =
      json.secondFactor === 'email' || json.secondFactor === 'enrol' ? json.secondFactor : 'confirm'
    for (const listener of signInListeners) listener(state)
    throw new AdminSignInRequired(json.error ?? i18n().t('admin.api.needsPasskey'), state)
  }
  const stepUp = stepUpOf(json)
  if (stepUp) throw new StepUpRequired(json?.error ?? i18n().t('admin.api.confirmPasskey'), stepUp)
  if (!res.ok || !json) {
    // The refusal's code goes along, so a page can show its own text for it (billingRules.set's PLAN_PRICE_FLOOR).
    const code = typeof json?.code === 'string' ? json.code : undefined
    throw Object.assign(new Error(json?.error ?? i18n().t('admin.api.serverAnswered', { status: res.status })), {
      code,
    })
  }
  return json
}

/** Admin requests go ahead of the read sync's when the browser queues requests. */
const HIGH = { priority: 'high' } as RequestInit
const get = async <T>(path: string) => body<T>(await fetch(path, { ...HIGH, credentials: 'include' }))

/** Cache keys (cachedQuery.ts), kept in memory only: admin rows cross workspaces and are not stored in the browser. */
export const ADMIN_LISTS = 'admin.lists'
export const ADMIN_USAGE = 'admin.usage'
export const ADMIN_PROVIDERS = 'admin.providers'
export const ADMIN_HEALTH = 'admin.health'

/**
 * Whether this build of the app knows a provider the API lists. While an update runs (or in a tab opened before it),
 * the API can be newer than the page: a provider or category the page has no registry entry for is left out instead
 * of breaking the page.
 */
const isKnownProvider = (p: ProviderStatus) => p.provider in providerRegistry && p.category in providerCategoryKeys

/** What the lists need (Workspaces, Users, Audit log): fast, so these pages never wait for the providers. */
export type AdminLists = Pick<AdminData, 'workspaces' | 'users'>
/** What Providers and the status need: slower (the API checks every provider), so it loads on its own. */
export type AdminProviders = Omit<AdminData, keyof AdminLists>
/** What only Workspaces › Usage by month needs: loads on its own, so a failed usage request leaves the lists showing. */
export type AdminUsage = { usage: UsageRow[]; usageMonths: number }

export async function loadAdminLists(): Promise<AdminLists> {
  const [w, u] = await Promise.all([
    get<{ workspaces: AdminWorkspace[] }>('/v1/admin/workspaces'),
    get<{ users: AdminUser[] }>('/v1/admin/users'),
  ])
  return { workspaces: w.workspaces, users: u.users }
}

export async function loadAdminUsage(): Promise<AdminUsage> {
  const { usage, months } = await get<{ months: number; usage: UsageRow[] }>('/v1/admin/usage')
  return { usage, usageMonths: months }
}

export async function loadAdminProviders(): Promise<AdminProviders> {
  const p = await get<{
    can_store: boolean
    active: ActiveProviders
    providers: ProviderStatus[]
    failures?: ProviderFailure[]
    tests?: Partial<Record<ProviderName, StoredTest>>
    status?: StatusContext
  }>('/v1/admin/providers')
  return {
    providers: p.providers.filter(isKnownProvider),
    activeProviders: p.active,
    canStoreKeys: p.can_store,
    providerFailures: (p.failures ?? []).filter(f => f.provider in providerRegistry),
    tests: p.tests ?? {},
    statusContext: p.status ?? {},
  }
}

/** Loads every part again (after a change on Providers or in the install walkthrough), each a new request. */
export async function reloadAdminData(): Promise<void> {
  await Promise.all([
    fetchQuery(ADMIN_LISTS, loadAdminLists, {}, true),
    fetchQuery(ADMIN_USAGE, loadAdminUsage, {}, true),
    fetchQuery(ADMIN_PROVIDERS, loadAdminProviders, {}, true),
  ])
}

export type AdminInputs = {
  'provider.setKeys': { provider: ProviderName; values: Record<string, string> }
  'provider.clearKeys': { provider: ProviderName }
  'provider.setActive': { category: ProviderCategory; provider: ProviderName | null }
  'provider.test': { provider: ProviderName; free?: boolean }
  'provider.connectOneKey': { apiKey: string }
  'user.invite': { email: string; name: string; admin?: boolean; workspaceId?: string | null; role?: MembershipRole }
  'user.disable': { userId: string }
  'user.enable': { userId: string }
  'workspace.disable': { workspaceId: string }
  'workspace.enable': { workspaceId: string }
  'workspace.delete': { workspaceId: string; name: string; keepAccounts?: boolean }
  'workspace.setSpendingCap': { workspaceId: string; capUsd: number | null }
  'workspace.setOutboundCalls': { workspaceId: string; enabled: boolean }
  'workspace.setTexts': { workspaceId: string; enabled: boolean }
  'instanceAdmin.grant': { userId: string }
  'instanceAdmin.revoke': { userId: string }
  'user.resetPasskeys': { userId: string }
  'user.issuePasskeyEnrolment': { userId: string }
  'membership.add': { userId: string; workspaceId: string; role: MembershipRole }
  'membership.setRole': { memberId: string; role: MembershipRole }
  'membership.remove': { memberId: string; keepAccount?: boolean }
  'invitation.revoke': { invitationId: string }
  'invitation.resend': { invitationId: string }
  'outboundCountries.get': Record<string, never>
  'outboundCountries.set': { countries: string[]; confirmHighRisk?: string[] }
  'voiceCloning.get': Record<string, never>
  'voiceCloning.set': { on: boolean }
  'germanNumbers.get': Record<string, never>
  'germanNumbers.set': { on?: boolean; requirementGroupId?: string; areaCodes?: string[] }
  'germanNumbers.group': { refresh?: boolean }
  'callQuality.get': Record<string, never>
  'callQuality.set': {
    premium?: boolean
    ultra?: boolean
    default?: CallQuality
    models?: {
      standard?: { llm?: string | null; voice?: Record<string, string | null> }
      premium?: { llm?: string | null; voice?: Record<string, string | null> }
      ultra?: { realtime?: string | null }
    }
    restore?: { level: 'premium' | 'ultra'; assistantIds: string[] }
  }
  'systemPrompt.get': Record<string, never>
  'systemPrompt.setPart': { key: PromptTextKey; text: string }
  'systemPrompt.resetPart': { key: PromptTextKey }
  'afterCallTranscript.get': Record<string, never>
  'afterCallTranscript.set': { service: TranscriptService | null }
  'calendarTools.get': Record<string, never>
  'calendarTools.set': { tool: CalendarTool; mode: CalendarToolMode }
  'setupEmails.get': Record<string, never>
  'setupEmails.set': { on: boolean }
  'founderEmail.get': Record<string, never>
  'founderEmail.set': { sender: { name: string; email: string } | null }
  'billingEnabled.get': Record<string, never>
  'billingEnabled.set': { on: boolean }
  'signupAccess.get': Record<string, never>
  'signupAccess.set': { modes?: Record<string, SignupMode>; invites?: string[] }
  'countryPrices.get': Record<string, never>
  'countryPrices.decide': { readAt: string; approve: boolean }
  'zapierApp.get': Record<string, never>
  'zapierApp.set': { url: string | null }
  'workspace.create': {
    name: string
    timeZone?: string
    country?: string
    countryHint?: CountryHint
    owner: { email: string; name?: string }
  }
  'branding.set': BrandingInput
  'agentSetup.createKey': { client?: AgentClient }
  'feedback.resend': { id: string }
  'feedback.setupReports': Record<string, never>
  'agentSetup.revoke': Record<string, never>
  'install.setProgress': {
    step?: InstallStep
    skip?: InstallStep
    setAside?: boolean
    finished?: boolean
    manual?: boolean
  }
  'provider.tryOut': { kind: TryOutKind; areaCode?: string }
  'provider.confirmEmail': { code: string }
  // Server admin › Billing (Billing.tsx): reads, then the writes, which carry a reason and, where they reach Stripe, a
  // request id (one per dialog).
  'billing.adminBills': Record<string, never>
  'billing.adminBill': { billingAccountId: string }
  'billing.adminCustomer': { billingAccountId: string }
  'billing.adminEvents': { filter?: BillingEventFilter; before?: string }
  'billing.adminReview': Record<string, never>
  'billing.adminSummary': Record<string, never>
  'billingRules.get': Record<string, never>
  'billing.adminTaxAddressMissing': Record<string, never>
  'signup.getSelfServe': Record<string, never>
  'billing.reprocessEvent': { eventId: string; reason: string }
  'billing.credit': {
    billingAccountId: string
    kind: 'credit' | 'writeoff' | 'adjustment'
    amountCents: number
    reason: string
    requestId: string
    rechargeId?: string
    reversesEntryId?: string
  }
  'billing.adminSetStatus': { billingAccountId: string; status: 'comped' | 'suspended' | 'active'; reason: string }
  'billing.refund': { billingAccountId: string; amountCents: number; reason: string; requestId: string }
  'billing.setCap': { billingAccountId: string; capBaseCents: number; reason: string }
  'billing.setConcurrency': { billingAccountId: string; concurrentCalls: number | null; reason: string }
  'billing.moveWorkspace': { workspaceId: string; toBillingAccountId: string; reason: string; requestId: string }
  'billing.requireCheckout': { workspaceId: string; noTrial?: boolean; reason: string; requestId: string }
  'billing.transferOwner': { billingAccountId: string; userId: string; reason: string }
  'billing.reviewHold': { billingAccountId: string; decision: 'approve' | 'deny'; reason: string }
  // The Stripe Tax switch alone needs no reason (`{ rules: { automaticTax } }`); every other change of the rules does.
  'billingRules.set': { rules: { automaticTax: boolean } } | { rules: Record<string, unknown>; reason: string }
  'signup.setSelfServe': { on: boolean }
  'signup.setRules': { rules: Record<string, unknown>; reason: string }
  // Server admin › Partners (Partners.tsx, docs/white-label.md).
  'partner.adminList': Record<string, never>
  'partner.create': { name: string; ownerEmail: string }
  'partner.approve': { partnerId: string }
  'partner.suspend': { partnerId: string }
  'partner.adminMoveClient': { workspaceId: string; toPartnerId: string | null; confirmName: string; reason: string }
  'partnerBrand.reviews': Record<string, never>
  'partnerBrand.approve': { partnerId: string; revision: number; contentHash: string; reason?: string }
  'partnerBrand.reset': { partnerId: string; reason?: string }
  // A partner's own AI keys (S7, partner-keys.ts): the kill switch.
  'partnerKeys.adminDisable': { partnerId: string; reason: string }
  'partnerKeys.adminEnable': { partnerId: string }
  // A partner's own sender address (S6, partner-sender.ts): removed with a reason.
  'partnerSender.adminRemove': { partnerId: string; reason: string }
  // A partner's own address (S5, partner-domain.ts): removed at once with a reason.
  'partnerDomain.adminRemove': { partnerId: string; reason: string }
  // Stores waiting for their own Shopify app (LIN-719, shopify-setup.ts): read only here.
  'shopifySetup.list': Record<string, never>
}

/**
 * Runs an admin action through the registry. Throws with the server's reason when it is rejected;
 * when it needs a passkey sign-in, asks for one and runs again (PasskeyStepUp.tsx). `what`: what the dialog says it confirms.
 */
export function runAdmin<N extends keyof AdminInputs>(name: N, input: AdminInputs[N], what = stepUpLabel(name, input)) {
  return withPasskeyStepUp(() => runAdminOnce(name, input), what)
}

/**
 * Runs an admin action once, without the passkey dialog: a step-up refusal throws StepUpRequired. runAdmin wraps it.
 */
export async function runAdminOnce<N extends keyof AdminInputs>(name: N, input: AdminInputs[N]) {
  const res = await fetch(`/v1/actions/${name}`, {
    ...HIGH,
    method: 'POST',
    credentials: 'include',
    headers: { ...workspaceHeaders(), 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  return (await body<{ data?: Record<string, unknown> }>(res)).data ?? {}
}

/** What the passkey dialog says it confirms. */
const stepUpLabels: Partial<Record<keyof AdminInputs, MessageKey>> = {
  'instanceAdmin.grant': msg('admin.stepUp.what.instanceAdminGrant'),
  'instanceAdmin.revoke': msg('admin.stepUp.what.instanceAdminRevoke'),
  'user.resetPasskeys': msg('admin.stepUp.what.resetPasskeys'),
  'user.issuePasskeyEnrolment': msg('admin.stepUp.what.issuePasskeyEnrolment'),
  'user.invite': msg('admin.stepUp.what.userInvite'),
  'user.disable': msg('admin.stepUp.what.userDisable'),
  'user.enable': msg('admin.stepUp.what.userEnable'),
  'membership.add': msg('admin.stepUp.what.membershipAdd'),
  'membership.setRole': msg('admin.stepUp.what.membershipSetRole'),
  'membership.remove': msg('admin.stepUp.what.membershipRemove'),
  'workspace.delete': msg('admin.stepUp.what.workspaceDelete'),
  'workspace.create': msg('admin.stepUp.what.workspaceCreate'),
  'provider.setKeys': msg('admin.stepUp.what.providerSetKeys'),
  'provider.clearKeys': msg('admin.stepUp.what.providerClearKeys'),
  'outboundCountries.set': msg('admin.stepUp.what.outboundCountriesSet'),
  'billing.credit': msg('admin.stepUp.what.billingMoney'),
  'billing.adminSetStatus': msg('admin.stepUp.what.billingMoney'),
  'billing.refund': msg('admin.stepUp.what.billingMoney'),
  'billing.setCap': msg('admin.stepUp.what.billingMoney'),
  'billing.setConcurrency': msg('admin.stepUp.what.billingMoney'),
  'billing.moveWorkspace': msg('admin.stepUp.what.billingMoney'),
  'billing.requireCheckout': msg('admin.stepUp.what.billingMoney'),
  'billing.transferOwner': msg('admin.stepUp.what.billingMoney'),
  'billing.reviewHold': msg('admin.stepUp.what.billingMoney'),
  'billingRules.set': msg('admin.stepUp.what.billingRules'),
  'signup.setSelfServe': msg('admin.stepUp.what.selfServe'),
  'signup.setRules': msg('admin.stepUp.what.signupRules'),
  'partner.create': msg('admin.stepUp.what.partner'),
  'partner.approve': msg('admin.stepUp.what.partner'),
  'partner.suspend': msg('admin.stepUp.what.partner'),
  'partner.adminMoveClient': msg('admin.stepUp.what.clientPartner'),
  'partnerBrand.approve': msg('admin.stepUp.what.partnerBrand'),
  'partnerBrand.reset': msg('admin.stepUp.what.partnerBrand'),
  'partnerKeys.adminDisable': msg('admin.stepUp.what.partner'),
  'partnerKeys.adminEnable': msg('admin.stepUp.what.partner'),
  'partnerSender.adminRemove': msg('admin.stepUp.what.partner'),
  'partnerDomain.adminRemove': msg('admin.stepUp.what.partner'),
}
/** What the passkey dialog says it confirms; a workspace about to be deleted by its name (LIN-161). */
export function stepUpLabel<N extends keyof AdminInputs>(name: N, input?: AdminInputs[N]): string {
  const { t } = i18n()
  if (name === 'workspace.delete') {
    const workspace = (input as AdminInputs['workspace.delete'] | undefined)?.name?.trim()
    if (workspace) return t('admin.stepUp.what.workspaceDeleteNamed', { name: workspace })
  }
  return t(stepUpLabels[name] ?? 'admin.stepUp.what.other')
}

/** The providers that use this one's stored key (one-key mode): Disconnect ends them too. */
export const keyUsersOf = (providers: readonly ProviderStatus[], provider: ProviderName) =>
  providers.filter(p => p.fields.some(f => f.key_from === provider))

/** provider.test; `free`: only what costs nothing (the page's own checks and Test again). */
export const testProvider = async (provider: ProviderName, { free = false }: { free?: boolean } = {}) =>
  (await runAdmin('provider.test', { provider, ...(free ? { free } : {}) })) as ProviderTestData

/** LiveKit is part of the install: its status is read-only. Can take a few seconds when the server is down. */
export const loadLivekitStatus = async () => (await get<{ livekit: LivekitStatus }>('/v1/admin/system')).livekit

export const loadWorkspaceMembers = (workspaceId: string) =>
  get<WorkspaceMembers>(`/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/members`)

export const loadOverview = () => get<AdminOverview>('/v1/admin/overview')

/** GET /v1/admin/agent-setup (apps/api/src/agent-setup.ts): the setup key in use (never the key) and the agent's progress. */
export const loadAgentSetup = (workspaceId?: string | null) =>
  get<AgentSetupState>(
    workspaceId ? `/v1/admin/agent-setup?workspace=${encodeURIComponent(workspaceId)}` : '/v1/admin/agent-setup',
  )
/** GET /v1/agent-setup/active: whether the person has a setup link to end (no passkey check, SecondFactorPrompt). */
export const loadAgentLinkActive = async () => (await get<{ active: boolean }>('/v1/agent-setup/active')).active
/** Install setup by hand (InstallSetup.tsx): where it is, and whether a saved sign-in change waits for a restart. */
export const loadInstallSetup = () => get<InstallSetupState>('/v1/admin/install-setup')

/**
 * GET /v1/admin/onboarding (apps/api/src/setup-emails.ts): workspaces without a real call `days` after sign-up, and how many
 * signed up that long ago at all (none on a new install).
 */
export type AtRiskWorkspace = {
  id: string
  name: string
  signed_up_at: string
  onboarding_step: string | null
  owner_email: string | null
  /** Each setup milestone reached, with when. */
  milestones: Record<string, string>
  /** Setup emails sent, with when. */
  emails: Record<string, string>
}
export const loadAtRisk = (days: number) =>
  get<{ days: number; oldEnough: number; workspaces: AtRiskWorkspace[] }>(`/v1/admin/onboarding?days=${days}`)

/** GET /v1/admin/funnel (apps/api/src/admin-funnel.ts): per sign-up week, how far its workspaces got. */
export type FunnelCounts = { signed_up: number; set_up: number; first_call: number; paid: number }
export type FunnelWeek = FunnelCounts & { week_start: string }
export type Funnel = { weeks: number; rows: FunnelWeek[]; total: FunnelCounts }
export const loadFunnel = (weeks: number) => get<Funnel>(`/v1/admin/funnel?weeks=${weeks}`)

/** GET /v1/admin/latency (apps/api/src/reply-latency.ts): reply delay per pipeline, split by where the time goes. */
export type Percentiles = { p50: number | null; p90: number | null }
export type PipelineLatency = {
  pipeline: 'cascaded' | 'realtime'
  replies: number
  providers: { turn?: string; model?: string; voice?: string }
  turn: Percentiles
  model: Percentiles
  voice: Percentiles
  server: Percentiles
  total: Percentiles
  phone: Percentiles & { calls: number }
}
export const loadLatency = () => get<{ days: number; pipelines: PipelineLatency[] }>('/v1/admin/latency')

export type AuditKind =
  | 'sign_in'
  | 'account'
  | 'admin'
  | 'team'
  | 'impersonation'
  | 'keys'
  | 'integrations'
  | 'partners'
/** One entry of GET /v1/admin/audit (apps/api/src/audit.ts). */
export type AuditEntry = {
  id: string
  at: string
  kind: AuditKind
  what: string
  method: string | null
  actor: { id: string | null; email: string | null; name: string | null }
  impersonatedBy: { id: string; email: string | null; name: string | null } | null
  /** Done by an AI agent with the actor's setup link (agent setup): the setup key's id. */
  viaSetupKey?: string | null
  workspace: { id: string; name: string | null } | null
  /** Whom a team or membership change was about. */
  subject: { email: string | null } | null
  input: unknown
  /** An assistant change that changed its transfer contacts: the contacts added, changed and removed, by name. */
  transferChanges?: { added: string[]; changed: string[]; removed: string[] }
  /** An assistant change of what its calls cost on Linedesk Cloud: voice model, language model, pipeline, before and after. */
  usageLevelChange?: { before: LevelFields; after: LevelFields }
  /** A greeting that started (true) or stopped (false) saying the call may be recorded (LIN-819). */
  recordingNoticeChange?: { greeting?: boolean; greeting_outside?: boolean }
  /** An assistant change of its call email instruction: the members and outside addresses it added and removed. */
  emailRoutingChanges?: { added: string[]; removed: string[] }
  /** apiKey.revoke: the revoked key's name. */
  apiKeyName?: string
  /** partner.releaseClient, workspace.removePartner: who the partner's team invited and the person chose to remove. */
  removedPeople?: string[]
  /** signup.setRules: each sign-up limit it changed, with the value before and after. */
  ruleChanges?: { field: string; from: unknown; to: unknown }[]
  refused: boolean
  ipAddress: string | null
}
/** What decides an assistant's usage level, as the audit log keeps it (null: the server's default). */
export type LevelFields = {
  /** The assistant's call quality; missing in entries from before it. */
  call_quality?: string
  voice_model: string | null
  llm_model: string | null
  realtime_model?: string | null
}
/** `to` is exclusive (the day after the last day shown); `before` is the previous page's `next`. */
export type AuditFilter = {
  kind?: AuditKind
  who?: string
  workspace?: string
  from?: string
  to?: string
  before?: string
}

export const loadAudit = (filter: AuditFilter) =>
  get<{ entries: AuditEntry[]; next: string | null }>(
    `/v1/admin/audit?${new URLSearchParams(filter as Record<string, string>)}`,
  )
/** Waits for LiveKit and the mail server: can take a few seconds. */
export const loadHealth = () => get<AdminHealth>('/v1/admin/health')

/** GET /v1/admin/setup-checklist (apps/api/src/setup-checklist.ts): every group's status as the server sees it. */
export const loadSetupChecklist = () => get<StatusGroups>('/v1/admin/setup-checklist')

/** GET /v1/admin/call-reviews (apps/api/src/admin-routes.ts): one call the evaluation flagged, with the reviewer's notes. */
export type CallReview = {
  call_id: string
  workspace_id: string
  workspace_name: string | null
  score: number
  issues: string[]
  unanswered: string[]
  model: string | null
  created_at: string
  started_at: string
  title: string | null
  source: string
  assistant_name: string | null
}
/** A workspace with flagged calls, for the filter. */
export type CallReviewWorkspace = { id: string; name: string | null; flagged: number }

export function loadCallReviews(workspaceId: string | null) {
  const query = new URLSearchParams(workspaceId ? { workspace: workspaceId } : {})
  return get<{ reviews: CallReview[]; workspaces: CallReviewWorkspace[] }>(`/v1/admin/call-reviews?${query}`)
}
