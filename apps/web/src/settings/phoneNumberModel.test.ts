import type { ForwardingCheckView } from '@linedesk/actions'
import { describe, expect, test } from 'vitest'
import {
  assistantCallState,
  dialLine,
  forwardingState,
  numberSentence,
  wayValue,
  worksText,
} from './phoneNumberModel.ts'

const number = {
  id: 'pn_1',
  e164: '+15035550142',
  mode: 'forward_conditional' as const,
  carrier_account: 'install' as const,
  forwarded_from: '+15035550100',
  verified_at: null as string | null,
  created_at: '2026-11-20T10:00:00.000Z',
}

const check = (over: Partial<ForwardingCheckView> = {}): ForwardingCheckView => ({
  id: 'fwc_1',
  phoneNumberId: 'pn_1',
  businessNumber: '+15035550100',
  status: 'works',
  detail: null,
  ringSeconds: 12,
  simulated: false,
  startedAt: '2026-11-25T10:00:00.000Z',
  finishedAt: '2026-11-25T10:00:30.000Z',
  ...over,
})

describe('the sentence per number', () => {
  test('forwarding missed calls names the business number and the assistant, then how', () => {
    expect(numberSentence(number, 'Maya')).toEqual({
      title: 'Calls you miss on your number +1 503 555 0100 go to Maya.',
      how: "Your number forwards them to Maya's number +1 503 555 0142.",
    })
  })

  test('without a number a check saw it says "your number"; Test forwarding asks for it', () => {
    // Staging run 2026-12-05: "Add your number to test forwarding." although the owner had given a phone in step 1.
    // That phone is not taken as the forwarding line (often a main or cell number); the Forwarding row's test asks.
    expect(numberSentence({ ...number, forwarded_from: null }, 'Maya')).toEqual({
      title: 'Calls you miss on your number go to Maya.',
      how: "Your number forwards them to Maya's number +1 503 555 0142.",
    })
    expect(numberSentence({ ...number, mode: 'forward_all', forwarded_from: null }, 'Leo').title).toBe(
      'Every call to your number goes to Leo.',
    )
  })

  test('forwarding every call', () => {
    expect(numberSentence({ ...number, mode: 'forward_all' }, 'Leo')).toEqual({
      title: 'Every call to your number +1 503 555 0100 goes to Leo.',
      how: "Your number forwards them to Leo's number +1 503 555 0142. It doesn't ring you.",
    })
  })

  test("numbers are written the workspace's way when a format is given", () => {
    const national = (e164: string) => (e164 === '+15035550100' ? '(503) 555-0100' : '(503) 555-0142')
    expect(numberSentence(number, 'Maya', national)).toEqual({
      title: 'Calls you miss on your number (503) 555-0100 go to Maya.',
      how: "Your number forwards them to Maya's number (503) 555-0142.",
    })
    expect(dialLine({ ...number, mode: 'new' }, national)).toBe('Callers dial (503) 555-0142')
  })

  test('a number customers dial itself, a ported one and the own phone system', () => {
    expect(numberSentence({ ...number, mode: 'new', e164: '+15035550199' }, 'Leo')).toEqual({
      title: 'Callers dial +1 503 555 0199. Leo answers.',
      how: 'A number of its own, for your website and ads.',
    })
    expect(numberSentence({ ...number, mode: 'ported' }, 'Maya').title).toBe(
      'Callers dial +1 503 555 0142. Maya answers.',
    )
    expect(numberSentence({ ...number, mode: 'new', carrier_account: 'sip' }, 'Maya')).toEqual({
      title: 'Your phone system sends calls to +1 503 555 0142. Maya answers.',
      how: 'Your own phone system decides which calls it sends.',
    })
  })

  test('the way in a few words', () => {
    expect(wayValue(number)).toBe('You answer first')
    expect(wayValue({ ...number, mode: 'forward_all' })).toBe('Every call forwards')
    expect(wayValue({ ...number, mode: 'new' })).toBe('Customers dial it')
    expect(wayValue({ ...number, carrier_account: 'sip' })).toBe('Own phone system')
  })
})

describe('the overview line: the number customers dial', () => {
  test('the business number for forwarding, else the number itself', () => {
    expect(dialLine(number)).toBe('Calls you miss on your number +1 503 555 0100')
    expect(dialLine({ ...number, mode: 'forward_all' })).toBe('Every call to your number +1 503 555 0100')
    expect(dialLine({ ...number, forwarded_from: null })).toBe('Calls you miss on your number')
    expect(dialLine({ ...number, mode: 'new' })).toBe('Callers dial +1 503 555 0142')
  })
})

describe('whether forwarding was seen to work', () => {
  test('a number that does not forward has no forwarding row', () => {
    expect(forwardingState({ ...number, mode: 'new' }, null)).toEqual({ kind: 'none' })
    expect(forwardingState({ ...number, carrier_account: 'sip' }, null)).toEqual({ kind: 'none' })
  })

  test('unchecked until a real check proves it', () => {
    expect(forwardingState(number, null)).toEqual({ kind: 'unchecked' })
  })

  test('works since the check', () => {
    expect(forwardingState({ ...number, verified_at: '2026-11-24T10:00:00.000Z' }, null)).toEqual({
      kind: 'works',
      at: '2026-11-24T10:00:00.000Z',
    })
    // A check that just worked shows before the synced number has its verified_at.
    expect(forwardingState(number, check())).toMatchObject({ kind: 'works' })
  })

  test('testing while the check calls; a simulated check proves nothing', () => {
    expect(forwardingState(number, check({ status: 'dialing', finishedAt: null }))).toEqual({ kind: 'testing' })
    expect(forwardingState(number, check({ simulated: true }))).toEqual({ kind: 'unchecked' })
  })

  test('a failed check newer than the proof says so; an older one does not', () => {
    const failed = check({ status: 'rang_through', startedAt: '2026-11-25T10:00:00.000Z' })
    expect(forwardingState({ ...number, verified_at: '2026-11-24T10:00:00.000Z' }, failed)).toEqual({
      kind: 'failed',
      check: failed,
    })
    expect(forwardingState({ ...number, verified_at: '2026-11-26T10:00:00.000Z' }, failed)).toMatchObject({
      kind: 'works',
    })
    // The check failed and a call came in later (us-57): still failed, the call may have been dialled straight.
    expect(forwardingState(number, failed)).toEqual({ kind: 'failed', check: failed })
  })

  test('"Works · checked Nov 24"', () => {
    expect(worksText({ kind: 'works', at: '2026-11-24T10:00:00.000Z' })).toBe('Works · checked Nov 24')
  })
})

describe("the overview's state per assistant", () => {
  test('no number yet', () => {
    expect(assistantCallState([], 'answering')).toEqual({ kind: 'noNumber' })
  })

  test('"Forwarding not checked" wins while a forwarding number has no proof, naming that number', () => {
    const checked = { ...number, id: 'pn_ok', verified_at: '2026-11-24T10:00:00.000Z' }
    const open = { ...number, id: 'pn_open', e164: '+15035550160' }
    expect(assistantCallState([checked, open], 'answering')).toEqual({ kind: 'unchecked', numberId: 'pn_open' })
    expect(assistantCallState([open], 'failing')).toEqual({ kind: 'unchecked', numberId: 'pn_open' })
  })

  test('else whether calls are answered', () => {
    const own = [{ ...number, mode: 'new' as const }]
    expect(assistantCallState(own, 'answering')).toEqual({ kind: 'answering' })
    expect(assistantCallState(own, 'notAnswering')).toEqual({ kind: 'cannotAnswer', failing: false })
    expect(assistantCallState(own, 'failing')).toEqual({ kind: 'cannotAnswer', failing: true })
    expect(assistantCallState(own, 'unknown')).toEqual({ kind: 'unknown' })
  })
})
