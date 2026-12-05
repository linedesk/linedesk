// The install-wide agent token (AGENT_API_TOKEN): the rule the API and the voice agent both check at startup.

export const MIN_AGENT_TOKEN_LENGTH = 32
/** The value in .env.example: works on a developer machine, refused where NODE_ENV=production. */
export const DEV_AGENT_TOKEN = 'dev-agent-token-not-for-a-server-0000'

const howToSet = 'Set a random value in .env, e.g. the output of: openssl rand -hex 24'

/** Why `token` must not be used as the agent token, or null when it is fine. */
export function agentTokenProblem(token: string | undefined, { production = false } = {}): string | null {
  if (!token) return 'AGENT_API_TOKEN is not set.'
  if (token === 'change-me' || (production && token === DEV_AGENT_TOKEN))
    return `AGENT_API_TOKEN is still the placeholder from .env.example. ${howToSet}`
  if (token.length < MIN_AGENT_TOKEN_LENGTH)
    return `AGENT_API_TOKEN is shorter than ${MIN_AGENT_TOKEN_LENGTH} characters. ${howToSet}`
  return null
}

/**
 * With AGENT_PUBLIC_ENTRY=on the install-wide token is the only lock on the public site: 32 random bytes in hex. The
 * length and distinct-character check catches typos and placeholders; it cannot prove the token is random.
 */
export const MIN_PUBLIC_AGENT_TOKEN_LENGTH = 64
const MIN_PUBLIC_AGENT_TOKEN_CHARACTERS = 10

/** Why the API must not start with this AGENT_PUBLIC_ENTRY setting, or null when it is fine. */
export function agentPublicEntryProblem(env: Record<string, string | undefined>): string | null {
  const setting = env.AGENT_PUBLIC_ENTRY
  if (setting === undefined || setting === '' || setting === 'off') return null
  if (setting !== 'on') return `AGENT_PUBLIC_ENTRY must be on or off, not ${JSON.stringify(setting)}.`
  const token = env.AGENT_API_TOKEN ?? ''
  if (token.length < MIN_PUBLIC_AGENT_TOKEN_LENGTH || new Set(token).size < MIN_PUBLIC_AGENT_TOKEN_CHARACTERS)
    return `AGENT_PUBLIC_ENTRY=on needs a random AGENT_API_TOKEN of at least ${MIN_PUBLIC_AGENT_TOKEN_LENGTH} characters, e.g. the output of: openssl rand -hex 32`
  return null
}
