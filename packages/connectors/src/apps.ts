import { createHubSpotConnector, createHubSpotOAuth } from './hubspot.ts'
import { createJobberConnector, createJobberOAuth } from './jobber.ts'
import { createShopifyConnector, createShopifyOAuth } from './shopify.ts'
import { createSlackConnector, createSlackOAuth } from './slack.ts'
import { createTeamsConnector } from './teams.ts'
import type { AppConnector, AppId, AppOAuth, OAuthClient } from './types.ts'
import { createZohoConnector, createZohoOAuth } from './zoho.ts'

/**
 * Every connected app, by id. A new app: add its id to APP_IDS, write `<app>.ts` with its OAuth and
 * connector (a CRM implements CrmProvider and reuses pushCallToCrm; an app that only posts, like Slack or Teams,
 * implements pushCall itself), and add it here.
 */
const APPS: Record<AppId, { oauth?: (client: OAuthClient) => AppOAuth; connector: () => AppConnector }> = {
  hubspot: { oauth: client => createHubSpotOAuth(client), connector: () => createHubSpotConnector() },
  slack: { oauth: client => createSlackOAuth(client), connector: () => createSlackConnector() },
  jobber: { oauth: client => createJobberOAuth(client), connector: () => createJobberConnector() },
  shopify: { oauth: client => createShopifyOAuth(client), connector: () => createShopifyConnector() },
  zoho: { oauth: client => createZohoOAuth(client), connector: () => createZohoConnector() },
  teams: { connector: () => createTeamsConnector() },
}

export const appOAuth = (id: AppId, client: OAuthClient): AppOAuth | null => APPS[id].oauth?.(client) ?? null
export const appConnector = (id: AppId): AppConnector => APPS[id].connector()
