import { useMemo } from 'react'
import { useQuery } from '../cachedQuery.ts'
import {
  ADMIN_LISTS,
  ADMIN_PROVIDERS,
  ADMIN_USAGE,
  type AdminData,
  loadAdminLists,
  loadAdminProviders,
  loadAdminUsage,
  reloadAdminData,
} from './api.ts'

/**
 * Server admin's data in three parts that load side by side in the background: the lists (fast), usage (only Usage by
 * month shows it) and the providers (the API checks each one, slower). A page waits only for the part it shows, and a
 * failed part leaves the others showing; pages that need none never wait. Shown at once when admin is opened again in
 * this page; loaded again in the background.
 */
export function useAdminData() {
  const lists = useQuery(ADMIN_LISTS, loadAdminLists)
  const usage = useQuery(ADMIN_USAGE, loadAdminUsage)
  const providers = useQuery(ADMIN_PROVIDERS, loadAdminProviders)
  const data = useMemo<AdminData | null>(
    () => (lists.data && providers.data ? { ...lists.data, ...providers.data } : null),
    [lists.data, providers.data],
  )
  return {
    lists: lists.data ?? null,
    usage: usage.data ?? null,
    providers: providers.data ?? null,
    /** Both lists and providers, for Providers and the install walkthrough. */
    data,
    listsError: lists.data ? null : lists.error,
    usageError: usage.data ? null : usage.error,
    providersError: providers.data ? null : providers.error,
    reload: reloadAdminData,
    reloadUsage: usage.reload,
  }
}
