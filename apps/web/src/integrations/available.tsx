// The apps and support mailboxes this server can connect (integration.available, LIN-946): the catalog folds the
// others into "not on this server" and their pages say so instead of offering a Connect that can only fail.
import { connectableApps, type IntegrationAvailableData } from '@linedesk/actions'
import { T, useT } from '@linedesk/i18n/react'
import { useQuery } from '../cachedQuery.ts'
import { providerAudience } from '../providerAudience.ts'
import { callAction } from '../settings/settings-api.ts'
import { adminLink } from '../ui/AppLink.tsx'

export const INTEGRATIONS_AVAILABLE = 'integration.available'

const loadAvailable = () => callAction<IntegrationAvailableData>('integration.available')

/** When it cannot be read (an API of the release before): everything, as before this list existed. */
const EVERYTHING: IntegrationAvailableData = { apps: [...connectableApps], mail: ['google', 'microsoft'] }

/** The last known at once; null while loading. */
export function useIntegrationsAvailable(): IntegrationAvailableData | null {
  const { data, error } = useQuery(INTEGRATIONS_AVAILABLE, loadAvailable, { persist: true })
  return data ?? (error ? EVERYTHING : null)
}

/** In place of Connect on the page of one this server cannot connect: who sets it up (an instance admin gets the link). */
export function NotOnServer({ name }: { name: string }) {
  const t = useT()
  return (
    <p className="help">
      {providerAudience() === 'admin' ? (
        <T k="settings.integrations.notOnServer.admin" values={{ name, link: adminLink('#admin/providers', true) }} />
      ) : (
        t('settings.integrations.notOnServer.member', { name })
      )}
    </p>
  )
}
