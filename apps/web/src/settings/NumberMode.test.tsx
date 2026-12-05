// Settings › Phone numbers: how calls reach a number's assistant, asked as the phone step asks it (LIN-958): which
// number the customers call, then (kept) how the calls get here, then (forwarded) which calls.
import type { PhoneNumber } from '@linedesk/db/types'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { modeFor, NumberModeField } from './NumberMode.tsx'

type Mode = PhoneNumber['mode']

const field = (mode: Mode, extra: { ported?: boolean; name?: string } = {}) =>
  renderToStaticMarkup(
    <NumberModeField
      mode={mode}
      e164="+15035550142"
      name={extra.name ?? 'Maya'}
      disabled={false}
      ported={extra.ported}
      onChange={() => {}}
    />,
  )

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')

// The titles of the picked radios, in order.
const picked = (html: string) => [...html.matchAll(/class="k-radio on"[\s\S]*?<b>([^<]+)<\/b>/g)].map(m => m[1])

describe('the questions', () => {
  test('a forwarded number: keep your number, forward, which calls', () => {
    const html = field('forward_conditional')
    expect(text(html)).toContain('Which number your customers call')
    expect(text(html)).toContain('How do the calls get to Maya?')
    expect(text(html)).toContain('Which calls go to Maya?')
    expect(picked(html)).toEqual(['Keep your number', 'Forward your calls', 'The calls you miss'])
    expect(picked(field('forward_all'))).toEqual(['Keep your number', 'Forward your calls', 'All calls'])
  })

  test('a number given out asks nothing more and names the number', () => {
    const html = field('new')
    expect(picked(html)).toEqual(['Give out this number'])
    expect(text(html)).toContain('Customers dial +1 503 555 0142 itself')
    expect(text(html)).not.toContain('Which calls go to Maya?')
  })

  test('a ported number: kept, moved here, no forwarding question', () => {
    const html = field('ported')
    expect(picked(html)).toEqual(['Keep your number', 'Your number moved here'])
    expect(text(html)).not.toContain('Which calls go to Maya?')
  })

  test('a number just bought is not asked whether it moved here', () => {
    expect(text(field('forward_conditional', { ported: false }))).not.toContain('Your number moved here')
  })

  test("names the number's assistant", () => {
    expect(text(field('forward_all', { name: 'Leo' }))).toContain('Which calls go to Leo?')
  })

  test('says that changing it does not reroute calls', () => {
    expect(text(field('new'))).toContain("Changing this here doesn't reroute any calls.")
  })
})

describe('the mode an answer sets', () => {
  test('keep or give out', () => {
    expect(modeFor('forward_all', { way: 'this' })).toBe('new')
    expect(modeFor('ported', { way: 'this' })).toBe('new')
    // Kept again: forwarding, the calls of the pick-up choice.
    expect(modeFor('new', { way: 'keep' })).toBe('forward_conditional')
    expect(modeFor('new', { way: 'keep' }, 'forward_all')).toBe('forward_all')
  })

  test('how and which calls', () => {
    expect(modeFor('forward_all', { route: 'ported' })).toBe('ported')
    expect(modeFor('ported', { route: 'forward' }, 'forward_all')).toBe('forward_all')
    expect(modeFor('forward_conditional', { calls: 'all' })).toBe('forward_all')
    expect(modeFor('forward_all', { calls: 'missed' })).toBe('forward_conditional')
    // The calls stay what they were when only the way changes back and forth.
    expect(modeFor('forward_all', { way: 'keep' })).toBe('forward_all')
  })
})
