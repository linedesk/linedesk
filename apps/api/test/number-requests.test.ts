// Numbers with documents (docs/numbers-kyc.md, src/number-requests.ts) through the API, with the dev carrier (its
// in-memory requirements, requirement groups and orders): the instance setting, the form built from the carrier's
// requirements, the profile and documents, a group from review to approved or declined, an approved group adding the
// next number at once, the webhook, copying a profile on the same bill, and who may do what.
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
  user as users,
} from '@linedesk/db'
import { decideDevReview, devProvider } from '@linedesk/telephony'
import { inflateSync } from 'node:zlib'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { db } from '../src/db.ts'
import {
  documentSlot,
  forgetRequirementReads,
  NUMBER_REQUEST_WEBHOOK_PATH,
  NUMBERS_WITH_DOCUMENTS_KEY,
  refreshOpenRequests,
} from '../src/number-requests.ts'
import { decryptSecret } from '../src/secrets.ts'
import { act, addMember, appRequest, asServerAdmin, createWorkspace, type Workspace } from './helpers.ts'

// The carrier is the dev provider for this file, whatever another test file picks in the shared test database.
vi.mock('../src/provider-settings.ts', async importOriginal => {
  const original = await importOriginal<typeof import('../src/provider-settings.ts')>()
  return { ...original, telephonyProvider: async () => devProvider }
})

// Checkout's business for the auto-fill test: Stripe stands in through the billing provider.
const checkout = vi.hoisted(() => ({ business: null as null | Record<string, unknown> }))
vi.mock('../src/billing-settings.ts', async importOriginal => {
  const original = await importOriginal<typeof import('../src/billing-settings.ts')>()
  return {
    ...original,
    billingProvider: async (...args: Parameters<typeof original.billingProvider>) => {
      const provider = await original.billingProvider(...args)
      return checkout.business ? { ...provider, customerBusiness: async () => checkout.business } : provider
    },
  }
})

// The UK's local requirements as the dev carrier has them (packages/telephony/src/dev-requirements.data.ts).
const GB = {
  website: '1ce58926-d0d9-41c7-be1b-23b7bbbc572d',
  idDocument: '1cfde0b1-f85e-4444-9c1a-413cfa3f079f',
  contact: '2708e569-696a-4fc7-9305-5fdb3eb9c7dd',
  proofOfAddress: 'b0197fa1-c2fd-4500-9875-2c658b2396eb',
  useCase: 'c34075fd-dde8-4e5d-b2d1-73155062e77a',
  address: 'c5709e7c-5d7a-4dd7-aabb-79448f9304d9',
}

const PDF = Buffer.from('%PDF-1.4\n% a proof of address\n')
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const upload = (requirementId: string, bytes: Buffer, contentType = 'application/pdf', filename = 'doc.pdf') => ({
  requirementId,
  filename,
  contentType,
  content: bytes.toString('base64'),
})

const profile = {
  legal_name: 'Brightwater Plumbing Ltd',
  registration_number: '01234567',
  website: 'https://brightwater.example',
  use_case: 'Inbound calls from customers of a plumbing business, answered by an AI assistant.',
  address: { street: '1 High Street', city: 'Manchester', postal_code: 'M1 1AA', country: 'GB' },
  contact: { first_name: 'Mike', last_name: 'Brennan', email: 'mike@brightwater.test', phone: '+441615550100' },
}

/** A workspace with a complete UK profile and both documents. */
async function readyForUk(ws: Workspace) {
  expect((await act(ws.owner, 'numberRequest.saveProfile', profile)).status).toBe(200)
  for (const [id, n] of [
    [GB.idDocument, 1],
    [GB.proofOfAddress, 2],
  ] as const)
    expect(
      (await act(ws.owner, 'numberRequest.uploadDocument', upload(id, Buffer.concat([PDF, Buffer.from([n])])))).status,
    ).toBe(200)
}

/** The text a PDF of the app shows: its content streams inflated, the hex strings it draws decoded. */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1')
  let text = ''
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let content: string
    try {
      content = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1')
    } catch {
      continue
    }
    for (const h of content.matchAll(/<([0-9A-Fa-f]+)> Tj/g))
      text += `${Buffer.from(h[1]!, 'hex').toString('latin1')}\n`
  }
  return text
}

const webhook = (body: object) =>
  appRequest(NUMBER_REQUEST_WEBHOOK_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const requestRow = async (id: string) => (await db.select().from(number_requests).where(eq(number_requests.id, id)))[0]!
const groupRow = async (id: string) =>
  (await db.select().from(number_requirement_groups).where(eq(number_requirement_groups.id, id)))[0]!

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the instance setting', () => {
  let ws: Workspace
  beforeAll(async () => {
    await db.delete(instance_settings).where(eq(instance_settings.key, NUMBERS_WITH_DOCUMENTS_KEY))
    ws = await createWorkspace('Brightwater Plumbing & Heating')
  })

  test('on by default with a carrier that takes documents; off: nothing can be requested', async () => {
    const before = await asServerAdmin(ws.owner, () => act(ws.owner, 'numbersWithDocuments.get', {}))
    expect(before.body.data).toEqual({ on: true, byDefault: true })
    expect((await act(ws.owner, 'numbersWithDocuments.set', { on: false })).status).toBe(403)
    const off = await asServerAdmin(ws.owner, () => act(ws.owner, 'numbersWithDocuments.set', { on: false }))
    expect(off.body.data).toEqual({ on: false, byDefault: false })
    const form = await act(ws.owner, 'numberRequest.requirements', { country: 'GB' })
    expect(form.body.data).toMatchObject({ available: false, unavailable: 'off' })
    const refused = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'MANCHESTER' })
    expect(refused.body.code).toBe('number_request_off')
    await asServerAdmin(ws.owner, () => act(ws.owner, 'numbersWithDocuments.set', { on: true }))
    expect((await act(ws.owner, 'numberRequest.requirements', { country: 'GB' })).body.data.available).toBe(true)
  })
})

describe('the form from the carrier requirements', () => {
  let ws: Workspace
  beforeAll(async () => {
    ws = await createWorkspace('Brightwater Plumbing & Heating')
  })

  test('the UK: every requirement mapped, the profile fields, areas and the price', async () => {
    const res = await act(ws.owner, 'numberRequest.requirements', { country: 'GB' })
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data).toMatchObject({
      country: 'GB',
      numberType: 'local',
      available: true,
      unavailable: null,
      addressScope: 'any',
      byArea: true,
      monthlyCents: 100,
    })
    const source = Object.fromEntries(data.fields.map((f: { id: string; source: unknown }) => [f.id, f.source]))
    expect(source).toEqual({
      [GB.website]: { profile: 'website' },
      [GB.idDocument]: { document: true },
      [GB.contact]: { contact: 'info' },
      [GB.proofOfAddress]: { document: true },
      [GB.useCase]: { profile: 'use_case' },
      [GB.address]: { address: 'any' },
    })
    // The carrier's own description and example come along for the page.
    expect(data.fields.find((f: { id: string }) => f.id === GB.useCase).description).toBeTruthy()
  })

  test('Germany is not part of it, an action requirement makes a type unsupported, a national type has no areas', async () => {
    expect((await act(ws.owner, 'numberRequest.requirements', { country: 'DE' })).body.data).toMatchObject({
      available: false,
      unavailable: 'country',
    })
    expect((await act(ws.owner, 'numberRequest.requirements', { country: 'US' })).body.data.unavailable).toBe('country')
    const mobile = await act(ws.owner, 'numberRequest.requirements', { country: 'AU', numberType: 'mobile' })
    expect(mobile.body.data).toMatchObject({ available: false, unavailable: 'unsupported' })
    const create = await act(ws.owner, 'numberRequest.create', { country: 'AU', numberType: 'mobile' })
    expect(create.body.code).toBe('number_request_unsupported')
    const japan = await act(ws.owner, 'numberRequest.requirements', { country: 'JP' })
    expect(japan.body.data).toMatchObject({ numberType: 'national', byArea: false, available: true })
  })

  test('areas are searched by name, starting matches first', async () => {
    const res = await act(ws.owner, 'numberRequest.areas', { country: 'GB', query: 'man' })
    expect(res.body.data).toEqual({ country: 'GB', areas: ['MANCHESTER'] })
    const all = await act(ws.owner, 'numberRequest.areas', { country: 'GB', query: '' })
    expect(all.body.data.areas.length).toBeGreaterThan(3)
    expect((await act(ws.owner, 'numberRequest.areas', { country: 'DE', query: 'ber' })).body.data.areas).toEqual([])
  })

  test('the requirements are read from the carrier once a day, not on every request', async () => {
    forgetRequirementReads()
    const read = vi.spyOn(devProvider.regulatory!, 'requirements')
    await act(ws.owner, 'numberRequest.requirements', { country: 'FR' })
    await act(ws.owner, 'numberRequest.requirements', { country: 'FR' })
    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe('profile and documents', () => {
  let ws: Workspace
  beforeAll(async () => {
    ws = await createWorkspace('Brightwater Plumbing & Heating')
  })

  test('saved, read back without contents, the document encrypted under its own row', async () => {
    expect((await act(ws.owner, 'numberRequest.getProfile', {})).body.data).toMatchObject({
      profile: null,
      documents: [],
      copyFrom: [],
      suggested: { legal_name: 'Brightwater Plumbing & Heating' },
    })
    await readyForUk(ws)
    const read = (await act(ws.owner, 'numberRequest.getProfile', {})).body.data
    expect(read.profile).toMatchObject({ legal_name: 'Brightwater Plumbing Ltd', values: {} })
    expect(read.documents).toHaveLength(2)
    expect(read.documents[0]).not.toHaveProperty('content')
    const [row] = await db.select().from(regulatory_documents).where(eq(regulatory_documents.id, read.documents[0].id))
    expect(row!.content_encrypted).not.toContain('PDF')
    expect(
      Buffer.from(decryptSecret(row!.content_encrypted, documentSlot(row!.id)), 'base64')
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-')
    expect(() => decryptSecret(row!.content_encrypted, documentSlot('rdoc_other'))).toThrow()
  })

  test('a file is what it says it is; a new file for a requirement replaces the old one', async () => {
    const wrong = await act(ws.owner, 'numberRequest.uploadDocument', upload(GB.idDocument, PNG, 'application/pdf'))
    expect(wrong.status).toBe(409)
    const png = await act(ws.owner, 'numberRequest.uploadDocument', upload(GB.idDocument, PNG, 'image/png', 'id.png'))
    expect(png.status).toBe(200)
    const docs = (await act(ws.owner, 'numberRequest.getProfile', {})).body.data.documents
    expect(docs.filter((d: { requirementId: string }) => d.requirementId === GB.idDocument)).toEqual([
      expect.objectContaining({ id: png.body.data.documentId, filename: 'id.png' }),
    ])
    const del = await act(ws.owner, 'numberRequest.deleteDocument', { documentId: png.body.data.documentId })
    expect(del.status).toBe(200)
    expect((await act(ws.owner, 'numberRequest.deleteDocument', { documentId: png.body.data.documentId })).status).toBe(
      409,
    )
  })

  test('members, other workspaces and impersonating admins get nothing', async () => {
    const plain = await addMember(ws.id, 'member')
    for (const [name, input] of [
      ['numberRequest.getProfile', {}],
      ['numberRequest.saveProfile', profile],
      ['numberRequest.uploadDocument', upload(GB.proofOfAddress, PDF)],
      ['numberRequest.create', { country: 'GB', locality: 'MANCHESTER' }],
      ['numberRequest.list', {}],
    ] as const)
      expect((await act(plain, name, input)).status, name).toBe(403)
    const admin = await addMember(ws.id, 'admin')
    expect((await act(admin, 'numberRequest.getProfile', {})).status).toBe(200)
    const other = await createWorkspace('Other Heating')
    expect((await act(other.owner, 'numberRequest.getProfile', {})).body.data.profile).toBeNull()
    const [doc] = await db.select().from(regulatory_documents).where(eq(regulatory_documents.workspace_id, ws.id))
    expect((await act(other.owner, 'numberRequest.deleteDocument', { documentId: doc!.id })).status).toBe(409)
  })
})

describe('a number from review to live, and the next one at once', () => {
  let ws: Workspace
  beforeAll(async () => {
    ws = await createWorkspace('Brightwater Plumbing & Heating')
  })

  test('an incomplete profile or an unknown area is refused before the carrier is asked anything', async () => {
    const order = vi.spyOn(devProvider.regulatory!, 'orderNumber')
    expect((await act(ws.owner, 'numberRequest.saveProfile', profile)).status).toBe(200)
    const missing = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'MANCHESTER' })
    expect(missing.body.code).toBe('number_request_incomplete')
    await readyForUk(ws)
    const area = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'Atlantis' })
    expect(area.body.code).toBe('number_request_unknown_area')
    expect(order).not.toHaveBeenCalled()
  })

  test('submitted → pending_review; the webhook reads the carrier again; approved → active', async () => {
    const uploadSpy = vi.spyOn(devProvider.regulatory!, 'uploadDocument')
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const res = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'manchester' })
    expect(res.status).toBe(200)
    const { request, group } = res.body.data
    expect(request).toMatchObject({
      country: 'GB',
      locality: 'MANCHESTER',
      status: 'pending_review',
      monthlyCents: 100,
    })
    expect(request.e164).toMatch(/^\+44161/)
    // The address scope is "any": the group is the country's, not the area's.
    expect(group).toMatchObject({ country: 'GB', numberType: 'local', locality: null, status: 'pending_review' })
    expect(uploadSpy).toHaveBeenCalledTimes(2)
    const values = submit.mock.calls[0]![0].values
    expect(values.map(v => v.requirementId).sort()).toEqual(Object.values(GB).sort())
    expect(values.find(v => v.requirementId === GB.contact)!.value).toContain('Brightwater Plumbing Ltd')

    // A second number while the check runs: refused.
    const again = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'LONDON' })
    expect(again.body.code).toBe('number_request_under_review')

    const row = await requestRow(request.id)
    // A webhook body cannot approve anything by itself: only the carrier's own answer does.
    expect((await webhook({ kind: 'number_order', ref: row.order_ref, status: 'success' })).status).toBe(200)
    expect((await requestRow(request.id)).status).toBe('pending_review')

    decideDevReview(row.order_ref!, 'approved')
    expect((await webhook({ kind: 'number_order', customerReference: request.id })).status).toBe(200)
    const done = await requestRow(request.id)
    expect(done).toMatchObject({ status: 'active', e164: request.e164 })
    expect((await groupRow(group.id)).status).toBe('approved')
    const [number] = await db.select().from(phone_numbers).where(eq(phone_numbers.e164, request.e164))
    // Stored with the carrier prices of its type, like a bought number (LIN-958): UK local, $1 and 0.5¢ a minute.
    expect(number).toMatchObject({
      id: done.phone_number_id,
      workspace_id: ws.id,
      purchased: true,
      monthly_cents: 100,
      inbound_millicents_per_min: 500,
    })
    expect((await act(ws.owner, 'numberRequest.cancel', { requestId: request.id })).status).toBe(409)
  })

  test('the approved group adds another number at once, without a new check', async () => {
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const res = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'LONDON' })
    expect(res.status).toBe(200)
    expect(res.body.data.request).toMatchObject({ status: 'active', locality: 'LONDON' })
    expect(res.body.data.request.e164).toMatch(/^\+4420/)
    expect(submit).not.toHaveBeenCalled()
    const list = (await act(ws.owner, 'numberRequest.list', {})).body.data
    expect(list.groups).toHaveLength(1)
    expect(list.requests.map((r: { status: string }) => r.status)).toEqual(['active', 'active'])
  })
})

describe('declined, fixed and sent again; cancelled; the job', () => {
  let ws: Workspace
  beforeAll(async () => {
    ws = await createWorkspace('Brightwater Plumbing & Heating')
    await readyForUk(ws)
  })

  test('declined: the request is rejected with the reason, the group too; sent again with a new check', async () => {
    const res = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'BRISTOL' })
    const { request, group } = res.body.data
    const row = await requestRow(request.id)
    decideDevReview(row.order_ref!, 'declined', 'The proof of address is older than 3 months.')
    const refreshed = (await act(ws.owner, 'numberRequest.refresh', {})).body.data
    expect(refreshed.requests[0]).toMatchObject({
      status: 'rejected',
      reason: 'The proof of address is older than 3 months.',
    })
    expect(refreshed.groups[0]).toMatchObject({ id: group.id, status: 'declined' })
    expect(await db.select().from(phone_numbers).where(eq(phone_numbers.e164, row.e164!))).toEqual([])

    // Fixed: a new proof of address, and the same group goes to the carrier again.
    const fresh = Buffer.concat([PDF, Buffer.from('new')])
    expect((await act(ws.owner, 'numberRequest.uploadDocument', upload(GB.proofOfAddress, fresh))).status).toBe(200)
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const resent = await act(ws.owner, 'numberRequest.create', { country: 'GB', locality: 'BRISTOL' })
    expect(resent.status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(resent.body.data.group).toMatchObject({ id: group.id, status: 'pending_review', reason: null })
    expect((await groupRow(group.id)).carrier_ref).not.toBe((await groupRow(group.id)).id)
  })

  test('the job every 15 minutes brings a decision in', async () => {
    const [open] = await db.select().from(number_requests).where(eq(number_requests.workspace_id, ws.id))
    const pending = (await db.select().from(number_requests).where(eq(number_requests.workspace_id, ws.id))).find(
      r => r.status === 'pending_review',
    )!
    expect(open).toBeTruthy()
    decideDevReview(pending.order_ref!, 'approved')
    const ran = await refreshOpenRequests()
    expect(ran.workspaces).toBeGreaterThanOrEqual(1)
    expect((await requestRow(pending.id)).status).toBe('active')
  })

  test('cancelling an open request cancels the order: it never completes', async () => {
    const other = await createWorkspace('Brightwater Two')
    await readyForUk(other)
    const res = await act(other.owner, 'numberRequest.create', { country: 'GB', locality: 'GLASGOW' })
    const id = res.body.data.request.id
    const cancelled = await act(other.owner, 'numberRequest.cancel', { requestId: id })
    expect(cancelled.body.data).toMatchObject({ cancelled: true, request: { status: 'cancelled' } })
    const order = await devProvider.regulatory!.getNumberOrder((await requestRow(id)).order_ref!)
    expect(order.status).toBe('cancelled')
  })
})

describe('copying the profile from a workspace on the same bill', () => {
  test('only from a workspace on the same bill where the person is owner or admin', async () => {
    const a = await createWorkspace('Brightwater Manchester')
    await readyForUk(a)
    const b = await createWorkspace('Brightwater London')
    const c = await createWorkspace('Someone else')
    await readyForUk(c)
    // b's owner is also an admin of a and c; a and b share a bill, c does not.
    for (const ws of [a, c])
      await db.insert(member).values({
        id: `mem_${ws.id}`,
        organizationId: ws.id,
        userId: b.owner.userId,
        role: 'admin',
        createdAt: new Date(),
      })
    const [bill] = await db
      .insert(billing_accounts)
      .values({ id: `ba_${b.id}`, kind: 'partner', owner_user_id: b.owner.userId })
      .returning({ id: billing_accounts.id })
    for (const ws of [a, b])
      await db.update(organization).set({ billingAccountId: bill!.id }).where(eq(organization.id, ws.id))

    const options = (await act(b.owner, 'numberRequest.getProfile', {})).body.data.copyFrom
    expect(options).toEqual([{ id: a.id, name: 'Brightwater Manchester' }])
    expect((await act(b.owner, 'numberRequest.copyProfile', { fromWorkspaceId: c.id })).status).toBe(409)
    const copied = await act(b.owner, 'numberRequest.copyProfile', { fromWorkspaceId: a.id })
    expect(copied.body.data).toEqual({ copied: 2 })
    const theirs = (await act(b.owner, 'numberRequest.getProfile', {})).body.data
    expect(theirs.profile.legal_name).toBe('Brightwater Plumbing Ltd')
    // The copies are their own rows, encrypted under their own slot.
    const rows = await db.select().from(regulatory_documents).where(eq(regulatory_documents.workspace_id, b.id))
    for (const row of rows) expect(() => decryptSecret(row.content_encrypted, documentSlot(row.id))).not.toThrow()
  })
})

describe('filled from what the workspace already knows', () => {
  afterEach(() => {
    checkout.business = null
  })

  test('only details, no document: the check goes to the carrier without the business filling anything in', async () => {
    const ws = await createWorkspace('Brightwater Copenhagen')
    await db.update(users).set({ name: 'Mike Brennan' }).where(eq(users.id, ws.owner.userId))
    await db
      .update(assistants)
      .set({
        business_profile: {
          phone: '+45 12 34 56 78',
          website: 'https://brightwater.example',
          // In the assistant's language, naming the business as Google listed it: not for the carrier.
          description: 'Wir sind Klempner Alt in Kopenhagen.',
        },
      })
      .where(eq(assistants.workspace_id, ws.id))
    await db
      .insert(billing_accounts)
      .values({ id: `ba_${ws.id}`, kind: 'cloud', owner_user_id: ws.owner.userId, stripe_customer_id: 'cus_test' })
    await db
      .update(organization)
      .set({ billingAccountId: `ba_${ws.id}` })
      .where(eq(organization.id, ws.id))
    checkout.business = {
      name: 'Brightwater ApS',
      address: { street: 'Vesterbrogade 1', city: 'København', postal_code: '1620', country: 'DK' },
      taxId: 'DK12345678',
    }

    const suggested = (await act(ws.owner, 'numberRequest.getProfile', {})).body.data.suggested
    expect(suggested).toMatchObject({
      legal_name: 'Brightwater ApS',
      tax_id: 'DK12345678',
      website: 'https://brightwater.example',
      address: { city: 'København', country: 'DK' },
      contact: { first_name: 'Mike', last_name: 'Brennan', phone: '+4512345678' },
    })
    expect(suggested.use_case).toBe(
      "Inbound calls from customers of Brightwater ApS, answered by the business's AI phone assistant; the number is used only by Brightwater ApS.",
    )

    const uploadSpy = vi.spyOn(devProvider.regulatory!, 'uploadDocument')
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const res = await act(ws.owner, 'numberRequest.create', { country: 'DK', numberType: 'mobile' })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(uploadSpy).not.toHaveBeenCalled()
    const values = submit.mock.calls[0]![0].values
    expect(values).toHaveLength(3)
    expect(values.map(v => v.value).join(' ')).toContain('Brightwater ApS')
    // Kept as the workspace's profile, so the next country starts from it.
    expect((await act(ws.owner, 'numberRequest.getProfile', {})).body.data.profile.legal_name).toBe('Brightwater ApS')

    // Approved: the number is stored with its own type's prices, not the country's local ones (LIN-958).
    const row = await requestRow(res.body.data.request.id)
    decideDevReview(row.order_ref!, 'approved')
    expect((await webhook({ kind: 'number_order', customerReference: row.id })).status).toBe(200)
    const done = await requestRow(row.id)
    expect(done.status, done.reason ?? '').toBe('active')
    const [number] = await db.select().from(phone_numbers).where(eq(phone_numbers.id, done.phone_number_id!))
    expect(number).toMatchObject({ monthly_cents: 800, inbound_millicents_per_min: 700 })
  })

  test("the business's own address from step 1 comes before Checkout's billing address (LIN-1017)", async () => {
    const ws = await createWorkspace('Brightwater Tegucigalpa')
    await db
      .update(assistants)
      .set({
        business_profile: {
          address: 'Avenida República de Chile 1520, Tegucigalpa 11101, Departamento de Francisco Morazán, Honduras',
        },
      })
      .where(eq(assistants.workspace_id, ws.id))
    await db
      .insert(billing_accounts)
      .values({
        id: `ba_${ws.id}`,
        kind: 'cloud',
        owner_user_id: ws.owner.userId,
        stripe_customer_id: 'cus_test_step1',
      })
    await db
      .update(organization)
      .set({ billingAccountId: `ba_${ws.id}` })
      .where(eq(organization.id, ws.id))
    checkout.business = {
      name: 'Mantenimientos Mejía',
      address: { street: 'Calle Falsa 9', city: 'San Pedro Sula', postal_code: '21101', country: 'HN' },
      taxId: null,
    }
    const read = async () => (await act(ws.owner, 'numberRequest.getProfile', {})).body.data.suggested
    expect((await read()).address).toMatchObject({
      street: 'Avenida República de Chile 1520',
      city: 'Tegucigalpa',
      postal_code: '11101',
      region: 'Francisco Morazán',
    })
    // Without a step-1 address: the billing address stands in.
    await db.update(assistants).set({ business_profile: {} }).where(eq(assistants.workspace_id, ws.id))
    expect((await read()).address).toMatchObject({ street: 'Calle Falsa 9', city: 'San Pedro Sula' })
  })

  test('without Checkout the address is asked for; the stock is read live', async () => {
    const ws = await createWorkspace('Brightwater Without Checkout')
    const form = (await act(ws.owner, 'numberRequest.requirements', { country: 'DK', numberType: 'mobile' })).body.data
    expect(form).toMatchObject({ available: true, inStock: true, byArea: false })
    const res = await act(ws.owner, 'numberRequest.create', { country: 'DK', numberType: 'mobile' })
    expect(res.body.code).toBe('number_request_incomplete')
  })
})

describe('a letter of intent per order, a traffic forecast from the plan', () => {
  const PK_PROOF = '97989f9e-52a3-4af9-b7e3-2b6c13b2f465'
  const signed = { signerName: 'Mike Brennan', signerTitle: 'Owner', confirmed: true as const }

  test('the letter names the number; create needs it signed; every order brings a fresh letter and check', async () => {
    const ws = await createWorkspace('Brightwater Karachi')
    expect((await act(ws.owner, 'numberRequest.saveProfile', profile)).status).toBe(200)
    expect((await act(ws.owner, 'numberRequest.uploadDocument', upload(PK_PROOF, PDF))).status).toBe(200)
    const form = (await act(ws.owner, 'numberRequest.requirements', { country: 'PK', numberType: 'local' })).body.data
    expect(form.fields.find((f: { source: object }) => 'loi' in f.source)).toBeTruthy()

    const letter = await act(ws.owner, 'numberRequest.letterOfIntent', { country: 'PK', numberType: 'local' })
    expect(letter.status).toBe(200)
    const { e164, pdf } = letter.body.data
    expect(e164).toMatch(/^\+92/)
    expect(Buffer.from(pdf, 'base64').subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdfText(Buffer.from(pdf, 'base64'))).toContain(e164)
    expect(pdfText(Buffer.from(pdf, 'base64')).replaceAll('\n', ' ')).toContain(
      'intends to obtain the following telephone number',
    )

    const unsigned = await act(ws.owner, 'numberRequest.create', { country: 'PK', numberType: 'local', e164 })
    expect(unsigned.body.code).toBe('number_request_letter')
    const elsewhere = await act(ws.owner, 'numberRequest.create', {
      country: 'PK',
      numberType: 'local',
      e164: '+442079460001',
      letter: signed,
    })
    expect(elsewhere.body.code).toBe('number_request_no_numbers')

    const uploadSpy = vi.spyOn(devProvider.regulatory!, 'uploadDocument')
    const res = await act(ws.owner, 'numberRequest.create', {
      country: 'PK',
      numberType: 'local',
      e164,
      letter: signed,
    })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.data.request.e164).toBe(e164)
    const files = uploadSpy.mock.calls.map(c => c[0].filename)
    expect(files).toContain('letter-of-intent.pdf')
    const sent = uploadSpy.mock.calls.find(c => c[0].filename === 'letter-of-intent.pdf')![0].content
    expect(pdfText(Buffer.from(sent))).toContain('Name: Mike Brennan')
    // The letter is never kept with the workspace's documents.
    const docs = await db.select().from(regulatory_documents).where(eq(regulatory_documents.workspace_id, ws.id))
    expect(docs.map(d => d.filename)).not.toContain('letter-of-intent.pdf')

    decideDevReview((await requestRow(res.body.data.request.id)).order_ref!, 'approved')
    await act(ws.owner, 'numberRequest.refresh', {})
    expect((await requestRow(res.body.data.request.id)).status).toBe('active')

    // The next number: a fresh letter, and the group goes to the carrier again.
    const next = (await act(ws.owner, 'numberRequest.letterOfIntent', { country: 'PK', numberType: 'local' })).body.data
    expect(next.e164).not.toBe(e164)
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const again = await act(ws.owner, 'numberRequest.create', {
      country: 'PK',
      numberType: 'local',
      e164: next.e164,
      letter: signed,
    })
    expect(again.status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(again.body.data.group.status).toBe('pending_review')
  })

  test('a drawn signature that is no PNG is refused', async () => {
    const ws = await createWorkspace('Brightwater Lahore')
    await act(ws.owner, 'numberRequest.saveProfile', profile)
    await act(ws.owner, 'numberRequest.uploadDocument', upload(PK_PROOF, PDF))
    const { e164 } = (await act(ws.owner, 'numberRequest.letterOfIntent', { country: 'PK', numberType: 'local' })).body
      .data
    const res = await act(ws.owner, 'numberRequest.create', {
      country: 'PK',
      numberType: 'local',
      e164,
      letter: { ...signed, drawn: Buffer.from('not a png').toString('base64') },
    })
    expect(res.status).toBe(409)
  })

  test('the traffic forecast is filled from the plan: nothing to fill in', async () => {
    const ws = await createWorkspace('Brightwater San Salvador')
    const submit = vi.spyOn(devProvider.regulatory!, 'submitRequirementGroup')
    const res = await act(ws.owner, 'numberRequest.create', { country: 'SV' })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(submit.mock.calls[0]![0].values).toEqual([
      {
        requirementId: '7d23d206-1d97-4dfd-b6a8-d11c259cdb3b',
        value: expect.stringMatching(/^Inbound calls only, approx\. \d+ minutes per month$/),
      },
    ])
  })
})
