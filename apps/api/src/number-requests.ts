// Numbers in countries whose carrier checks the business first (country-coverage.ts tier `documents`;
// docs/numbers-kyc.md). The workspace keeps a regulatory profile and documents (encrypted, never handed back). The
// carrier's requirements are read at runtime (cached a day) and filled from them. A number request hands them to the
// carrier as a requirement group (one per workspace, country, number type and, where the address must be in the
// number's area, area), orders a number with it and waits for the carrier's review:
//   requested → submitted → pending_review → approved → active   (or rejected, with the carrier's reason; or cancelled)
// An approved group orders more numbers at once, without a new review. An approved number that cannot be set up is
// parked as `needs_operator` with an ALERT. The carrier tells the result by webhook (number orders; it has none for
// groups), a job asks every 15 minutes (refreshOpenRequests) and the app asks when it opens; either way the order and
// the group are read again from the carrier, never taken from a webhook body.
//
// An instance setting turns it on (numbersWithDocuments.set, Server admin; on by default with Telnyx). Germany is not
// part of it: its numbers are held in the install's own name (number-buy.ts).
import { createHash } from 'node:crypto'
import {
  addressFromLine,
  type AddressScope,
  completeProfile,
  coverageOf,
  type CoverageNumberType,
  type LetterOfIntentData,
  type LetterSignature,
  mergeDraft,
  missingRequirements,
  numberInCountry,
  type NumberGroupSummary,
  type NumberRequestListData,
  type NumberRequestStatus,
  type NumberRequestSummary,
  type NumberRequirementsData,
  type NumbersWithDocumentsData,
  OPEN_NUMBER_REQUEST_STATUSES,
  profileFieldOf,
  type ProfileField,
  REGULATORY_DOCUMENT_MAX_BYTES,
  REGULATORY_DOCUMENTS_PER_WORKSPACE,
  type RegulatoryDocumentSummary,
  type RegulatoryDraft,
  type RegulatoryProfile,
  type RegulatoryProfileData,
  type RequirementField,
  requirementSource,
} from '@linedesk/actions'
import {
  assistants,
  billing_accounts,
  instance_settings,
  member,
  number_requests,
  number_requirement_groups,
  organization,
  phone_numbers,
  regulatory_documents,
  regulatory_profiles,
  type Tx,
  user,
  workspace_settings,
} from '@linedesk/db'
import {
  type CarrierRequirement,
  type KycGroup,
  type NumberOrder,
  type OwnedNumber,
  type RegulatedNumberType,
  sipTlsFromEnv,
  TelephonyError,
  type TelephonyProvider,
} from '@linedesk/telephony'
import { and, desc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { assistantIn } from './assistants.ts'
import { billingNumberRefusal, billOfWorkspaceForNumbers } from './billing-checkout.ts'
import { billingRules } from './billing-rules.ts'
import { billingProvider } from './billing-settings.ts'
import { payBoughtNumberMonth } from './billing-periods.ts'
import type { Actor } from './context.ts'
import { applyCountryDefaults } from './country-defaults.ts'
import { db } from './db.ts'
import { Forbidden, type Handler, Reject } from './handler-context.ts'
import { requestInboundTrunkSync } from './inbound-trunk.ts'
import { LetterSignatureError, letterOfIntentPdf } from './letter-of-intent.ts'
import { boughtNumberCents, boughtNumberPrices, installPurchaseRefusal, logPurchase } from './number-purchases.ts'
import { notifyNumberRequestChange } from './number-request-notices.ts'
import { syncInstallDestinations } from './outbound-policy.ts'
import { telephonyProvider } from './provider-settings.ts'
import { decryptSecret, encryptSecret } from './secrets.ts'
import { refusePendingPayment } from './self-serve.ts'
import { recordSetupEvent } from './setup-events.ts'
import { switchOffLoopingTransfers } from './transfer-loops.ts'
import { type CarrierAccount, telephonyForWorkspace, tryLockWorkspaceCarrier } from './workspace-carrier.ts'

type Db = Tx | typeof db

/** Open requests one workspace may have at once. */
export const OPEN_REQUESTS_PER_WORKSPACE = 2
/** The instance setting (instance_settings) that turns numbers with documents on or off. */
export const NUMBERS_WITH_DOCUMENTS_KEY = 'numbers_with_documents'
/** How long the carrier's requirements and localities of a country are reused. */
export const REQUIREMENTS_CACHE_MS = 24 * 60 * 60_000

/** The slot a document is encrypted under: a ciphertext moved to another row does not decrypt. */
export const documentSlot = (documentId: string) => `regulatory_document:${documentId}`

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`

/** Rejection codes the app words itself. */
export const NUMBER_REQUEST_CODES = {
  off: 'number_request_off',
  country: 'number_request_country',
  carrier: 'number_request_carrier',
  incomplete: 'number_request_incomplete',
  unsupported: 'number_request_unsupported',
  unknownArea: 'number_request_unknown_area',
  noNumbers: 'number_request_no_numbers',
  underReview: 'number_request_under_review',
  letter: 'number_request_letter',
} as const

// --- The instance setting ---------------------------------------------------------------------------------------

/** Carriers that order with requirement groups. */
const carrierCan = (provider: string | null | undefined) => provider === 'telnyx' || provider === 'dev'

/** Whether numbers with documents are on: the admin's choice, else on when the install's carrier can do it. */
export async function numbersWithDocuments(tx: Db, provider: string | null): Promise<NumbersWithDocumentsData> {
  const [row] = await tx.select().from(instance_settings).where(eq(instance_settings.key, NUMBERS_WITH_DOCUMENTS_KEY))
  if (row) {
    try {
      const value = JSON.parse(row.value) as { on?: unknown }
      if (typeof value.on === 'boolean') return { on: value.on, byDefault: false }
    } catch {}
  }
  return { on: carrierCan(provider), byDefault: true }
}

async function installProviderName(tx: Db): Promise<string | null> {
  return (await telephonyProvider(tx as Tx).catch(() => null))?.name ?? null
}

// --- Requirements -----------------------------------------------------------------------------------------------

const cache = new Map<string, { at: number; value: unknown }>()
/** Forgets the cached requirements and localities (tests). */
export const forgetRequirementReads = () => cache.clear()

async function cached<T>(key: string, read: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = cache.get(key)
  if (hit && now - hit.at < REQUIREMENTS_CACHE_MS) return hit.value as T
  const value = await read()
  cache.set(key, { at: now, value })
  return value
}

/**
 * A carrier request of the number request flow: a refusal is logged with the carrier's words (never the key) and told
 * in the app's own words, so the operator's account details stay in the log.
 */
async function atCarrier<T>(what: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request()
  } catch (e) {
    if (!(e instanceof TelephonyError)) throw e
    console.error(`number request: carrier refused step ${what}: ${e.message}${e.status ? ` (HTTP ${e.status})` : ''}`)
    throw Reject.t('server.api.numberRequest.carrierRefused')
  }
}

const SCOPE_RANK: Record<AddressScope, number> = { any: 0, national: 1, area: 2 }

/** The carrier's requirements as the form's fields, with where each value comes from. */
export function fieldsOf(requirements: readonly CarrierRequirement[]): RequirementField[] {
  return requirements.map(r => ({ ...r, source: requirementSource(r) }))
}

/** The strictest address scope the fields ask for; null without an address. */
export function addressScopeOfFields(fields: readonly RequirementField[]): AddressScope | null {
  let scope: AddressScope | null = null
  for (const f of fields)
    if ('address' in f.source && (!scope || SCOPE_RANK[f.source.address] > SCOPE_RANK[scope])) scope = f.source.address
  return scope
}

type Carrier = { provider: TelephonyProvider; account: CarrierAccount }

async function carrierFor(tx: Tx, workspaceId: string, telephony?: TelephonyProvider): Promise<Carrier> {
  try {
    const found = await telephonyForWorkspace(tx, workspaceId)
    return telephony ? { provider: telephony, account: found.account } : found
  } catch (e) {
    console.error(`number request: no carrier for workspace ${workspaceId}: ${e instanceof Error ? e.message : e}`)
    throw Reject.t('server.api.numberRequest.carrierNoDocuments', undefined, NUMBER_REQUEST_CODES.carrier)
  }
}

/**
 * The number type a request in `country` is for: the one asked, else the country's (country-coverage.ts: the cheapest
 * a business can order by itself). Every country and type the carrier takes documents for counts, also one without stock
 * right now (stock is checked live when a number is picked, and an approved check stays valid until it is back); not
 * a country that is never sold, Germany (held numbers) or one whose numbers need no documents. Null: none.
 */
function numberTypeFor(country: string, asked?: CoverageNumberType): CoverageNumberType | null {
  const c = coverageOf(country)
  if (c.excluded || c.tier === 'held' || c.tier === 'instant') return null
  return asked ?? (c.tier === 'documents' ? c.numberType : 'local')
}

async function requirementsData(
  tx: Tx,
  carrier: Carrier,
  country: string,
  askedType?: CoverageNumberType,
): Promise<NumberRequirementsData & { requirements: CarrierRequirement[] }> {
  const coverage = coverageOf(country)
  const numberType = numberTypeFor(country, askedType) ?? askedType ?? 'local'
  // The asked type's own prices (the phone step's number choice lists every type, LIN-958); its upfront price is not
  // in the data for another type: the monthly one stands in.
  const other = coverage.tier === 'foreign' ? undefined : coverage.others?.find(o => o.numberType === numberType)
  const prices =
    coverage.tier === 'foreign'
      ? null
      : other && coverage.numberType !== numberType
        ? { monthlyCents: other.monthlyCents, upfrontCents: other.monthlyCents }
        : coverage
  const base = {
    country,
    numberType,
    fields: [] as RequirementField[],
    profile: [] as ProfileField[],
    addressScope: null,
    byArea: false,
    monthlyCents: prices?.monthlyCents ?? null,
    upfrontCents: prices?.upfrontCents ?? null,
    requirements: [] as CarrierRequirement[],
    inStock: false,
  }
  if (!numberTypeFor(country, askedType)) return { ...base, available: false, unavailable: 'country' }
  const regulatory = carrier.provider.regulatory
  if (!regulatory) return { ...base, available: false, unavailable: 'carrier' }
  const setting = await numbersWithDocuments(tx, await installProviderName(tx))
  const off = carrier.account === 'install' && !setting.on
  const key = `${carrier.provider.name}:${carrier.account}:${country}:${numberType}`
  const requirements = await atCarrier('requirements', () =>
    cached(`req:${key}`, () => regulatory.requirements(country, numberType as RegulatedNumberType)),
  )
  const localities =
    numberType === 'local'
      ? await atCarrier('localities', () =>
          cached(`loc:${key}`, () => regulatory.localities(country, numberType as RegulatedNumberType)),
        )
      : []
  const fields = fieldsOf(requirements)
  const unsupported = fields.some(f => 'unsupported' in f.source)
  // Live, never cached: places with numbers in stock, else one free number of a national type.
  const inStock =
    numberType === 'local'
      ? localities.length > 0
      : (
          await atCarrier('searching numbers', () =>
            regulatory.availableNumbers({ country, type: numberType, limit: 1 }),
          )
        ).length > 0
  const profile = [...new Set(fields.map(f => profileFieldOf(f.source)).filter((f): f is ProfileField => !!f))]
  return {
    ...base,
    requirements,
    fields,
    profile,
    addressScope: addressScopeOfFields(fields),
    byArea: localities.length > 0,
    inStock,
    available: !off && !unsupported,
    unavailable: off ? 'off' : unsupported ? 'unsupported' : null,
  }
}

async function localitiesOf(carrier: Carrier, country: string, numberType: CoverageNumberType): Promise<string[]> {
  const regulatory = carrier.provider.regulatory
  if (!regulatory || numberType !== 'local') return []
  const key = `${carrier.provider.name}:${carrier.account}:${country}:${numberType}`
  return atCarrier('localities', () => cached(`loc:${key}`, () => regulatory.localities(country, numberType)))
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** The carrier's places matching a query: starts-with first, then contains. */
export function searchLocalities(all: readonly string[], query: string, limit: number): string[] {
  const q = plain(query)
  if (!q) return all.slice(0, limit)
  const starts = all.filter(l => plain(l).startsWith(q))
  const contains = all.filter(l => !plain(l).startsWith(q) && plain(l).includes(q))
  return [...starts, ...contains].slice(0, limit)
}

// --- Profile and documents --------------------------------------------------------------------------------------

function workspaceOf(actor: { workspaceId?: string | null }): string {
  if (!actor.workspaceId) throw Reject.t('server.api.noWorkspace')
  return actor.workspaceId
}

/** A server admin signed in as someone else sees no ID documents or personal details of the business. */
function refuseImpersonation(actor: Actor) {
  if (actor.impersonation) throw Forbidden.t('server.api.numberRequest.notWhileImpersonating')
}

async function profileOf(tx: Db, workspaceId: string): Promise<RegulatoryProfile | null> {
  const [row] = await tx.select().from(regulatory_profiles).where(eq(regulatory_profiles.workspace_id, workspaceId))
  if (!row) return null
  return {
    legal_name: row.legal_name,
    ...(row.registration_number ? { registration_number: row.registration_number } : {}),
    ...(row.tax_id ? { tax_id: row.tax_id } : {}),
    ...(row.website ? { website: row.website } : {}),
    ...(row.use_case ? { use_case: row.use_case } : {}),
    address: row.address,
    contact: row.contact,
    values: row.values ?? {},
  }
}

/** The workspace's documents by name, newest first; never their contents. */
async function documentsOf(tx: Db, workspaceId: string): Promise<RegulatoryDocumentSummary[]> {
  return tx
    .select({
      id: regulatory_documents.id,
      requirementId: regulatory_documents.requirement_id,
      filename: regulatory_documents.filename,
      contentType: regulatory_documents.content_type,
      size: regulatory_documents.size,
      createdAt: regulatory_documents.created_at,
    })
    .from(regulatory_documents)
    .where(eq(regulatory_documents.workspace_id, workspaceId))
    .orderBy(desc(regulatory_documents.created_at), desc(regulatory_documents.id))
}

/** Other workspaces on the workspace's bill where the person is an owner or admin: their profile may be copied. */
async function copySources(tx: Db, workspaceId: string, actor: Actor): Promise<{ id: string; name: string }[]> {
  // Only a person signed in: a key (API, personal, setup, OAuth) acts in its own workspace and must not read or copy
  // another one's profile and documents (security review of #2160).
  if (
    !actor.sessionId ||
    actor.apiKeyId ||
    actor.personalKeyId ||
    actor.setupKeyId ||
    actor.oauthKey ||
    actor.impersonation
  )
    return []
  const [own] = await tx
    .select({ bill: organization.billingAccountId })
    .from(organization)
    .where(eq(organization.id, workspaceId))
  if (!own?.bill) return []
  return tx
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .innerJoin(member, eq(member.organizationId, organization.id))
    .innerJoin(regulatory_profiles, eq(regulatory_profiles.workspace_id, organization.id))
    .where(
      and(
        eq(organization.billingAccountId, own.bill),
        ne(organization.id, workspaceId),
        eq(member.userId, actor.actorId),
        inArray(member.role, ['owner', 'admin']),
      ),
    )
    .orderBy(organization.name)
}

/** The file's first bytes say what it is: a file named .pdf that is not a PDF is refused. */
function looksLike(contentType: string, bytes: Buffer): boolean {
  if (contentType === 'application/pdf') return bytes.subarray(0, 5).toString('latin1') === '%PDF-'
  if (contentType === 'image/png')
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (contentType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  return false
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function saveProfile(tx: Tx, workspaceId: string, input: RegulatoryProfile, actorId: string, now: string) {
  const set = {
    legal_name: input.legal_name,
    registration_number: input.registration_number || null,
    tax_id: input.tax_id || null,
    website: input.website || null,
    use_case: input.use_case || null,
    address: input.address,
    contact: input.contact,
    values: Object.fromEntries(Object.entries(input.values ?? {}).filter(([, v]) => v.trim())),
    updated_at: now,
    updated_by: actorId,
  }
  await tx
    .insert(regulatory_profiles)
    .values({ workspace_id: workspaceId, ...set })
    .onConflictDoUpdate({ target: regulatory_profiles.workspace_id, set })
}

/**
 * What the workspace already knows about the business, so the form asks only for the rest: its name, the owner as the
 * contact, the business's name and tax ID from Checkout (Stripe), the website, phone number and address
 * (addressFromLine; Checkout's billing address only without one) of its assistant's business profile, and what the
 * number is for (in English, for the carrier). Stripe not answering leaves its
 * parts out (logged); nothing here is stored until the business saves or orders.
 */
export async function suggestedProfile(tx: Db, workspaceId: string): Promise<RegulatoryDraft> {
  const [workspace] = await tx
    .select({ name: organization.name, bill: organization.billingAccountId })
    .from(organization)
    .where(eq(organization.id, workspaceId))
  if (!workspace) return {}
  const [owner] = await tx
    .select({ name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, workspaceId), eq(member.role, 'owner')))
    .orderBy(member.createdAt)
    .limit(1)
  const [assistant] = await tx
    .select({ profile: assistants.business_profile })
    .from(assistants)
    .where(eq(assistants.workspace_id, workspaceId))
    .orderBy(assistants.created_at)
    .limit(1)
  const [settings] = await tx
    .select({ country: workspace_settings.country })
    .from(workspace_settings)
    .where(eq(workspace_settings.workspace_id, workspaceId))
  const business = workspace.bill ? await checkoutBusiness(tx, workspace.bill) : null
  const name = business?.name || workspace.name
  const [first, ...rest] = (owner?.name ?? '').trim().split(/\s+/)
  const phone = assistant?.profile.phone?.replace(/[\s()-]/g, '')
  const website = assistant?.profile.website?.trim()
  const stepOne = {
    ...addressFromLine(assistant?.profile.address),
    ...(settings?.country ? { country: settings.country } : {}),
  }
  return {
    legal_name: name,
    ...(business?.taxId ? { tax_id: business.taxId } : {}),
    ...(website && /^https?:\/\//.test(website) ? { website } : {}),
    // The carrier reads English, and the business's current name: not the About text, which is in the language the
    // assistant speaks and may still name the business as Google listed it (staging run 2026-12-05).
    // i18n-ignore: handed to the carrier as the business's use case (its language is English), never shown as UI
    use_case: `Inbound calls from customers of ${name}, answered by the business's AI phone assistant; the number is used only by ${name}.`,
    // The business's own address first: the one line of onboarding's first step (from its Google listing or typed),
    // split into the form's fields. The billing address of Checkout only when step 1 has none: a card's address is
    // often the owner's home or an accountant's office, not where the business is (staging run 2026-12-05, LIN-1017).
    address: stepOne.street ? stepOne : (business?.address ?? stepOne),
    contact: {
      ...(first && rest.length ? { first_name: first, last_name: rest.join(' ') } : {}),
      ...(owner?.email ? { email: owner.email } : {}),
      ...(phone && /^\+[1-9]\d{6,14}$/.test(phone) ? { phone } : {}),
    },
    values: {},
  }
}

/** The business from the bill's Stripe customer; null without one, with billing off, or when Stripe did not answer. */
async function checkoutBusiness(tx: Db, billId: string) {
  const [bill] = await tx
    .select({ customer: billing_accounts.stripe_customer_id })
    .from(billing_accounts)
    .where(eq(billing_accounts.id, billId))
  if (!bill?.customer) return null
  try {
    const provider = await billingProvider(tx as Tx)
    return (await provider.customerBusiness?.(bill.customer)) ?? null
  } catch (e) {
    console.warn(
      `number request: the business of bill ${billId} could not be read: ${e instanceof Error ? e.message : e}`,
    )
    return null
  }
}

/** The saved profile over the suggestion. */
async function draftOf(tx: Db, workspaceId: string): Promise<RegulatoryDraft> {
  return mergeDraft(await suggestedProfile(tx, workspaceId), await profileOf(tx, workspaceId))
}

// --- Groups and requests ----------------------------------------------------------------------------------------

type GroupRow = typeof number_requirement_groups.$inferSelect
type RequestRow = typeof number_requests.$inferSelect

export const groupSummaryOf = (row: GroupRow): NumberGroupSummary => ({
  id: row.id,
  country: row.country,
  numberType: row.number_type,
  locality: row.locality || null,
  status: row.status,
  reason: row.reason,
  declined: row.declined ?? [],
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  decidedAt: row.decided_at,
})

export const requestSummaryOf = (row: RequestRow): NumberRequestSummary => ({
  id: row.id,
  groupId: row.group_id,
  country: row.country,
  numberType: row.number_type,
  locality: row.locality,
  status: row.status,
  reason: row.reason,
  e164: row.e164,
  phoneNumberId: row.phone_number_id,
  monthlyCents: row.monthly_cents,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const isOpen = (status: NumberRequestStatus) => OPEN_NUMBER_REQUEST_STATUSES.includes(status)
/** Read again from the carrier: the open ones and `needs_operator` (a refresh sets it up once what stopped it is fixed). */
const REFRESHABLE: readonly NumberRequestStatus[] = [...OPEN_NUMBER_REQUEST_STATUSES, 'needs_operator']
const isRefreshable = (status: NumberRequestStatus) => REFRESHABLE.includes(status)

/** The carrier's group status as ours. */
function groupStatusOf(group: KycGroup): GroupRow['status'] {
  if (group.status === 'approved') return 'approved'
  if (group.status === 'declined') return 'declined'
  if (group.status === 'expired') return 'expired'
  return 'pending_review'
}

/**
 * The values of the carrier's requirements, from the profile and documents; uploads the documents and the address.
 * `snapshot`: what was handed in, by requirement id (a value, `document:<id>` or `address`), never a document's content.
 */
async function requirementValues(
  tx: Tx,
  provider: TelephonyProvider,
  workspaceId: string,
  reference: string,
  fields: readonly RequirementField[],
  profile: RegulatoryDraft,
  extra: { letter?: Uint8Array; forecast: string },
) {
  const regulatory = provider.regulatory!
  const documents = await tx
    .select()
    .from(regulatory_documents)
    .where(eq(regulatory_documents.workspace_id, workspaceId))
    .orderBy(desc(regulatory_documents.created_at), desc(regulatory_documents.id))
  // Only what the fields need is read: missingRequirements made sure it is there.
  const c = { first_name: '', last_name: '', email: '', phone: '', ...profile.contact }
  const a = { street: '', city: '', postal_code: '', country: '', ...profile.address }
  const legalName = profile.legal_name ?? ''
  const values: { requirementId: string; value: string }[] = []
  const snapshot: Record<string, string> = {}
  let addressRef: string | undefined
  for (const field of fields) {
    const s = field.source
    let value: string | undefined
    if ('address' in s) {
      addressRef ??= await atCarrier('address', () =>
        regulatory.createAddress({
          businessName: legalName,
          firstName: c.first_name,
          lastName: c.last_name,
          street: a.street,
          extendedAddress: a.extended,
          locality: a.city,
          administrativeArea: a.region,
          postalCode: a.postal_code,
          countryCode: a.country,
          phoneNumber: c.phone || undefined,
          customerReference: reference,
        }),
      )
      value = addressRef
      snapshot[field.id] = 'address'
    } else if ('loi' in s) {
      // This order's own signed letter: uploaded for it, never kept or reused.
      const letter = extra.letter
      if (letter)
        value = await atCarrier('letter', () =>
          regulatory.uploadDocument({
            filename: 'letter-of-intent.pdf',
            contentType: 'application/pdf',
            content: Buffer.from(letter),
            customerReference: reference,
          }),
        )
      if (value) snapshot[field.id] = 'letter_of_intent'
    } else if ('document' in s) {
      // The newest document for this requirement (documents are sorted newest first).
      const document = documents.find(d => d.requirement_id === field.id)
      if (document) {
        const content = Buffer.from(decryptSecret(document.content_encrypted, documentSlot(document.id)), 'base64')
        value = await atCarrier('document', () =>
          regulatory.uploadDocument({
            filename: document.filename,
            contentType: document.content_type,
            content,
            customerReference: reference,
          }),
        )
        snapshot[field.id] = `document:${document.id}`
      }
    } else {
      if ('contact' in s) {
        const name = `${c.first_name} ${c.last_name}`
        value =
          s.contact === 'email'
            ? c.email
            : s.contact === 'phone'
              ? c.phone
              : s.contact === 'name'
                ? name
                : // i18n-ignore: the carrier's own format for its contact requirement (its example), not UI
                  `Contact: ${name} | Business: ${legalName} | Phone: ${c.phone} | Email: ${c.email}`
      } else if ('forecast' in s) value = profile.values?.[field.id]?.trim() || extra.forecast
      else if ('profile' in s) value = profile[s.profile]
      else if ('text' in s) value = profile.values?.[field.id]
      if (value) snapshot[field.id] = value
    }
    if (value) values.push({ requirementId: field.id, value })
  }
  return { values, snapshot }
}

/** A free number: one no workspace has set up and no open request is waiting for. */
async function freeNumber(
  tx: Tx,
  provider: TelephonyProvider,
  country: string,
  type: CoverageNumberType,
  locality: string | undefined,
) {
  const found = await atCarrier('searching numbers', () =>
    provider.regulatory!.availableNumbers({ country, type, locality, limit: 5 }),
  )
  if (!found.length) return undefined
  const taken = await tx
    .select({ e164: phone_numbers.e164 })
    .from(phone_numbers)
    .where(inArray(phone_numbers.e164, found))
  const waiting = await tx
    .select({ e164: number_requests.e164 })
    .from(number_requests)
    .where(and(inArray(number_requests.e164, found), inArray(number_requests.status, [...REFRESHABLE])))
  const used = new Set([...taken, ...waiting].map(r => r.e164))
  return found.find(e164 => !used.has(e164))
}

/**
 * Whether the carrier still offers `e164` for the country, type and area: the number a letter names must be one the
 * carrier offered there (numberRequest.letterOfIntent), never one the caller picked outside the reviewed area.
 */
async function offered(
  provider: TelephonyProvider,
  country: string,
  type: CoverageNumberType,
  locality: string | undefined,
  e164: string,
): Promise<boolean> {
  const found = await atCarrier('searching numbers', () =>
    provider.regulatory!.availableNumbers({ country, type, locality, limit: 50 }),
  )
  return found.includes(e164)
}

/** The number, unless a workspace has it set up or an open request waits for it. */
async function stillFree(tx: Tx, e164: string): Promise<string | undefined> {
  const [taken] = await tx.select({ id: phone_numbers.id }).from(phone_numbers).where(eq(phone_numbers.e164, e164))
  const [waiting] = await tx
    .select({ id: number_requests.id })
    .from(number_requests)
    .where(and(eq(number_requests.e164, e164), inArray(number_requests.status, [...REFRESHABLE])))
  return taken || waiting ? undefined : e164
}

/** The carrier a request's number is in: the account it was made in, never another. */
async function carrierOf(
  tx: Db,
  row: { carrier_account: CarrierAccount; workspace_id: string; provider: string },
  override?: TelephonyProvider,
): Promise<TelephonyProvider | null> {
  if (override) return override.name === row.provider ? override : null
  const provider =
    row.carrier_account === 'install'
      ? await telephonyProvider(tx as Tx)
      : await telephonyForWorkspace(tx as Tx, row.workspace_id).then(r =>
          r.account === 'workspace' ? r.provider : null,
        )
  return provider?.name === row.provider ? provider : null
}

/** `activated`: the number was set up just now, in this carrier account (work to do once it commits: afterActivation). */
type Refreshed = { row: RequestRow; activated: CarrierAccount | null }

/** After a number was set up and that committed: LiveKit's inbound trunk takes calls to it; the install's profiles may widen. */
export async function afterActivation(account: CarrierAccount | null) {
  if (!account) return
  if (account === 'install') await syncInstallDestinations().catch(() => {})
  await requestInboundTrunkSync()
}

async function updateRequest(tx: Tx, id: string, set: Partial<RequestRow>): Promise<RequestRow> {
  const [row] = await tx.update(number_requests).set(set).where(eq(number_requests.id, id)).returning()
  return row!
}

/**
 * Parks an approved request the app cannot set up: the number is on the carrier account (paid) but routed nowhere.
 * Not open any more; the ALERT tells the operator to set it up or release it. A refresh tries again.
 */
async function park(tx: Tx, request: RequestRow, now: string, reason: string, e164: string, error?: string) {
  console.error(
    `ALERT number request ${request.id} (workspace ${request.workspace_id}, ${request.carrier_account} carrier account): ${e164} was approved but is not set up (${reason}${error ? `: ${error}` : ''}); set it up or release it at the carrier`,
  )
  const row = await updateRequest(tx, request.id, {
    status: 'needs_operator',
    reason,
    ...(e164 ? { e164 } : {}),
    decided_at: request.decided_at ?? now,
    updated_at: now,
    checked_at: now,
  })
  return { row, activated: null }
}

/** Sets an approved number up: routed to the assistant and stored like a bought number. What stops it parks the request. */
async function activate(
  tx: Tx,
  request: RequestRow,
  provider: TelephonyProvider,
  number: OwnedNumber,
  now: string,
): Promise<Refreshed> {
  const [existing] = await tx.select().from(phone_numbers).where(eq(phone_numbers.e164, number.e164))
  if (existing) {
    if (existing.workspace_id !== request.workspace_id) return park(tx, request, now, 'number_in_use', number.e164)
    const row = await updateRequest(tx, request.id, {
      status: 'active',
      phone_number_id: existing.id,
      reason: null,
      updated_at: now,
      checked_at: now,
    })
    return { row, activated: null }
  }
  const [workspace] = await tx
    .select({ disabledAt: organization.disabledAt })
    .from(organization)
    .where(eq(organization.id, request.workspace_id))
  if (!workspace || workspace.disabledAt) return park(tx, request, now, 'workspace_disabled', number.e164)
  if (request.carrier_account === 'install' && (await billOfWorkspaceForNumbers(tx, request.workspace_id))?.blocked)
    return park(tx, request, now, 'bill_inactive', number.e164)
  const sipEndpoint = process.env.LIVEKIT_SIP_ENDPOINT ?? ''
  if (provider.name !== 'dev' && !sipEndpoint) return park(tx, request, now, 'setup_not_configured', number.e164)
  try {
    await provider.routeToSip(number, sipEndpoint, { secure: sipTlsFromEnv() })
  } catch (e) {
    return park(tx, request, now, 'routing_failed', number.e164, e instanceof Error ? e.message : String(e))
  }
  const assistant = await assistantIn(tx, request.workspace_id, request.assistant_id).catch(() => null)
  const prices = boughtNumberPrices(request.country, request.number_type)
  const [phone] = await tx
    .insert(phone_numbers)
    .values({
      id: newId('pn'),
      workspace_id: request.workspace_id,
      e164: number.e164,
      provider: provider.name,
      provider_ref: number.providerRef,
      carrier_account: request.carrier_account,
      assistant_id: assistant?.id ?? null,
      mode: 'new',
      purchased: true,
      // The carrier prices of the request's own number type, kept like a bought number's (LIN-958).
      monthly_cents: prices.monthlyCents,
      inbound_millicents_per_min: prices.inboundMilliCentsPerMin,
      verified_at: now,
      created_at: now,
    })
    .returning()
  if (request.carrier_account === 'install') await payBoughtNumberMonth(tx, request.workspace_id, phone!.id, now)
  await recordSetupEvent(tx, request.workspace_id, 'number_connected', now)
  await applyCountryDefaults(tx, request.workspace_id)
  await switchOffLoopingTransfers(tx, request.workspace_id, [number.e164])
  const row = await updateRequest(tx, request.id, {
    status: 'active',
    reason: null,
    e164: number.e164,
    phone_number_id: phone!.id,
    decided_at: request.decided_at ?? now,
    updated_at: now,
    checked_at: now,
  })
  return { row, activated: request.carrier_account }
}

/** Reads the group from the carrier and writes its status; the row as it is now. */
async function refreshGroup(tx: Tx, group: GroupRow, provider: TelephonyProvider, now: string): Promise<GroupRow> {
  if (!group.carrier_ref || group.status !== 'pending_review') return group
  const read = await provider.regulatory!.getRequirementGroup(group.carrier_ref)
  const status = groupStatusOf(read)
  const decided = status !== 'pending_review'
  const [row] = await tx
    .update(number_requirement_groups)
    .set({
      status,
      reason: decided && status !== 'approved' ? (read.reason ?? null) : null,
      declined: (read.declined ?? []).map(d => d.requirementId).filter(Boolean),
      checked_at: now,
      ...(status !== group.status ? { updated_at: now } : {}),
      ...(decided ? { decided_at: group.decided_at ?? now } : {}),
    })
    .where(eq(number_requirement_groups.id, group.id))
    .returning()
  return row!
}

/**
 * Where a request stands, given its order as the carrier has it now: the order first (it completes only once the
 * group is approved), then the group (a declined group fails the order, which is cancelled). Completed: set up.
 */
async function settle(
  tx: Tx,
  request: RequestRow,
  group: GroupRow | undefined,
  provider: TelephonyProvider,
  order: NumberOrder,
  now: string,
): Promise<Refreshed> {
  const regulatory = provider.regulatory!
  const reject = async (reason: string) => ({
    row: await updateRequest(tx, request.id, {
      status: 'rejected',
      reason,
      decided_at: now,
      updated_at: now,
      checked_at: now,
    }),
    activated: null,
  })
  if (order.status === 'success') {
    const e164 = order.e164 || request.e164 || ''
    const number = order.number ?? (await provider.findNumber(e164))
    if (!number) return park(tx, request, now, 'not_on_account', e164, `order ${order.ref}`)
    return activate(tx, { ...request, decided_at: request.decided_at ?? now }, provider, number, now)
  }
  if (order.status === 'failure' || order.status === 'cancelled')
    return reject(order.reason ?? group?.reason ?? `order_${order.status}`)
  if (group && (group.status === 'declined' || group.status === 'expired') && request.order_ref) {
    // The order would wait for ever: cancelled, so no number lands on the account later.
    const after = await regulatory.cancelNumberOrder(request.order_ref).catch(e => {
      console.error(
        `ALERT number request ${request.id}: cancelling order ${request.order_ref} failed: ${e instanceof Error ? e.message : e}`,
      )
      return null
    })
    // Completed before the cancel reached it: set up after all.
    if (after?.status === 'success') return settle(tx, request, group, provider, after, now)
    // Not cancelled: stays open, so the next refresh tries again.
    if (after) return reject(group.reason ?? `requirements_${group.status}`)
  }
  const row = await updateRequest(tx, request.id, { status: 'pending_review', updated_at: now, checked_at: now })
  return { row, activated: null }
}

/** Where a request stands at the carrier now, written to the request (its group first); set up once approved. */
export async function refreshRequest(
  tx: Tx,
  request: RequestRow,
  provider: TelephonyProvider,
  now: string,
): Promise<Refreshed> {
  if (!isRefreshable(request.status) || !request.order_ref || !provider.regulatory)
    return { row: request, activated: null }
  let [group] = await tx
    .select()
    .from(number_requirement_groups)
    .where(eq(number_requirement_groups.id, request.group_id))
    .for('update')
  if (group) group = await refreshGroup(tx, group, provider, now)
  const result = await settle(
    tx,
    request,
    group,
    provider,
    await provider.regulatory.getNumberOrder(request.order_ref),
    now,
  )
  // Live, not approved or parked: the email (or the operator's alert) is queued with this transaction.
  await notifyNumberRequestChange(tx, result.row, request.status)
  return result
}

/**
 * The workspace's open checks and requests, read again from the carrier (numberRequest.refresh, the job, the app
 * opening the page). A carrier that fails for one request leaves it as it was (logged); the others go on.
 */
async function refreshWorkspace(
  tx: Tx,
  workspaceId: string,
  now: string,
  telephony?: TelephonyProvider,
): Promise<CarrierAccount | null> {
  let activated: CarrierAccount | null = null
  const requests = await tx
    .select()
    .from(number_requests)
    .where(and(eq(number_requests.workspace_id, workspaceId), inArray(number_requests.status, [...REFRESHABLE])))
    .for('update')
  const refreshed = new Set<string>()
  for (const request of requests) {
    const provider = await carrierOf(tx, request, telephony).catch(() => null)
    if (!provider?.regulatory) continue
    try {
      activated = (await refreshRequest(tx, request, provider, now)).activated ?? activated
      refreshed.add(request.group_id)
    } catch (e) {
      console.warn(`number request ${request.id}: refresh failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // A group under review whose request is gone (cancelled) is still followed, so "Business verification" is right.
  const groups = await tx
    .select()
    .from(number_requirement_groups)
    .where(
      and(
        eq(number_requirement_groups.workspace_id, workspaceId),
        eq(number_requirement_groups.status, 'pending_review'),
      ),
    )
    .for('update')
  for (const group of groups.filter(g => !refreshed.has(g.id))) {
    const provider = await carrierOf(tx, { ...group, workspace_id: workspaceId }, telephony).catch(() => null)
    if (!provider?.regulatory) continue
    await refreshGroup(tx, group, provider, now).catch(e =>
      console.warn(`number group ${group.id}: refresh failed: ${e instanceof Error ? e.message : String(e)}`),
    )
  }
  return activated
}

/** Every workspace with an open check or request, refreshed one by one (the job every 15 minutes). */
export async function refreshOpenRequests(now = new Date().toISOString()): Promise<{ workspaces: number }> {
  const rows = await db
    .selectDistinct({ workspaceId: number_requests.workspace_id })
    .from(number_requests)
    .where(inArray(number_requests.status, [...REFRESHABLE]))
  const groups = await db
    .selectDistinct({ workspaceId: number_requirement_groups.workspace_id })
    .from(number_requirement_groups)
    .where(eq(number_requirement_groups.status, 'pending_review'))
  // A platform group (no workspace) is not followed here.
  const workspaces = [...new Set([...rows, ...groups].map(r => r.workspaceId))].filter((id): id is string => !!id)
  for (const workspaceId of workspaces) {
    let activated: CarrierAccount | null = null
    try {
      await db.transaction(async tx => {
        if (!(await tryLockWorkspaceCarrier(tx, workspaceId))) return
        activated = await refreshWorkspace(tx, workspaceId, now)
      })
      await afterActivation(activated)
    } catch (e) {
      console.warn(`number requests of ${workspaceId}: refresh failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { workspaces: workspaces.length }
}

async function listOf(tx: Db, workspaceId: string): Promise<NumberRequestListData> {
  const groups = await tx
    .select()
    .from(number_requirement_groups)
    .where(eq(number_requirement_groups.workspace_id, workspaceId))
    .orderBy(desc(number_requirement_groups.created_at), desc(number_requirement_groups.id))
  const requests = await tx
    .select()
    .from(number_requests)
    .where(eq(number_requests.workspace_id, workspaceId))
    .orderBy(desc(number_requests.created_at), desc(number_requests.id))
  return { groups: groups.map(groupSummaryOf), requests: requests.map(requestSummaryOf) }
}

// --- Handlers ---------------------------------------------------------------------------------------------------

type CreateInput = {
  country: string
  numberType?: CoverageNumberType
  locality?: string
  assistantId?: string
  e164?: string
  letter?: LetterSignature
}

/** The expected traffic the carrier asks for, from the plan: twice the included minutes, inbound only. */
async function trafficForecast(tx: Db): Promise<string> {
  const minutes = Math.max(100, Math.round(((await billingRules(tx as Tx)).includedStandardSeconds / 60) * 2))
  // i18n-ignore: handed to the carrier as the business's forecast (its language is English), never shown as UI
  return `Inbound calls only, approx. ${minutes} minutes per month`
}

/** Where the carrier asks for a letter of intent: then every order brings its own, and the group is sent anew. */
const needsLetter = (fields: readonly RequirementField[]) => fields.some(f => 'loi' in f.source)

export const numberRequestHandlers: Record<string, Handler> = {
  'numbersWithDocuments.get': async ({ tx }) => ({
    rows: {},
    data: await numbersWithDocuments(tx, await installProviderName(tx)),
  }),

  /** Server admin › System. Audited (audit.ts). */
  'numbersWithDocuments.set': async ({ tx, actor, now }, input: { on: boolean }) => {
    const value = JSON.stringify({ on: input.on })
    await tx
      .insert(instance_settings)
      .values({ key: NUMBERS_WITH_DOCUMENTS_KEY, value, updated_at: now, updated_by: actor.actorId })
      .onConflictDoUpdate({
        target: instance_settings.key,
        set: { value, updated_at: now, updated_by: actor.actorId },
      })
    return { rows: {}, data: await numbersWithDocuments(tx, await installProviderName(tx)) }
  },

  'numberRequest.requirements': async (
    { tx, actor, telephony },
    input: { country: string; numberType?: CoverageNumberType },
  ) => {
    const workspaceId = workspaceOf(actor)
    const carrier = await carrierFor(tx, workspaceId, telephony)
    const { requirements: _, ...data } = await requirementsData(tx, carrier, input.country, input.numberType)
    return { rows: {}, data }
  },

  'numberRequest.areas': async (
    { tx, actor, telephony },
    input: { country: string; numberType?: CoverageNumberType; query: string; limit: number },
  ) => {
    const workspaceId = workspaceOf(actor)
    const numberType = numberTypeFor(input.country, input.numberType)
    if (!numberType) return { rows: {}, data: { country: input.country, areas: [] } }
    const carrier = await carrierFor(tx, workspaceId, telephony)
    const all = await localitiesOf(carrier, input.country, numberType)
    return { rows: {}, data: { country: input.country, areas: searchLocalities(all, input.query, input.limit) } }
  },

  'numberRequest.getProfile': async ({ tx, actor }) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    const data: RegulatoryProfileData = {
      profile: await profileOf(tx, workspaceId),
      suggested: await draftOf(tx, workspaceId),
      documents: await documentsOf(tx, workspaceId),
      copyFrom: await copySources(tx, workspaceId, actor),
    }
    return { rows: {}, data }
  },

  'numberRequest.saveProfile': async ({ tx, actor, now }, input: RegulatoryProfile) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    await saveProfile(tx, workspaceId, input, actor.actorId, now)
    return { rows: {}, data: { profile: await profileOf(tx, workspaceId) } }
  },

  /**
   * A partner's client workspaces are each their own business, so nothing is shared by itself: the person copies
   * another workspace's profile and documents, only from a workspace on the same bill where they are owner or admin.
   */
  'numberRequest.copyProfile': async ({ tx, actor, now }, input: { fromWorkspaceId: string }) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    const allowed = await copySources(tx, workspaceId, actor)
    if (!allowed.some(w => w.id === input.fromWorkspaceId)) throw Reject.t('server.api.numberRequest.copyNotAllowed')
    const profile = await profileOf(tx, input.fromWorkspaceId)
    if (!profile) throw Reject.t('server.api.numberRequest.copyNotAllowed')
    await saveProfile(tx, workspaceId, profile, actor.actorId, now)
    // The same lock as uploadDocument: the per-workspace limit holds with copies and uploads at once.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`regulatory_documents:${workspaceId}`}))`)
    const theirs = await tx
      .select()
      .from(regulatory_documents)
      .where(eq(regulatory_documents.workspace_id, input.fromWorkspaceId))
    const ours = await tx
      .select({ sha256: regulatory_documents.sha256, requirementId: regulatory_documents.requirement_id })
      .from(regulatory_documents)
      .where(eq(regulatory_documents.workspace_id, workspaceId))
    let copied = 0
    for (const d of theirs) {
      if (ours.some(o => o.sha256 === d.sha256 && o.requirementId === d.requirement_id)) continue
      if (ours.length + copied >= REGULATORY_DOCUMENTS_PER_WORKSPACE) break
      const id = newId('rdoc')
      // Re-encrypted under the new row's slot: a ciphertext never moves between rows.
      const content = decryptSecret(d.content_encrypted, documentSlot(d.id))
      await tx.insert(regulatory_documents).values({
        id,
        workspace_id: workspaceId,
        requirement_id: d.requirement_id,
        filename: d.filename,
        content_type: d.content_type,
        size: d.size,
        sha256: d.sha256,
        content_encrypted: encryptSecret(content, documentSlot(id)),
        created_at: now,
        created_by: actor.actorId,
      })
      copied++
    }
    return { rows: {}, data: { copied } }
  },

  'numberRequest.uploadDocument': async (
    { tx, actor, now },
    input: { requirementId: string; filename: string; contentType: string; content: string },
  ) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    const bytes = Buffer.from(input.content, 'base64')
    if (bytes.byteLength > REGULATORY_DOCUMENT_MAX_BYTES) throw Reject.t('server.api.numberRequest.document.tooLarge')
    if (!looksLike(input.contentType, bytes)) throw Reject.t('server.api.numberRequest.document.wrongType')
    const hash = sha256(bytes)
    // One upload at a time per workspace, so parallel ones cannot all pass the count below.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`regulatory_documents:${workspaceId}`}))`)
    const existing = await tx
      .select({
        id: regulatory_documents.id,
        requirementId: regulatory_documents.requirement_id,
        sha256: regulatory_documents.sha256,
      })
      .from(regulatory_documents)
      .where(eq(regulatory_documents.workspace_id, workspaceId))
    const same = existing.find(d => d.sha256 === hash && d.requirementId === input.requirementId)
    if (same) return { rows: {}, data: { documentId: same.id } }
    // A new file for a requirement replaces the one kept for it: only the newest goes to the carrier.
    const replaced = existing.filter(d => d.requirementId === input.requirementId).map(d => d.id)
    if (existing.length - replaced.length >= REGULATORY_DOCUMENTS_PER_WORKSPACE)
      throw Reject.t('server.api.numberRequest.document.tooMany', { count: REGULATORY_DOCUMENTS_PER_WORKSPACE })
    if (replaced.length) await tx.delete(regulatory_documents).where(inArray(regulatory_documents.id, replaced))
    const id = newId('rdoc')
    await tx.insert(regulatory_documents).values({
      id,
      workspace_id: workspaceId,
      requirement_id: input.requirementId,
      filename: input.filename,
      content_type: input.contentType,
      size: bytes.byteLength,
      sha256: hash,
      content_encrypted: encryptSecret(bytes.toString('base64'), documentSlot(id)),
      created_at: now,
      created_by: actor.actorId,
    })
    return { rows: {}, data: { documentId: id } }
  },

  'numberRequest.deleteDocument': async ({ tx, actor }, input: { documentId: string }) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    const deleted = await tx
      .delete(regulatory_documents)
      .where(and(eq(regulatory_documents.id, input.documentId), eq(regulatory_documents.workspace_id, workspaceId)))
      .returning({ id: regulatory_documents.id })
    if (!deleted.length) throw Reject.t('server.api.numberRequest.document.notFound')
    return { rows: {}, data: { documentId: input.documentId } }
  },

  'numberRequest.create': async ({ tx, actor, now, telephony, onRollback, onCommit }, input: CreateInput) => {
    const workspaceId = workspaceOf(actor)
    const country = input.country
    if (actor.workspaceDisabled) throw Reject.t('server.api.workspaceDisabled')
    // No number before Checkout, like a number bought at once.
    await refusePendingPayment(tx, workspaceId)
    if (!(await tryLockWorkspaceCarrier(tx, workspaceId))) throw Reject.t('server.api.numberRequest.busy')
    const carrier = await carrierFor(tx, workspaceId, telephony)
    const { provider, account } = carrier
    const form = await requirementsData(tx, carrier, country, input.numberType)
    if (form.unavailable === 'country')
      throw Reject.t('server.api.numberRequest.countryClosed', { country }, NUMBER_REQUEST_CODES.country)
    if (form.unavailable === 'carrier' || !provider.regulatory)
      throw Reject.t('server.api.numberRequest.carrierNoDocuments', undefined, NUMBER_REQUEST_CODES.carrier)
    if (form.unavailable === 'off')
      throw Reject.t('server.api.numberRequest.countryClosed', { country }, NUMBER_REQUEST_CODES.off)
    if (form.unavailable === 'unsupported') {
      console.error(
        `ALERT number request for workspace ${workspaceId}: the carrier's requirements for ${country} ${form.numberType} numbers include a step the business takes at the carrier itself (${form.fields
          .filter(f => 'unsupported' in f.source)
          .map(f => f.name)
          .join('; ')}); Linedesk cannot hand it in`,
      )
      throw Reject.t('server.api.numberRequest.unsupportedRequirement', undefined, NUMBER_REQUEST_CODES.unsupported)
    }
    const numberType = form.numberType
    // The area: one of the carrier's places with numbers in stock. A server admin and a workspace on its own carrier
    // account are never held to the list: the carrier's search decides.
    let locality = input.locality?.trim() || undefined
    if (form.byArea) {
      const all = await localitiesOf(carrier, country, numberType)
      const known = locality ? all.find(l => plain(l) === plain(locality!)) : undefined
      const unrestricted = actor.permissions.includes('instance:admin') || account === 'workspace'
      if (!locality || (!known && !unrestricted))
        throw Reject.t('server.api.numberRequest.unknownArea', { country }, NUMBER_REQUEST_CODES.unknownArea)
      locality = known ?? locality
    }
    const groupLocality = form.addressScope === 'area' ? (locality ?? '') : ''
    const assistant = await assistantIn(tx, workspaceId, input.assistantId)
    const open = await tx
      .select({ id: number_requests.id })
      .from(number_requests)
      .where(
        and(
          eq(number_requests.workspace_id, workspaceId),
          inArray(number_requests.status, [...OPEN_NUMBER_REQUEST_STATUSES]),
        ),
      )
    if (open.length >= OPEN_REQUESTS_PER_WORKSPACE)
      throw Reject.t('server.api.numberRequest.tooManyOpen', { count: OPEN_REQUESTS_PER_WORKSPACE })
    // On the install's account the operator pays: the same bill and purchase limits as a number bought at once.
    if (account === 'install') {
      const billRefusal = await billingNumberRefusal(tx, actor, workspaceId, boughtNumberCents(country, numberType))
      if (billRefusal) throw new Reject(billRefusal)
      if (provider.name !== 'dev') {
        const refusal = await installPurchaseRefusal(tx, actor, workspaceId, { byNumber: false, now })
        if (refusal) throw new Reject(refusal)
      }
    }

    let [group] = await tx
      .select()
      .from(number_requirement_groups)
      .where(
        and(
          eq(number_requirement_groups.workspace_id, workspaceId),
          eq(number_requirement_groups.country, country),
          eq(number_requirement_groups.number_type, numberType),
          eq(number_requirement_groups.locality, groupLocality),
        ),
      )
      .for('update')
    // A group on another carrier (account) is not this one's: it is checked anew.
    if (group && (group.provider !== provider.name || group.carrier_account !== account)) group = undefined
    if (group?.status === 'pending_review' && group.carrier_ref) group = await refreshGroup(tx, group, provider, now)
    if (group?.status === 'pending_review') {
      const waiting = await tx
        .select({ id: number_requests.id })
        .from(number_requests)
        .where(
          and(
            eq(number_requests.group_id, group.id),
            inArray(number_requests.status, [...OPEN_NUMBER_REQUEST_STATUSES]),
          ),
        )
      if (waiting.length)
        throw Reject.t('server.api.numberRequest.underReview', undefined, NUMBER_REQUEST_CODES.underReview)
    }

    const id = newId('nr')
    const letterNeeded = needsLetter(form.fields)
    if (letterNeeded && (!input.letter || !input.e164))
      throw Reject.t('server.api.numberRequest.letterNeeded', undefined, NUMBER_REQUEST_CODES.letter)
    // With a letter, the number it was signed for; else a free one.
    const e164 = letterNeeded
      ? numberInCountry(input.e164!, country) && (await offered(provider, country, numberType, locality, input.e164!))
        ? await stillFree(tx, input.e164!)
        : undefined
      : await freeNumber(tx, provider, country, numberType, locality)
    if (!e164) throw Reject.t('server.api.numberRequest.noNumber', undefined, NUMBER_REQUEST_CODES.noNumbers)
    let letter: Uint8Array | undefined
    if (letterNeeded) {
      try {
        letter = await letterOfIntentPdf({
          profile: await draftOf(tx, workspaceId),
          country,
          numbers: [e164],
          at: now,
          signature: input.letter!,
        })
      } catch (e) {
        if (e instanceof LetterSignatureError) throw Reject.t('server.api.numberRequest.letterSignature')
        throw e
      }
    }

    // An approved group orders at once; one in review keeps its review; any other is (re)submitted. A group whose
    // requirements include a letter of intent is sent anew with every order: a letter names its numbers.
    if (!group || group.status === 'declined' || group.status === 'expired' || !group.carrier_ref || letterNeeded) {
      // The saved profile over what the workspace already knows: with only details the workspace has (no document),
      // the group goes to the carrier without the business filling anything in.
      const profile = await draftOf(tx, workspaceId)
      const missing = missingRequirements(form.fields, profile, await documentsOf(tx, workspaceId))
      if (missing.length)
        throw Reject.t(
          'server.api.numberRequest.incomplete',
          { count: missing.length },
          NUMBER_REQUEST_CODES.incomplete,
        )
      // Kept as the workspace's profile when nothing was saved yet, so the next country starts from it.
      const complete = completeProfile(profile)
      if (complete && !(await profileOf(tx, workspaceId)))
        await saveProfile(tx, workspaceId, complete, actor.actorId, now)
      const groupId = group?.id ?? newId('nrg')
      const { values, snapshot } = await requirementValues(tx, provider, workspaceId, groupId, form.fields, profile, {
        letter,
        forecast: await trafficForecast(tx),
      })
      const submitted = await atCarrier('requirement_group', () =>
        provider.regulatory!.submitRequirementGroup({
          country,
          type: numberType,
          customerReference: groupId,
          values,
        }),
      )
      const set = {
        provider: provider.name,
        carrier_account: account,
        carrier_ref: submitted.ref,
        status: groupStatusOf(submitted),
        snapshot,
        reason: null,
        declined: [],
        updated_at: now,
        submitted_at: now,
        decided_at: null,
        checked_at: now,
      }
      ;[group] = await tx
        .insert(number_requirement_groups)
        .values({
          id: groupId,
          workspace_id: workspaceId,
          country,
          number_type: numberType,
          locality: groupLocality,
          created_by: actor.actorId,
          created_at: now,
          ...set,
        })
        .onConflictDoUpdate({
          target: [
            number_requirement_groups.workspace_id,
            number_requirement_groups.country,
            number_requirement_groups.number_type,
            number_requirement_groups.locality,
          ],
          set,
        })
        .returning()
    }
    const groupRow = group!

    await tx.insert(number_requests).values({
      id,
      workspace_id: workspaceId,
      group_id: groupRow.id,
      country,
      number_type: numberType,
      locality: locality ?? null,
      assistant_id: assistant?.id ?? null,
      status: 'submitted',
      provider: provider.name,
      carrier_account: account,
      e164,
      monthly_cents: form.monthlyCents,
      requested_by: actor.actorId,
      created_at: now,
      updated_at: now,
    })
    // Counted against the purchase limits before the order, committed on its own (as phoneNumber.setup does).
    await logPurchase(actor, { workspaceId, e164, provider: provider.name, carrierAccount: account })
    const order = await atCarrier('number_order', () =>
      provider.regulatory!.orderNumber({ e164, requirementGroupRef: groupRow.carrier_ref!, customerReference: id }),
    )
    // Not committed: the order is cancelled, so no number lands on the account without a request; one the carrier
    // completed meanwhile is released (unless a workspace has it set up).
    onRollback?.(async () => {
      const after = await provider.regulatory!.cancelNumberOrder(order.ref)
      if (after.status !== 'success') return `cancelled number order ${order.ref}`
      const released = await releaseUnclaimed(db, provider, after, `number order ${order.ref} (request ${id})`)
      return `number order ${order.ref}: completed, ${released.e164} ${released.carrier}`
    })
    const pending = await updateRequest(tx, id, {
      status: 'pending_review',
      order_ref: order.ref,
      e164: order.e164 || e164,
      updated_at: now,
      checked_at: now,
    })
    // An approved group: the order usually completes at once, so it is read again now.
    const { row, activated } =
      groupRow.status === 'approved' || order.status !== 'pending'
        ? await refreshRequest(tx, pending, provider, now)
        : { row: pending, activated: null }
    if (activated) onCommit?.(() => afterActivation(activated))
    const [after] = await tx
      .select()
      .from(number_requirement_groups)
      .where(eq(number_requirement_groups.id, groupRow.id))
    return { rows: {}, data: { request: requestSummaryOf(row), group: groupSummaryOf(after ?? groupRow) } }
  },

  /** The letter for a free number, unsigned, to show before signing; create signs it for that number. */
  'numberRequest.letterOfIntent': async (
    { tx, actor, now, telephony },
    input: { country: string; numberType?: CoverageNumberType; locality?: string },
  ) => {
    const workspaceId = workspaceOf(actor)
    refuseImpersonation(actor)
    const carrier = await carrierFor(tx, workspaceId, telephony)
    const form = await requirementsData(tx, carrier, input.country, input.numberType)
    if (!form.available || !carrier.provider.regulatory)
      throw Reject.t('server.api.numberRequest.countryClosed', { country: input.country }, NUMBER_REQUEST_CODES.country)
    let locality = input.locality?.trim() || undefined
    if (form.byArea && locality) {
      const all = await localitiesOf(carrier, input.country, form.numberType)
      locality = all.find(l => plain(l) === plain(locality!)) ?? locality
    }
    const e164 = await freeNumber(tx, carrier.provider, input.country, form.numberType, locality)
    if (!e164) throw Reject.t('server.api.numberRequest.noNumber', undefined, NUMBER_REQUEST_CODES.noNumbers)
    const pdf = await letterOfIntentPdf({
      profile: await draftOf(tx, workspaceId),
      country: input.country,
      numbers: [e164],
      at: now,
      signature: null,
    })
    const data: LetterOfIntentData = { e164, date: now, pdf: Buffer.from(pdf).toString('base64') }
    return { rows: {}, data }
  },

  'numberRequest.list': async ({ tx, actor }) => ({ rows: {}, data: await listOf(tx, workspaceOf(actor)) }),

  'numberRequest.refresh': async ({ tx, actor, now, telephony, onCommit }) => {
    const workspaceId = workspaceOf(actor)
    // A number may be set up: not while another is set up or released for the workspace.
    if (!(await tryLockWorkspaceCarrier(tx, workspaceId))) return { rows: {}, data: await listOf(tx, workspaceId) }
    const activated = await refreshWorkspace(tx, workspaceId, now, telephony)
    if (activated) onCommit?.(() => afterActivation(activated))
    return { rows: {}, data: await listOf(tx, workspaceId) }
  },

  'numberRequest.cancel': async ({ tx, actor, now, telephony, onCommit }, input: { requestId: string }) => {
    const workspaceId = workspaceOf(actor)
    if (!(await tryLockWorkspaceCarrier(tx, workspaceId))) throw Reject.t('server.api.numberRequest.busy')
    const [request] = await tx
      .select()
      .from(number_requests)
      .where(and(eq(number_requests.id, input.requestId), eq(number_requests.workspace_id, workspaceId)))
      .for('update')
    if (!request) throw Reject.t('server.api.numberRequest.notFound')
    // Approved: the number is on the account already; it is released like any other once it is set up.
    if (!isOpen(request.status) || request.status === 'approved') throw Reject.t('server.api.numberRequest.notOpen')
    if (request.order_ref) {
      const provider = await carrierOf(tx, request, telephony)
      if (!provider?.regulatory) throw Reject.t('server.api.numberRequest.carrierNoDocuments')
      const after = await atCarrier('cancel', () => provider.regulatory!.cancelNumberOrder(request.order_ref!))
      if (after.status === 'success' || after.status === 'failure') {
        // The carrier decided before the cancel reached it: a completed order is set up rather than left unrouted.
        const [group] = await tx
          .select()
          .from(number_requirement_groups)
          .where(eq(number_requirement_groups.id, request.group_id))
        const { row, activated } = await settle(tx, request, group, provider, after, now)
        await notifyNumberRequestChange(tx, row, request.status)
        if (activated) onCommit?.(() => afterActivation(activated))
        return { rows: {}, data: { request: requestSummaryOf(row), cancelled: false } }
      }
    }
    const row = await updateRequest(tx, request.id, { status: 'cancelled', decided_at: now, updated_at: now })
    return { rows: {}, data: { request: requestSummaryOf(row), cancelled: true } }
  },
}

type Released = { carrier: 'released' | 'kept' | 'left'; e164: string; note?: string }

/**
 * Releases a number the carrier put on the account for an order Linedesk no longer has a request for, unless a
 * workspace has it set up (`kept`). Never throws: what it could not do is an ALERT (`left`).
 */
async function releaseUnclaimed(
  tx: Db,
  provider: TelephonyProvider,
  order: NumberOrder,
  what: string,
): Promise<Released> {
  const e164 = order.e164 || '(unknown number)'
  try {
    const number = order.number ?? (order.e164 ? await provider.findNumber(order.e164) : null)
    if (!number) {
      console.error(`ALERT ${what}: completed, but ${e164} was not found to release; release it at the carrier`)
      return { carrier: 'left', e164, note: 'completed, but not found to release: release it at the carrier' }
    }
    const [inUse] = await tx
      .select({ id: phone_numbers.id })
      .from(phone_numbers)
      .where(eq(phone_numbers.e164, number.e164))
    if (inUse) return { carrier: 'kept', e164: number.e164 }
    await provider.releaseNumber(number)
    return { carrier: 'released', e164: number.e164 }
  } catch (e) {
    console.error(
      `ALERT ${what}: completed, releasing ${e164} failed (${e instanceof Error ? e.message : String(e)}); release it at the carrier`,
    )
    return { carrier: 'left', e164, note: 'completed, releasing failed: release it at the carrier' }
  }
}

// --- Workspace delete -------------------------------------------------------------------------------------------

/** A request of a workspace being deleted whose order may still put a number on an account, with that account. */
export type OrderOfDeletedWorkspace = { request: RequestRow; provider: TelephonyProvider | null }

/** The workspace's requests whose order is still open or completed without being set up, resolved before the delete. */
export async function ordersOfDeletedWorkspace(
  tx: Tx,
  workspaceId: string,
  telephony?: TelephonyProvider,
): Promise<OrderOfDeletedWorkspace[]> {
  const requests = await tx
    .select()
    .from(number_requests)
    .where(
      and(
        eq(number_requests.workspace_id, workspaceId),
        inArray(number_requests.status, [...REFRESHABLE]),
        isNotNull(number_requests.order_ref),
      ),
    )
  const found: OrderOfDeletedWorkspace[] = []
  for (const request of requests)
    found.push({ request, provider: await carrierOf(tx, request, telephony).catch(() => null) })
  return found
}

/**
 * After a workspace's rows are deleted: each open order is cancelled; a number already on the install's account is
 * released; one on the workspace's own account stays the business's. Never throws.
 */
export async function cancelOrdersOfDeletedWorkspace(
  tx: Tx,
  orders: OrderOfDeletedWorkspace[],
): Promise<{ e164: string; carrier: 'released' | 'left'; note?: string }[]> {
  const results: { e164: string; carrier: 'released' | 'left'; note?: string }[] = []
  for (const { request, provider } of orders) {
    const e164 = request.e164 ?? request.order_ref!
    const what = `number request ${request.id} of deleted workspace ${request.workspace_id} (order ${request.order_ref})`
    if (!provider?.regulatory) {
      console.error(
        `ALERT ${what}: its carrier account cannot be reached; cancel the order or release the number there`,
      )
      results.push({
        e164,
        carrier: 'left',
        note: 'number order: the carrier account cannot be reached, cancel it there',
      })
      continue
    }
    let after: NumberOrder
    try {
      after = await provider.regulatory.cancelNumberOrder(request.order_ref!)
    } catch (e) {
      console.error(
        `ALERT ${what}: cancelling failed (${e instanceof Error ? e.message : String(e)}); cancel it at the carrier`,
      )
      results.push({ e164, carrier: 'left', note: 'number order: cancelling failed, cancel it at the carrier' })
      continue
    }
    if (after.status !== 'success') continue
    if (request.carrier_account !== 'install') {
      // i18n-ignore: an instance admin's delete report, English like releaseAtCarrier's notes (workspace-delete.ts)
      results.push({ e164, carrier: 'left', note: "approved number in the workspace's own carrier account" })
      continue
    }
    const released = await releaseUnclaimed(tx, provider, after, what)
    if (released.carrier !== 'kept')
      results.push({
        e164: released.e164,
        carrier: released.carrier,
        ...(released.note ? { note: released.note } : {}),
      })
  }
  return results
}

// --- Webhook ----------------------------------------------------------------------------------------------------

export const NUMBER_REQUEST_WEBHOOK_PATH = '/v1/telephony/number-requests/webhook'
/** Number order events are a few KB. */
const WEBHOOK_MAX_BYTES = 64 * 1024

/**
 * POST NUMBER_REQUEST_WEBHOOK_PATH: Telnyx's number order events for the install's account (a notification profile in
 * the Telnyx portal, docs/numbers-kyc.md). Verified with the install's Telnyx public key; the event only says which
 * order changed, the request is then read again from the carrier. 200 for any verified event, 400 for a bad
 * signature. No session, no cookie.
 */
// biome-ignore lint/suspicious/noExplicitAny: the app's variables are not this route's concern
export function registerNumberRequestWebhookRoute(app: Hono<any>) {
  app.post(
    NUMBER_REQUEST_WEBHOOK_PATH,
    bodyLimit({ maxSize: WEBHOOK_MAX_BYTES, onError: c => c.json({ ok: false, error: 'request too large' }, 413) }),
    async c => {
      const provider = await telephonyProvider(db).catch(() => null)
      if (!provider?.regulatory) return c.json({ ok: false, error: 'not_found' }, 404)
      const rawBody = await c.req.text()
      const headers = Object.fromEntries(Object.entries(c.req.header()).map(([k, v]) => [k.toLowerCase(), v]))
      let event: ReturnType<NonNullable<TelephonyProvider['regulatory']>['parseRegulatoryWebhook']>
      try {
        event = provider.regulatory.parseRegulatoryWebhook({ headers, rawBody })
      } catch (e) {
        console.warn(`number request webhook refused: ${e instanceof Error ? e.message : String(e)}`)
        return c.json({ ok: false, error: 'bad signature' }, 400)
      }
      if (event?.kind !== 'number_order') return c.json({ ok: true })
      const match = [
        ...(event.customerReference ? [eq(number_requests.id, event.customerReference)] : []),
        ...(event.ref ? [eq(number_requests.order_ref, event.ref)] : []),
      ]
      if (!match.length) return c.json({ ok: true })
      const now = new Date().toISOString()
      let activated: CarrierAccount | null = null
      try {
        await db.transaction(async tx => {
          const requests = await tx
            .select()
            .from(number_requests)
            .where(
              and(
                or(...match),
                eq(number_requests.carrier_account, 'install'),
                eq(number_requests.provider, provider.name),
                inArray(number_requests.status, [...REFRESHABLE]),
              ),
            )
            .for('update')
          for (const request of requests)
            activated = (await refreshRequest(tx, request, provider, now)).activated ?? activated
        })
      } catch (e) {
        console.error(
          `number request webhook ${event.id} (${event.providerEventType}) failed: ${e instanceof Error ? e.message : String(e)}`,
        )
        return c.json({ ok: false, error: 'try again' }, 500)
      }
      await afterActivation(activated)
      return c.json({ ok: true })
    },
  )
}
