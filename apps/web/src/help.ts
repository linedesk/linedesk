// The help center (docs/help/<key>.md, shown at linedesk.ai/help/<key>): the one list of articles the app links to
// ("Learn more"). A key here must have its file in docs/help (help.test.ts). A white-label partner's clients see no
// Linedesk (docs/white-label.md), so under a partner's brand the app shows no help links, except in Partner settings,
// which only the partner's own team sees. On a self-hosted server the link carries the server's address (?app=), so
// the article's links into the app open this server instead of Linedesk Cloud.
import type { Branding } from '@linedesk/actions'
import { currentBrand, useBrand } from './brand.ts'

export const HELP_BASE = 'https://linedesk.ai/help'

export const HELP_ARTICLES = [
  // Use Linedesk (docs/help/)
  'how-linedesk-answers-calls',
  'sign-up-and-setup',
  'setup-with-ai-agent',
  'test-call',
  'go-live-checklist',
  'greeting-and-languages',
  'business-info',
  'voice',
  'rules-and-ai-disclosure',
  'silence-and-hanging-up',
  'more-assistants',
  'transfers',
  'booking',
  'connect-calendar',
  'hours-and-holidays',
  'in-call-sms',
  'outbound-calls',
  'inbox',
  'call-details',
  'reminders',
  'assign-calls',
  'spam-and-blocking',
  'listen-and-take-over',
  'contacts',
  'insights',
  'keyboard-shortcuts',
  'phone-numbers',
  'forward-your-number',
  'own-phone-system',
  'call-emails',
  'notifications',
  'integrations',
  'zapier-make-n8n',
  'crm-apps',
  'shopify-and-slack',
  'microsoft-teams',
  'support-mail',
  'connect-ai-agent',
  'team-and-roles',
  'recordings-and-export',
  'plans-and-billing',
  'sign-in-and-security',
  'mobile-and-desktop-apps',
  'leave-or-delete-workspace',
  // Partners (docs/help/partners/): linked from Partner settings only
  'partners/how-it-works',
  'partners/activate',
  'partners/setup-with-ai-agent',
  'partners/clients',
  'partners/usage-limits',
  'partners/support-clients',
  'partners/brand',
  'partners/domain',
  'partners/email-sender',
  'partners/ai-keys',
  'partners/team',
  'partners/partner-bill',
  // Developers and self-host (docs/help/developers/): the ones the app links to
  'developers/requirements',
  'developers/install',
  'developers/first-admin',
  'developers/phone-carrier',
  'developers/speech-ai-voice',
  'developers/email',
  'developers/sign-in-providers',
  'developers/recordings-storage',
  'developers/domain-and-https',
  'developers/bill-your-workspaces',
  'developers/troubleshooting',
  'developers/api',
  'developers/mcp',
  'developers/webhooks',
  'developers/outbound-calls-api',
] as const
export type HelpArticle = (typeof HELP_ARTICLES)[number]

const CLOUD_ORIGIN = 'https://app.linedesk.ai'
/** This app's address; Linedesk Cloud's where there is no window (tests that render without a browser). */
const appOrigin = (): string => (typeof window === 'undefined' ? CLOUD_ORIGIN : window.location.origin)

/**
 * The article's address, or null where no help link shows (a white-label partner's brand, outside Partner settings).
 * `origin`: this app's address; anything but Linedesk Cloud goes along as ?app=.
 */
export const helpUrl = (
  article: HelpArticle,
  brand: Pick<Branding, 'partner'>,
  { origin = CLOUD_ORIGIN, partnerArea = false }: { origin?: string; partnerArea?: boolean } = {},
): string | null => {
  if (brand.partner && !partnerArea) return null
  const url = `${HELP_BASE}/${article}`
  return origin === CLOUD_ORIGIN ? url : `${url}?app=${encodeURIComponent(origin)}`
}

/** Partner articles (partners/…) are linked only from Partner settings, so they show under the partner's brand too. */
export const useHelpUrl = (article: HelpArticle | undefined): string | null => {
  const brand = useBrand()
  if (!article) return null
  return helpUrl(article, brand, { origin: appOrigin(), partnerArea: article.startsWith('partners/') })
}

/** The help center's start page (Help menu › Documentation, ⌘K), or null under a white-label partner's brand. */
export const helpHomeUrl = (brand: Pick<Branding, 'partner'> = currentBrand()): string | null => {
  if (brand.partner) return null
  const origin = appOrigin()
  return origin === CLOUD_ORIGIN ? HELP_BASE : `${HELP_BASE}?app=${encodeURIComponent(origin)}`
}

export const useHelpHomeUrl = (): string | null => helpHomeUrl(useBrand())
