// LiveKit from Server admin › Providers › Call audio (GET /v1/agent/provider-config, `call_audio`): the values an admin
// stored go over the agent's own variables, field by field, before the worker connects; job processes inherit them.
// The API sends only stored values, never its own variables (an agent on another server may reach LiveKit at another
// address). When they change later, the worker restarts to use them: it takes no new call, finishes the ones it has
// (the drain on SIGTERM, worker.ts), and exits; Docker starts it again, now with the new values. A call is never cut.
import { livekitConnectionComplete } from '@linedesk/actions'
import { z } from 'zod'

type Env = Record<string, string | undefined>

const fields = { url: 'LIVEKIT_URL', api_key: 'LIVEKIT_API_KEY', api_secret: 'LIVEKIT_API_SECRET' } as const

/** The `call_audio` entry of the provider settings; missing from an API older than the agent. */
export const storedLivekitSettings = z
  .object({
    provider: z.literal('livekit'),
    url: z.string().nullish(),
    api_key: z.string().nullish(),
    api_secret: z.string().nullish(),
  })
  .nullish()
export type StoredLivekit = z.infer<typeof storedLivekitSettings>

/**
 * The stored values as variables: all three or none. A stored URL never goes with the agent's own key and secret (they
 * may belong to another LiveKit; livekitConnectionComplete), so an incomplete set is left out as a whole.
 */
const variablesOf = (stored: StoredLivekit): [string, string][] => {
  const variables = Object.entries(fields).flatMap(([field, name]) => {
    const value = stored?.[field as keyof typeof fields]?.trim()
    return value ? [[field, name, value] as const] : []
  })
  if (!livekitConnectionComplete(variables.map(([field]) => field))) return []
  return variables.map(([, name, value]) => [name, value])
}

/** Puts the stored values into the environment. Returns the names it set, for the log line. */
export function applyStoredLivekit(stored: StoredLivekit, env: Env = process.env): string[] {
  const variables = variablesOf(stored)
  for (const [name, value] of variables) env[name] = value
  return variables.map(([name]) => name)
}

/** What decides a restart: the stored values (kept in memory only, as the environment holds them anyway). */
export const livekitSignature = (stored: StoredLivekit) => JSON.stringify(variablesOf(stored))

/**
 * Watches the stored values the worker reads with its settings. `startedWith`: the signature it started with. The
 * first different one calls `restart` once.
 */
export function livekitWatcher(startedWith: string, restart: () => void) {
  let restarting = false
  return (stored: StoredLivekit) => {
    if (restarting || livekitSignature(stored) === startedWith) return
    restarting = true
    restart()
  }
}
