// The number card on Workspace settings › Phone numbers and on Assistant › Phone (LIN-852): the sentence, Forwarding,
// how calls reach the assistant's number, and Answered by only on the workspace's list.
import type { PhoneNumber } from '@linedesk/db/types'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../phoneCountry.ts', () => ({ useDefaultPhoneCountry: () => 'US' }))
// The workspace's national format (staging run 2026-12-05: the card wrote the number with its country code).
vi.mock('../workspaceLocale.ts', () => ({
  usePhoneFormat: () => (e164: string) => `(${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}`,
}))
vi.mock('./settings-api.ts', () => ({ readAction: vi.fn(() => new Promise(() => {})), useWriteAction: () => vi.fn() }))
vi.mock('../store.tsx', () => ({ useRun: () => vi.fn() }))
vi.mock('../inbox/GoLiveChecklist.tsx', () => ({ refreshGoLiveChecklist: vi.fn() }))

const { NumberCard } = await import('./NumberCard.tsx')

const maya = { id: 'as_1', name: 'Maya' } as never
const leo = { id: 'as_2', name: 'Leo' } as never
const number = {
  id: 'pn_1',
  e164: '+15035550142',
  mode: 'forward_conditional',
  carrier_account: 'install',
  forwarded_from: '+15035550100',
  verified_at: '2026-11-24T10:00:00.000Z',
  created_at: '2026-11-20T10:00:00.000Z',
  purchased: true,
  assistant_id: 'as_1',
} as PhoneNumber

const render = (answeredBy: boolean, n: PhoneNumber = number) =>
  renderToStaticMarkup(
    <NumberCard
      number={n}
      assistant={maya}
      assistants={[maya, leo]}
      canEdit
      answeredBy={answeredBy}
      menu={[]}
      onManage={() => {}}
    />,
  )

describe('the number card', () => {
  test('says how calls reach the assistant, the forwarding state and the way in', () => {
    const html = render(true)
    expect(html).toContain('Calls you miss on your number (503) 555-0100 go to Maya.')
    expect(html).toContain('Works · checked Nov 24')
    expect(html).toContain('How calls reach Maya&#x27;s number')
    expect(html).toContain('Answered by')
  })

  test("on the assistant's own page there is no Answered by", () => {
    expect(render(false)).not.toContain('Answered by')
  })

  test('a number customers dial itself has no Forwarding row', () => {
    const html = render(false, { ...number, mode: 'new' })
    expect(html).toContain('Callers dial (503) 555-0142. Maya answers.')
    expect(html).not.toContain('Forwarding')
  })
})
