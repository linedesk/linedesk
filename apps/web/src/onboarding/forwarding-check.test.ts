import { describe, expect, test } from 'vitest'
import {
  carrierWords,
  checkResultText,
  forwardingUnverified,
  lineText,
  lookupGuide,
  ownerPick,
} from './forwarding-check.ts'

describe('forwarding check results', () => {
  test('works says how long it rang, and has nothing more to do', () => {
    expect(checkResultText({ status: 'works', ringSeconds: 18, detail: null }, 'Maya')).toEqual({
      title: 'Calls you don’t answer reach Maya after about 18 seconds.',
      next: null,
      ok: true,
      tone: 'success',
    })
  })

  test('every other result has one next thing to try', () => {
    for (const status of [
      'rang_through',
      'answered',
      'busy',
      'unreachable',
      'forwards_elsewhere',
      'no_assistant',
      'not_checked',
    ] as const) {
      const text = checkResultText({ status, ringSeconds: null, detail: null }, 'Maya')
      expect(text.ok).toBe(false)
      expect(text.tone).not.toBe('success')
      expect(text.next).toBeTruthy()
    }
    expect(
      checkResultText(
        { status: 'not_checked', ringSeconds: null, detail: 'Could not check: no number to call from.' },
        'Maya',
      ).next,
    ).toMatch(/^Could not check: no number to call from\. Call your number/)
  })

  test('a simulated check (development carrier) never reads as verified', () => {
    expect(checkResultText({ status: 'works', ringSeconds: 3, detail: null, simulated: true }, 'Maya')).toEqual({
      title: 'Calls you don’t answer would reach Maya.',
      next: null,
      ok: false,
      tone: 'neutral',
    })
  })

  test('a line that does not forward missed calls offers forward-all and the assistant’s own number', () => {
    expect(checkResultText({ status: 'rang_through', ringSeconds: null, detail: null }, 'Maya').next).toMatch(
      /give out Maya’s number\.$/,
    )
    expect(checkResultText({ status: 'rang_through', ringSeconds: null, detail: null }, 'Maya').fixes).toEqual([
      'forward_all',
      'new',
    ])
    expect(checkResultText({ status: 'rang_through', ringSeconds: null, detail: null }, 'Maya', true).fixes).toBe(
      undefined,
    )
  })

  test('forward-all speaks of every call, not the unanswered ones', () => {
    expect(checkResultText({ status: 'works', ringSeconds: null, detail: null }, 'Maya', true).title).toBe(
      'Calls to your number reach Maya.',
    )
    expect(checkResultText({ status: 'rang_through', ringSeconds: null, detail: null }, 'Maya', true).next).toMatch(
      /forward-all code/,
    )
  })

  test('a looked-up name in capitals reads as a name; others stay', () => {
    expect(carrierWords('QWEST CORPORATION')).toBe('Qwest Corporation')
    expect(carrierWords('AT&T MOBILITY')).toBe('AT&T Mobility')
    expect(carrierWords('T-MOBILE USA, INC.')).toBe('T-Mobile USA, INC.')
    expect(carrierWords('Verizon Wireless')).toBe('Verizon Wireless')
  })

  test('the line reads carrier and type', () => {
    expect(lineText({ lineType: 'mobile', carrier: 'Verizon Wireless', carrierId: 'verizon', simulated: false })).toBe(
      'Verizon · mobile',
    )
    // The guide's name, not the lookup's (staging run 2026-12-05: "QWEST CORPORATION · landline" over CenturyLink).
    expect(
      lineText({ lineType: 'landline', carrier: 'QWEST CORPORATION', carrierId: 'centurylink', simulated: false }),
    ).toBe('CenturyLink (Lumen) · landline')
    // No guide (or only the catch-all one): the looked-up name, readable.
    expect(lineText({ lineType: 'landline', carrier: 'ZIPLY FIBER LLC', carrierId: null, simulated: false })).toBe(
      'Ziply Fiber LLC · landline',
    )
    expect(
      lineText({ lineType: 'landline', carrier: 'Ziply Fiber', carrierId: 'other-landline', simulated: false }),
    ).toBe('Ziply Fiber · landline')
    expect(lineText({ lineType: 'voip', carrier: null, carrierId: null, simulated: false })).toBe('phone system or app')
    expect(lineText({ lineType: 'unknown', carrier: null, carrierId: null, simulated: false })).toBeNull()
  })
})

describe('the carrier lookup and the guide the owner picked', () => {
  test('a pick saved without a source is the owner’s; one from a lookup is not', () => {
    expect(ownerPick('att-business', null)).toBe('att-business')
    expect(ownerPick('verizon', 'lookup')).toBeNull()
    expect(ownerPick(null, null)).toBeNull()
  })

  test('the lookup preselects while the owner has not picked by hand', () => {
    expect(lookupGuide('verizon', null)).toEqual({ preselect: 'verizon' })
  })

  test('the lookup never replaces a pick by hand: it suggests its carrier instead', () => {
    expect(lookupGuide('verizon', 'att-business')).toEqual({ suggest: 'verizon' })
    expect(lookupGuide('verizon', 'verizon')).toBeNull()
    expect(lookupGuide(null, 'att-business')).toBeNull()
    expect(lookupGuide(null, null)).toBeNull()
  })

  test('a forwarding number is unverified until a real check works; a call to it proves nothing (us-57)', () => {
    const n = { mode: 'forward_conditional' as const, verified_at: null }
    expect(forwardingUnverified(n)).toBe(true)
    expect(forwardingUnverified({ ...n, mode: 'forward_all' })).toBe(true)
    expect(forwardingUnverified({ ...n, verified_at: '2026-11-13T10:00:00Z' })).toBe(false)
    // A number callers dial directly has no forwarding to verify.
    expect(forwardingUnverified({ ...n, mode: 'new' })).toBe(false)
  })
})
