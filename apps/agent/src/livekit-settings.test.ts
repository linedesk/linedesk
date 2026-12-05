import { describe, expect, test, vi } from 'vitest'
import { parseProviderSettings } from './config.ts'
import { applyStoredLivekit, livekitSignature, livekitWatcher } from './livekit-settings.ts'

const cloud = {
  provider: 'livekit' as const,
  url: 'wss://brightwater-x1y2.livekit.cloud',
  api_key: 'APIkey',
  api_secret: 'made-up-secret',
}

describe('LiveKit from Server admin', () => {
  test('stored values replace the agent’s own URL, key and secret, all three or none', () => {
    const own = { LIVEKIT_URL: 'ws://livekit:7880', LIVEKIT_API_KEY: 'own', LIVEKIT_API_SECRET: 'own-secret' }
    const env = { ...own }
    expect(applyStoredLivekit(null, env)).toEqual([])
    // A stored URL never goes with the agent's own key and secret.
    expect(applyStoredLivekit({ provider: 'livekit', url: cloud.url, api_key: null }, env)).toEqual([])
    expect(applyStoredLivekit({ ...cloud, api_secret: undefined }, env)).toEqual([])
    expect(env).toEqual(own)
    expect(livekitSignature({ provider: 'livekit', url: cloud.url })).toBe(livekitSignature(null))
    expect(applyStoredLivekit(cloud, env)).toEqual(['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'])
    expect(env).toEqual({ LIVEKIT_URL: cloud.url, LIVEKIT_API_KEY: 'APIkey', LIVEKIT_API_SECRET: 'made-up-secret' })
  })

  test('a change restarts the worker once; the same values or a later read of them do not', () => {
    const restart = vi.fn()
    const watch = livekitWatcher(livekitSignature(cloud), restart)
    watch({ ...cloud })
    expect(restart).not.toHaveBeenCalled()
    watch({ ...cloud, api_secret: 'rotated-secret' })
    watch(null)
    expect(restart).toHaveBeenCalledTimes(1)
  })

  test('the provider settings carry it; an API older than the agent leaves it out', () => {
    const base = { stt: null, llm: null, tts: null, recording: null }
    expect(parseProviderSettings({ ...base, call_audio: cloud }).call_audio).toEqual(cloud)
    expect(parseProviderSettings(base).call_audio).toBeUndefined()
  })
})
