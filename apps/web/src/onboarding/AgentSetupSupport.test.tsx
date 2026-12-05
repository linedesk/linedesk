// Support access: an instance admin signed in as a workspace owner sees the owner's agent setup page as they do,
// read-only: the note says so, the link step and the checklist are one disabled fieldset, and a link this browser
// kept for the same workspace is never shown.
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { ImpersonatingContext } from '../supportAccess.ts'
import { AgentSetup } from './AgentSetup.tsx'

const page = (support: boolean) =>
  renderToStaticMarkup(
    <ImpersonatingContext.Provider value={support}>
      <AgentSetup scope="workspace" active={{ id: 'ws_1', account: 'u_1' }} onManual={() => {}} onDone={() => {}} />
    </ImpersonatingContext.Provider>,
  )

test('during support access the owner page shows read-only, with the note', () => {
  const html = page(true)
  expect(html).toContain('Read-only while you are signed in as another user')
  expect(html).toContain('only they make or end a link')
  expect(html.match(/<fieldset class="support-readonly" disabled/g)).toHaveLength(2)
})

test('the owner themselves: no note, nothing disabled', () => {
  const html = page(false)
  expect(html).not.toContain('Read-only while you are signed in as another user')
  expect(html).not.toMatch(/<fieldset[^>]*disabled/)
})
