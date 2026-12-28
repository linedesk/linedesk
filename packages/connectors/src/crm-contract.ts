// The contract every CrmProvider adapter has to meet, run by each adapter's test file
// against its own mocked HTTP.
import { describe, expect, it } from 'vitest'
import type { CrmFields, CrmProvider } from './crm.ts'
import { type AppId, AppError, type FinishedCall, type TokenSource } from './types.ts'

/** The contact a mocked CRM starts with. */
export const CONTACT_ID = '77'
/** A contact that was deleted in the CRM. */
export const GONE_ID = '66'
/** The contact a mocked CRM creates. */
export const CREATED_ID = '78'
/** The call a mocked CRM logs. */
export const CALL_ID = '9001'

// No company: Shopify and Zoho keep it outside the contact, so their adapters do not write it.
const dana = {
  firstName: 'Dana',
  lastName: 'Whitfield',
  email: 'dana@brightwater.example',
  phone: '+15035550142',
  company: null,
}
const sam = {
  firstName: 'Sam',
  lastName: 'Patel',
  email: 'sam@brightwater.example',
  phone: '+15035550177',
  company: null,
}

const call: FinishedCall = {
  callId: 'call-1',
  direction: 'in',
  callerNumber: dana.phone,
  businessNumber: '+15035550100',
  startedAt: '2026-11-16T15:00:00.000Z',
  durationSec: 125,
  title: 'Leaking water heater',
  summary: 'Water heater leaks in the basement.',
  nextSteps: ['Call back with a time'],
  callUrl: 'https://app.example/#call/call-1',
  caller: {
    name: 'Dana Whitfield',
    email: dana.email,
    company: null,
    phone: dana.phone,
  },
  linkedRecordId: null,
  urgent: false,
  labels: {
    nextSteps: 'Next steps',
    openCall: 'Open the call in Linedesk',
    caller: 'Caller',
    number: 'Number',
    urgent: 'Urgent',
    when: 'Nov 16, 2026, 7:00 AM',
  },
}

/** `loggedCallId` is the id `logCall` has to return. */
type MockedCrm = { crm: CrmProvider; token: TokenSource; loggedCallId: string }

/** The adapter over a mocked CRM that holds `contact`; with `failureStatus`, every request fails with it. */
type Make = (contact: CrmFields, failureStatus?: number) => MockedCrm

async function expectAuthError(request: Promise<unknown>, app: AppId, status: number): Promise<void> {
  const error = await request.catch(reason => reason)

  expect(error).toBeInstanceOf(AppError)
  expect(error).toMatchObject({ app, kind: 'auth', status })
}

export function describeCrmContract(name: AppId, make: Make) {
  describe(`${name} CRM contract`, () => {
    it('reads a contact; one that is gone is null', async () => {
      const { crm, token } = make(dana)

      const contact = await crm.getContact(token, CONTACT_ID)
      const goneContact = await crm.getContact(token, GONE_ID)

      expect(contact).toEqual({ id: CONTACT_ID, ...dana })
      expect(goneContact).toBeNull()
    })

    it('finds a contact by phone; an unknown phone is null', async () => {
      const { crm, token } = make(dana)

      const contact = await crm.findContactByPhone(token, dana.phone)
      const unknownContact = await crm.findContactByPhone(token, sam.phone)

      expect(contact).toEqual({ id: CONTACT_ID, ...dana })
      expect(unknownContact).toBeNull()
    })

    it('finds a contact by email; an unknown email is null', async () => {
      const { crm, token } = make(dana)

      const contact = await crm.findContactByEmail(token, dana.email)
      const unknownContact = await crm.findContactByEmail(token, sam.email)

      expect(contact).toEqual({ id: CONTACT_ID, ...dana })
      expect(unknownContact).toBeNull()
    })

    it('creates a contact, which is then found', async () => {
      const { crm, token } = make(dana)

      const createdContact = await crm.createContact(token, sam)
      const foundContact = await crm.findContactByPhone(token, sam.phone)

      expect(createdContact).toEqual({ id: CREATED_ID, ...sam })
      expect(foundContact).toEqual(createdContact)
    })

    it.each([
      {
        field: 'name',
        empty: {
          firstName: null,
          lastName: null,
        },
        given: {
          firstName: dana.firstName,
          lastName: dana.lastName,
        },
      },
      {
        field: 'email',
        empty: {
          email: null,
        },
        given: {
          email: dana.email,
        },
      },
      {
        field: 'phone',
        empty: {
          phone: null,
        },
        given: {
          phone: dana.phone,
        },
      },
    ])('fills the $field and leaves the other fields', async ({ empty, given }) => {
      const { crm, token } = make({ ...dana, ...empty })

      await crm.fillContact(token, CONTACT_ID, given)
      const filledContact = await crm.getContact(token, CONTACT_ID)

      expect(filledContact).toEqual({ id: CONTACT_ID, ...dana })
    })

    it('logs a call on the contact and returns its id', async () => {
      const { crm, token, loggedCallId } = make(dana)

      const callId = await crm.logCall(token, CONTACT_ID, call)

      expect(callId).toBe(loggedCallId)
    })

    it.each([401, 403])('a %i is an auth error for every request', async status => {
      const { crm, token } = make(dana, status)

      await expectAuthError(crm.getContact(token, CONTACT_ID), name, status)
      await expectAuthError(crm.findContactByPhone(token, dana.phone), name, status)
      await expectAuthError(crm.findContactByEmail(token, dana.email), name, status)
      await expectAuthError(crm.createContact(token, sam), name, status)
      await expectAuthError(crm.fillContact(token, CONTACT_ID, { email: dana.email }), name, status)
      await expectAuthError(crm.logCall(token, CONTACT_ID, call), name, status)
    })
  })
}
