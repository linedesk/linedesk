import { describe, expect, it } from 'vitest'
import { type CrmContact, type CrmFields, type CrmProvider, callNoteHtml, pushCallToCrm } from './crm.ts'
import { AppError, type FinishedCall, PushSkipped, type TokenSource } from './types.ts'

const token: TokenSource = async () => 'tok'
const call: FinishedCall = {
  callId: 'call-1',
  direction: 'in',
  callerNumber: '+15035550142',
  businessNumber: '+15035550100',
  startedAt: '2026-11-16T15:00:00.000Z',
  durationSec: 125,
  title: 'Leaking water heater',
  summary: 'Water heater leaks in the basement.',
  nextSteps: ['Call back with a time'],
  callUrl: 'https://app.example/#call/call-1',
  caller: {
    name: 'Dana Whitfield',
    email: 'dana@brightwater.example',
    company: 'Brightwater Plumbing & Heating',
    phone: '+15035550142',
  },
  linkedRecordId: null,
  urgent: false,
  labels: {
    nextSteps: 'Next steps',
    openCall: 'Open the call in Linedesk',
    caller: 'Caller',
    number: 'Number',
    urgent: 'Urgent',
    when: 'Nov 16, 2026, 9:30 AM',
  },
}

const contact = (id: string, fields: Partial<CrmFields> = {}): CrmContact => ({
  id,
  firstName: null,
  lastName: null,
  email: null,
  phone: null,
  company: null,
  ...fields,
})

function fakeCrm(...contacts: CrmContact[]) {
  const lookups: string[] = []
  const fills: { id: string; fields: Partial<CrmFields> }[] = []
  const steps: string[] = []
  const crm: CrmProvider = {
    app: 'hubspot',
    async getContact(_, id) {
      lookups.push(`id ${id}`)
      return contacts.find(c => c.id === id) ?? null
    },
    async findContactByPhone(_, phone) {
      lookups.push(`phone ${phone}`)
      return contacts.find(c => c.phone === phone) ?? null
    },
    async findContactByEmail(_, email) {
      lookups.push(`email ${email}`)
      return contacts.find(c => c.email === email) ?? null
    },
    async createContact(_, fields) {
      const created = contact(`new-${contacts.length + 1}`, fields)
      contacts.push(created)
      return created
    },
    async fillContact(_, id, fields) {
      const existing = contacts.find(c => c.id === id)
      if (!existing) throw new Error(`Unknown contact ${id}`)
      Object.assign(existing, fields)
      fills.push({ id, fields })
    },
    async logCall(_, id, finished) {
      steps.push(`log ${finished.callId} on ${id}`)
      return 'activity-1'
    },
  }
  return { crm, contacts, lookups, fills, steps }
}

describe('pushCallToCrm', () => {
  it('uses the linked record without searching by phone or email', async () => {
    const { crm, lookups, steps } = fakeCrm(contact('linked'), contact('other', { phone: call.callerNumber }))
    await pushCallToCrm(crm, token, { ...call, linkedRecordId: 'linked' })
    expect(lookups).toEqual(['id linked'])
    expect(steps).toEqual(['log call-1 on linked'])
  })

  it('falls back to phone before email when the linked record is gone', async () => {
    const { crm, contacts, lookups, steps } = fakeCrm(
      contact('by-email', { email: call.caller.email }),
      contact('by-phone', { phone: call.callerNumber }),
    )
    await pushCallToCrm(crm, token, { ...call, linkedRecordId: 'gone' })
    expect(lookups).toEqual(['id gone', `phone ${call.callerNumber}`])
    expect(contacts).toHaveLength(2)
    expect(steps).toEqual(['log call-1 on by-phone'])
  })

  it('matches by email when the phone misses and fills only empty fields', async () => {
    const { crm, contacts, lookups, fills, steps } = fakeCrm(
      contact('existing', {
        email: call.caller.email,
        firstName: 'Dee',
        company: 'Brightwater',
      }),
    )
    await pushCallToCrm(crm, token, call)
    expect(lookups).toEqual([`phone ${call.callerNumber}`, `email ${call.caller.email}`])
    expect(contacts).toHaveLength(1)
    expect(fills).toEqual([{ id: 'existing', fields: { phone: call.caller.phone } }])
    expect(steps).toEqual(['log call-1 on existing'])
  })

  it('logs the call without filling empty fields when filling is off', async () => {
    const existing = contact('existing', { phone: call.callerNumber })
    const { crm, contacts, fills, steps } = fakeCrm({ ...existing })
    await pushCallToCrm(crm, token, call, {}, { createContacts: true, fillFields: false })
    expect(contacts).toEqual([existing])
    expect(fills).toEqual([])
    expect(steps).toEqual(['log call-1 on existing'])
  })

  it('stops before filling or logging if saving the matched record fails', async () => {
    const { crm, fills, steps } = fakeCrm(contact('existing', { phone: call.callerNumber }))
    const failure = new Error('Could not save record')
    const push = pushCallToCrm(crm, token, call, {
      onRecord: async () => {
        throw failure
      },
    })
    await expect(push).rejects.toBe(failure)
    expect(fills).toEqual([])
    expect(steps).toEqual([])
  })

  it('skips an unmatched caller without creating or logging when creation is off', async () => {
    const { crm, contacts, steps } = fakeCrm()
    const push = pushCallToCrm(crm, token, call, {}, { createContacts: false, fillFields: true })
    await expect(push).rejects.toBeInstanceOf(PushSkipped)
    await expect(push).rejects.toMatchObject({ reason: 'no_contact' })
    expect(contacts).toEqual([])
    expect(steps).toEqual([])
  })

  it('cannot create a contact for a withheld number without an email', async () => {
    const { crm, contacts, steps } = fakeCrm()
    const push = pushCallToCrm(crm, token, {
      ...call,
      callerNumber: 'anonymous',
      caller: { ...call.caller, phone: 'anonymous', email: null },
    })
    await expect(push).rejects.toBeInstanceOf(AppError)
    await expect(push).rejects.toMatchObject({ app: crm.app, kind: 'invalid' })
    expect(contacts).toEqual([])
    expect(steps).toEqual([])
  })

  it('creates one contact and reports the record before logging and the activity afterwards', async () => {
    const { crm, contacts, steps } = fakeCrm()
    const result = await pushCallToCrm(crm, token, call, {
      onRecord: async id => void steps.push(`record ${id}`),
      onLogged: async id => void steps.push(`logged ${id}`),
    })
    expect(contacts).toEqual([
      {
        id: 'new-1',
        firstName: 'Dana',
        lastName: 'Whitfield',
        email: call.caller.email,
        phone: call.caller.phone,
        company: call.caller.company,
      },
    ])
    expect(steps).toEqual(['record new-1', 'log call-1 on new-1', 'logged activity-1'])
    expect(result).toEqual({ recordId: 'new-1', activityId: 'activity-1' })
  })
})

describe('callNoteHtml', () => {
  it('escapes HTML in the summary and next steps', () => {
    const html = callNoteHtml({ ...call, summary: 'Leak <hot> & "cold"', nextSteps: ['Bring <valve> & "seal"'] })
    expect(html).toContain('<p>Leak &lt;hot&gt; &amp; &quot;cold&quot;</p>')
    expect(html).toContain('<li>Bring &lt;valve&gt; &amp; &quot;seal&quot;</li>')
  })
})
