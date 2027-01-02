// contact.merge: one person, two contacts → one contact with the picked details, all calls, and the
// old number still leading to it.
import { contacts } from '@linedesk/db'
import { beforeAll, describe, expect, test } from 'vitest'
import { db, pool } from '../src/db.ts'
import {
  act,
  addMember,
  agent,
  createWorkspace,
  getCall,
  getContact,
  randomNumber,
  type User,
  type Workspace,
} from './helpers.ts'

let ws: Workspace
let other: Workspace
let member: User

const newContact = async (workspace: Workspace, over: Partial<typeof contacts.$inferInsert> = {}) =>
  (
    await db
      .insert(contacts)
      .values({
        id: `ct_${crypto.randomUUID().slice(0, 12)}`,
        workspace_id: workspace.id,
        phone: randomNumber(),
        ...over,
      })
      .returning()
  )[0]!

beforeAll(async () => {
  ws = await createWorkspace('Brightwater Plumbing & Heating')
  other = await createWorkspace('Other Business')
  member = await addMember(ws.id, 'member')
})

describe('contact.merge', () => {
  test('the kept contact gets the picked details and every call; the other one leaves Contacts', async () => {
    const mobile = await newContact(ws, { name: 'Sam P.', email: 'sam@example.com', note: 'Has a dog' })
    const call = await act(agent(), 'call.start', { from: mobile.phone, to: ws.number })
    const { status, body } = await act(member, 'contact.merge', {
      keepId: ws.contact.id,
      mergeId: mobile.id,
      name: 'Sam Patel',
      email: 'sam@example.com',
    })
    expect(status).toBe(200)
    expect(body.data).toEqual({ contactId: ws.contact.id, movedCalls: 1 })
    expect(await getContact(ws.contact.id)).toMatchObject({
      name: 'Sam Patel',
      email: 'sam@example.com',
      deleted_at: null,
    })
    expect(await getContact(mobile.id)).toMatchObject({ merged_into: ws.contact.id, deleted_at: expect.any(String) })
    expect((await getCall(call.body.data.callId))!.contact_id).toBe(ws.contact.id)
    expect(body.rows.calls.map((c: { id: string }) => c.id)).toEqual([call.body.data.callId]) // the browser moves them at once
  })

  test('a later call from the merged number lands on the kept contact; it cannot be added again', async () => {
    const landline = await newContact(ws, { name: 'Office line' })
    const keep = await newContact(ws, { name: 'Dana Lee' })
    await act(ws.owner, 'contact.merge', { keepId: keep.id, mergeId: landline.id })
    const call = await act(agent(), 'call.start', { from: landline.phone, to: ws.number })
    expect(call.body.data.contact.id).toBe(keep.id)
    expect((await getContact(landline.id))!.deleted_at).not.toBeNull() // not brought back by the call
    expect(await act(ws.owner, 'contact.create', { phone: landline.phone })).toMatchObject({
      status: 409,
      body: { error: `${landline.phone} is already a contact` },
    })

    // Merged again into a third contact: the old number follows in one step.
    const third = await newContact(ws, { name: 'Dana Lee (work)' })
    await act(ws.owner, 'contact.merge', { keepId: third.id, mergeId: keep.id })
    expect((await getContact(landline.id))!.merged_into).toBe(third.id)
    expect((await act(agent(), 'call.start', { from: landline.phone, to: ws.number })).body.data.contact.id).toBe(
      third.id,
    )
  })

  test('a blocked caller stays blocked after the merge', async () => {
    const blocked = await newContact(ws, { blocked_at: new Date().toISOString() })
    const keep = await newContact(ws)
    await act(ws.owner, 'contact.merge', { keepId: keep.id, mergeId: blocked.id })
    expect((await getContact(keep.id))!.blocked_at).not.toBeNull()
  })

  test('only contacts of the own workspace, two different ones, both still there', async () => {
    const mine = await newContact(ws)
    const theirs = await newContact(other)
    expect(await act(ws.owner, 'contact.merge', { keepId: mine.id, mergeId: theirs.id })).toMatchObject({
      status: 409,
      body: { error: 'contact not found' },
    })
    expect(await act(ws.owner, 'contact.merge', { keepId: theirs.id, mergeId: mine.id })).toMatchObject({ status: 409 })
    expect((await getContact(theirs.id))!.deleted_at).toBeNull()
    expect(await act(ws.owner, 'contact.merge', { keepId: mine.id, mergeId: mine.id })).toMatchObject({
      status: 409,
      body: { error: 'pick two different contacts' },
    })
  })

  test('concurrent overlapping merges never leave a multi-hop chain or revive a deleted contact', async () => {
    for (let i = 0; i < 10; i++) {
      const a = await newContact(ws, { name: `A-${i}` })
      const b = await newContact(ws, { name: `B-${i}` })
      const c = await newContact(ws, { name: `C-${i}` })
      const callB = await act(agent(), 'call.start', { from: b.phone, to: ws.number })
      const callC = await act(agent(), 'call.start', { from: c.phone, to: ws.number })

      const [ab, bc] = await Promise.all([
        act(ws.owner, 'contact.merge', { keepId: a.id, mergeId: b.id }),
        act(ws.owner, 'contact.merge', { keepId: b.id, mergeId: c.id }),
      ])

      expect(ab.status).toBe(200)
      expect([200, 409]).toContain(bc.status)

      const aRow = await getContact(a.id)
      const bRow = await getContact(b.id)
      const cRow = await getContact(c.id)
      expect(aRow).toMatchObject({ deleted_at: null, merged_into: null })
      expect(bRow).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
      expect((await getCall(callB.body.data.callId))!.contact_id).toBe(a.id)

      if (bc.status === 200) {
        expect(cRow).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
        expect((await getCall(callC.body.data.callId))!.contact_id).toBe(a.id)
        const nextCall = await act(agent(), 'call.start', { from: c.phone, to: ws.number })
        expect(nextCall.body.data.contact.id).toBe(a.id)
      } else {
        expect(bc.body).toMatchObject({ ok: false, error: 'contact not found' })
        expect(cRow).toMatchObject({ deleted_at: null, merged_into: null })
        expect((await getCall(callC.body.data.callId))!.contact_id).toBe(c.id)
        const nextCall = await act(agent(), 'call.start', { from: c.phone, to: ws.number })
        expect(nextCall.body.data.contact.id).toBe(c.id)
      }

      // Deleted intermediate contact B must never be revived.
      expect((await getContact(b.id))!.deleted_at).not.toBeNull()
    }
  })

  test('concurrent opposite-direction merges keep one survivor and reject the other', async () => {
    const a = await newContact(ws, { name: 'Alpha' })
    const b = await newContact(ws, { name: 'Beta' })
    const callA = await act(agent(), 'call.start', { from: a.phone, to: ws.number })
    const callB = await act(agent(), 'call.start', { from: b.phone, to: ws.number })

    const [ab, ba] = await Promise.all([
      act(ws.owner, 'contact.merge', { keepId: a.id, mergeId: b.id }),
      act(ws.owner, 'contact.merge', { keepId: b.id, mergeId: a.id }),
    ])

    const ok = [ab, ba].filter(r => r.status === 200)
    const rejected = [ab, ba].filter(r => r.status === 409)
    expect(ok).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]!.body).toMatchObject({ ok: false, error: 'contact not found' })

    const survivorId = ab.status === 200 ? a.id : b.id
    const mergedId = ab.status === 200 ? b.id : a.id
    expect(await getContact(survivorId)).toMatchObject({ deleted_at: null, merged_into: null })
    expect(await getContact(mergedId)).toMatchObject({ merged_into: survivorId, deleted_at: expect.any(String) })
    expect((await getCall(callA.body.data.callId))!.contact_id).toBe(survivorId)
    expect((await getCall(callB.body.data.callId))!.contact_id).toBe(survivorId)
  })

  test('concurrent merges into the same survivor preserve blocked_at from both', async () => {
    for (let i = 0; i < 5; i++) {
      const a = await newContact(ws, { name: `Keep-${i}` })
      const b = await newContact(ws, { name: `Blocked-${i}`, blocked_at: new Date().toISOString() })
      const c = await newContact(ws, { name: `Other-${i}` })

      const [ab, ac] = await Promise.all([
        act(ws.owner, 'contact.merge', { keepId: a.id, mergeId: b.id }),
        act(ws.owner, 'contact.merge', { keepId: a.id, mergeId: c.id }),
      ])

      expect(ab.status).toBe(200)
      expect(ac.status).toBe(200)
      expect((await getContact(a.id))!.blocked_at).not.toBeNull()
      expect(await getContact(b.id)).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
      expect(await getContact(c.id)).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
    }
  })

  test('concurrent merge and incoming call never leaves a call on or revives the merged contact', async () => {
    for (let i = 0; i < 5; i++) {
      const a = await newContact(ws, { name: `KeepCall-${i}` })
      const b = await newContact(ws, { name: `MergeCall-${i}` })
      const c = await newContact(ws, { name: `PrevMerged-${i}` })
      await act(ws.owner, 'contact.merge', { keepId: b.id, mergeId: c.id })

      const [mergeRes, callBRes, callCRes] = await Promise.all([
        act(ws.owner, 'contact.merge', { keepId: a.id, mergeId: b.id }),
        act(agent(), 'call.start', { from: b.phone, to: ws.number }),
        act(agent(), 'call.start', { from: c.phone, to: ws.number }),
      ])

      expect(mergeRes.status).toBe(200)
      expect(callBRes.status).toBe(200)
      expect(callCRes.status).toBe(200)
      expect(await getContact(b.id)).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
      expect(await getContact(c.id)).toMatchObject({ merged_into: a.id, deleted_at: expect.any(String) })
      expect((await getCall(callBRes.body.data.callId))!.contact_id).toBe(a.id)
      expect((await getCall(callCRes.body.data.callId))!.contact_id).toBe(a.id)
    }
  })

  test('an incoming call resolves multi-hop merged_into chains without reviving intermediates', async () => {
    const a = await newContact(ws, { name: 'Root Survivor' })
    const b = await newContact(ws, {
      name: 'Deleted Intermediate',
      deleted_at: new Date().toISOString(),
      merged_into: a.id,
    })
    const c = await newContact(ws, {
      name: 'Chained Leaf',
      deleted_at: new Date().toISOString(),
      merged_into: b.id,
    })

    const call = await act(agent(), 'call.start', { from: c.phone, to: ws.number })
    expect(call.status).toBe(200)
    expect(call.body.data.contact.id).toBe(a.id)
    expect((await getContact(b.id))!.deleted_at).not.toBeNull()
    expect((await getContact(c.id))!.deleted_at).not.toBeNull()
  })

  test('contact.merge does not deadlock with call.finish naming a nameless caller', async () => {
    const keep = await newContact(ws, { name: 'Keep Survivor' })
    const merged = await newContact(ws) // nameless so call.finish runs nameCaller()
    const started = await act(agent(), 'call.start', { from: merged.phone, to: ws.number })
    const callId = started.body.data.callId as string

    type BlockedRow = { pid: number; query: string }
    const waitForBlockedBehind = async (
      holderPid: number,
      match: (rows: BlockedRow[]) => boolean,
    ): Promise<BlockedRow[]> => {
      for (let i = 0; i < 100; i++) {
        const { rows } = await pool.query<BlockedRow>(
          `with recursive
             blocked as (
               select a.pid, a.query, pg_blocking_pids(a.pid) as blockers
               from pg_stat_activity a
               where a.datname = current_database()
                 and a.pid <> pg_backend_pid()
                 and a.state = 'active'
                 and cardinality(pg_blocking_pids(a.pid)) > 0
             ),
             chain as (
               select b.pid, b.query
               from blocked b
               where $1::int = any(b.blockers)
               union
               select b.pid, b.query
               from blocked b
               join chain c on c.pid = any(b.blockers)
             )
           select pid, query from chain`,
          [holderPid],
        )
        if (match(rows)) return rows
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      throw new Error(`timed out waiting for requests blocked behind backend ${holderPid}`)
    }

    const held = await pool.connect()
    let finishing: ReturnType<typeof act> | undefined
    let merging: ReturnType<typeof act> | undefined
    try {
      await held.query('begin')
      const { rows: heldRows } = await held.query<{ pid: number }>('select pg_backend_pid() as pid')
      const holderPid = heldRows[0]!.pid
      await held.query('select id from calls where id = $1 for update', [callId])

      finishing = act(agent(ws.id), 'call.finish', { callId, outcome: 'answered', callerName: 'Sam Patel' })
      const afterFinish = await waitForBlockedBehind(holderPid, rows =>
        rows.some(r => r.query.includes('update "calls"') && r.query.includes('"status"')),
      )
      const finishPid = afterFinish.find(r => r.query.includes('update "calls"') && r.query.includes('"status"'))!.pid

      merging = act(ws.owner, 'contact.merge', { keepId: keep.id, mergeId: merged.id })
      await waitForBlockedBehind(
        holderPid,
        rows =>
          rows.some(r => r.pid === finishPid) &&
          rows.some(r => r.pid !== finishPid && r.query.includes('update "calls"') && r.query.includes('"contact_id"')),
      )

      await held.query('rollback')
      const [finishRes, mergeRes] = await Promise.all([finishing, merging])
      expect([finishRes.status, mergeRes.status]).toEqual([200, 200])
      expect((await getCall(callId))!.contact_id).toBe(keep.id)
      expect(await getContact(merged.id)).toMatchObject({ merged_into: keep.id, deleted_at: expect.any(String) })
    } finally {
      await held.query('rollback').catch(() => {})
      held.release()
      await Promise.allSettled([finishing, merging].filter(Boolean))
    }
  })
})
