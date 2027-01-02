// The loading standard (docs/design-principles.md rule 15), checked over the web app's source so a new screen can't
// quietly miss it: no "Loading…" text, spinners only in buttons the user pressed, and every component that reads data
// uses the shared loading states (ui/LoadStates.tsx) unless it is listed below with the reason it needs none.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { expect, test } from 'vitest'

const SRC = join(import.meta.dirname, '..')

function sources(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [relative(SRC, path).split(sep).join('/')]
      : []
  })
}
const files = sources().map(path => ({ path, text: readFileSync(join(SRC, path), 'utf8') }))
/** The source without comments, so a comment that names the rule ("no Loading… text") doesn't count. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

test('no "Loading…" text anywhere: skeletons show that something loads, screen readers get aria-busy', () => {
  // The boot screen before the session is known is the rule's one exception (store.tsx BootScreen).
  const allowed = new Set(['store.tsx'])
  const found = files.filter(f => !allowed.has(f.path) && /Loading(…|\.\.\.)/.test(code(f.text))).map(f => f.path)
  expect(found, 'Use Loading/Skeleton* from ui/LoadStates.tsx, or keep a pressed button busy (Button busy)').toEqual([])
})

/**
 * Where a bare <Spinner /> may stand, and how often: inside a button the user pressed (sign-in, passkey, create
 * workspace), the StatusMark "being checked" state, the kit's Button `busy`, and the setup page's "Waiting for your
 * agent" (a process the admin started, not page data). Page data never gets a spinner.
 */
const SPINNERS: Record<string, number> = {
  'ui/kit.tsx': 1,
  'ui/StatusMark.tsx': 1,
  // The cards before setup (sign-in, sign-up, invitations) wait for the server's first answer, like the boot screen:
  // their one wait line (WaitLine), never a skeleton of data (onboarding harmony audit T1, 2026-11-18).
  'shell/SignedInAuthPage.tsx': 1,
  // Send code and the passkey: their own three-column layout (mark, label, Last used), so not the kit's Button. Every
  // other button on the sign-in and sign-up cards is Button busy (ui/kit.tsx).
  'Login.tsx': 2,
  // "Waiting for your agent" under the link's steps: the page watching for the agent, a running line like the mail
  // review's, not page data (LIN-762).
  'onboarding/AgentSetup.tsx': 1,
  // The mail review the owner started runs for minutes in the background: its running line, not page data (LIN-643).
  'integrations/MailReview.tsx': 1,
  // "Test the connection" on the own phone system page: the user pressed it, and it waits up to two minutes for a test
  // call to arrive; a running line, not page data (LIN-960).
  'settings/OwnPhoneSystem.tsx': 1,
}

test('spinners only in buttons the user pressed, never for page data', () => {
  const counts = Object.fromEntries(
    files.map(f => [f.path, (code(f.text).match(/<Spinner\b/g) ?? []).length] as const).filter(([, n]) => n > 0),
  )
  expect(counts, 'A spinner for page data: use a skeleton (ui/LoadStates.tsx) instead').toEqual(SPINNERS)
})

/**
 * Components that read data (useQuery, useLoadState) but show nothing that is always there while it loads, so
 * they need no skeleton. Everything else that reads data uses ui/LoadStates.tsx, directly or through a shared part
 * that draws its skeleton (SKELETON_PARTS). A new entry needs a reason that holds: "always shown" means it gets a
 * skeleton of its shape.
 */
const NO_SKELETON_NEEDED: Record<string, string> = {
  'Login.tsx': 'the sign-in page has its own connecting state before the methods are known (boot)',
  'admin/NeedsYou.tsx': 'the card shows only when something waits for an admin; the overview below works at once',
  'admin/Providers.tsx': 'the walkthrough button is off on Cloud, so it is not always shown; the agent button is',
  'admin/ShopifySetups.tsx': 'shown only while a Shopify store waits for its own app',
  'call/EvaluationCard.tsx': 'shown only when the call has an evaluation, or for a test call',
  'integrations/available.tsx':
    'a hook and a note, no screen of its own: the pages that use it (catalog, app page, support email) draw the skeleton',
  'integrations/ShopifySetup.tsx': 'the not-connected Shopify card shows a short busy line until the request is read',
  'onboarding/InstanceSetup.tsx': 'the notes show only when a part of the server is missing or failing',
  'partner/ClientSettingsDialog.tsx':
    'the AI keys switch shows only once the partner connected a key; the limit works at once',
  'settings/NumberRequest.tsx':
    'the requests card shows only once a number request was sent; the form loads its own parts',
  'settings/CarrierNumberInput.tsx': 'the input works at once; the carrier numbers only add suggestions',
  'shell/BillingBanner.tsx': 'the billing line shows only when something about the bill needs the owner',
  'shell/WorkspaceSwitcher.tsx': 'shown only with more than one workspace or an invitation',
}

/**
 * Shared parts that draw the skeleton of what they show from ui/LoadStates.tsx: a component that reads data and shows
 * it through one of them uses the shared loading states. admin/FeatureLine.tsx: a line's state is null while it loads,
 * and the line draws the badge's skeleton (Server admin › Features, Sign-up & access, Call quality).
 */
const SKELETON_PARTS = ['FeatureLine.tsx']

test('every component that reads data uses the shared loading states, or says why it needs none', () => {
  const reading = files
    .filter(f => f.path.endsWith('.tsx') && f.path !== 'ui/LoadStates.tsx')
    .filter(f => /\buse(Query|LoadState)\(/.test(code(f.text)))
    .filter(f => !['LoadStates.tsx', ...SKELETON_PARTS].some(part => f.text.includes(`/${part}'`)))
    .map(f => f.path)
    .sort()
  expect(reading, 'Give its always-shown parts a skeleton (rule 15), or add it here with the reason').toEqual(
    Object.keys(NO_SKELETON_NEEDED).sort(),
  )
})
