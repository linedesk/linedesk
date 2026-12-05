// The page's Start test call button next to the side panel (TestCallPanel): after a call the panel has Call again, so
// this button keeps its own name and there are never two "Call again" buttons on the page.
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { TestCallButton, type TestCallSession } from './TestCall.tsx'

const session = (phase: TestCallSession['phase']) =>
  ({ phase, blockedReason: null, start: () => {} }) as unknown as TestCallSession

test('the button keeps "Start test call" after a call: Call again is the panel\'s', () => {
  for (const phase of ['idle', 'ended'] as const) {
    const html = renderToStaticMarkup(<TestCallButton session={session(phase)} />)
    expect(html).toContain('Start test call')
    expect(html).not.toContain('Call again')
  }
  // During the call it stays greyed: the panel has Hang up.
  expect(renderToStaticMarkup(<TestCallButton session={session('live')} />)).toMatch(/<button[^>]*disabled/)
})
