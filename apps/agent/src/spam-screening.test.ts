import { describe, expect, it, vi } from 'vitest'
import { spamLikely, warnIfNoSipHeaders } from './spam-screening.ts'

describe('warnIfNoSipHeaders', () => {
  it('warns once per worker when a call comes without SIP headers', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnIfNoSipHeaders({ 'sip.phoneNumber': '+15035550186', 'sip.h.from': '<sip:+15035550186@sip.telnyx.com>' })
    expect(warn).not.toHaveBeenCalled()
    warnIfNoSipHeaders({ 'sip.phoneNumber': '+15035550123' })
    warnIfNoSipHeaders({ 'sip.phoneNumber': '+15035550124' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toMatch(/setup-sip/)
    warn.mockRestore()
  })
})

describe('spamLikely', () => {
  it("is the flag of Telnyx's call screening", () => {
    expect(spamLikely({ 'sip.h.x-telnyx-call-screening': 'SPAM LIKELY' })).toBe(true)
    expect(spamLikely({ 'sip.h.from': '"SPAM LIKELY" <sip:+15035550123@sip.telnyx.com>' })).toBe(false)
    expect(spamLikely({})).toBe(false)
  })
})
