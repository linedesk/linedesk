import type { Assistant } from '@linedesk/db/types'
import { expect, test } from 'vitest'
import { DEV_LIVEKIT_SECRET, requireEnv, requireLivekitEnv, slowLoopMonitor, turnOffLocalInference } from './env.ts'
import { businessKnowledge } from './prompt.ts'

test('requireEnv names every missing variable', () => {
  const env = { LIVEKIT_URL: 'ws://localhost:7880', AGENT_API_TOKEN: 't', OPENAI_API_KEY: 'o' }
  expect(() => requireEnv(['AGENT_API_TOKEN', 'DEEPGRAM_API_KEY', 'OPENAI_API_KEY', 'CARTESIA_API_KEY'], env)).toThrow(
    'Missing environment variables: DEEPGRAM_API_KEY, CARTESIA_API_KEY.',
  )
  expect(() => requireEnv(['OPENAI_API_KEY', 'CARTESIA_API_KEY'], env)).toThrow(
    'Missing environment variable: CARTESIA_API_KEY.',
  )
  expect(requireEnv(['LIVEKIT_URL'], env)).toEqual({ LIVEKIT_URL: 'ws://localhost:7880' })
})

test('the development LiveKit secret is refused outside local development', () => {
  const local = {
    LIVEKIT_URL: 'ws://localhost:7880',
    LIVEKIT_API_KEY: 'devkey',
    LIVEKIT_API_SECRET: DEV_LIVEKIT_SECRET,
  }
  expect(requireLivekitEnv(local).LIVEKIT_API_SECRET).toBe(DEV_LIVEKIT_SECRET)
  expect(requireLivekitEnv({ ...local, LIVEKIT_URL: 'ws://127.0.0.1:7880' })).toBeTruthy()
  expect(() => requireLivekitEnv({ ...local, NODE_ENV: 'production' })).toThrow('still the development default')
  expect(() => requireLivekitEnv({ ...local, LIVEKIT_URL: 'wss://livekit.example.com' })).toThrow(
    'still the development default',
  )
  expect(() => requireLivekitEnv({ ...local, LIVEKIT_URL: 'ws://localhost.evil.com:7880' })).toThrow(
    'still the development default',
  )
  expect(
    requireLivekitEnv({
      ...local,
      LIVEKIT_URL: 'wss://livekit.example.com',
      LIVEKIT_API_SECRET: 'a-real-secret-of-at-least-32-characters',
    }),
  ).toBeTruthy()
  expect(() => requireLivekitEnv({ LIVEKIT_URL: 'ws://localhost:7880' })).toThrow(
    'Missing environment variables: LIVEKIT_API_KEY, LIVEKIT_API_SECRET.',
  )
})

const assistant = {
  name: 'Maya',
  greeting: 'Thanks for calling Brightwater. This is Maya. How can I help?',
  business_profile: {
    description: 'Family-run plumbing company in Portland.',
    services: ['Leak repair', 'Water heaters'],
    hours: 'Mon–Fri 7 am – 6 pm',
    faqs: [{ q: 'Do you serve Lake Oswego?', a: 'Yes.' }],
  },
} as unknown as Assistant

test('the Global instructions: the free-text instructions, else the structured business profile', () => {
  const instructions = 'We are a plumbing company in Portland. We do not work on Sundays.\nAlways ask for the address.'
  expect(businessKnowledge({ business_profile: { ...assistant.business_profile, instructions } })).toBe(instructions)
  for (const blank of [undefined, '', '   ']) {
    const text = businessKnowledge({ business_profile: { ...assistant.business_profile, instructions: blank } })
    expect(text).toContain('About: Family-run plumbing company in Portland.')
    expect(text).toMatch(/Services: Leak repair, Water heaters/)
    // FAQs are no longer offered: stored ones stay out.
    expect(text).not.toContain('Do you serve Lake Oswego?')
    expect(text).not.toContain('Address:')
  }
})

test('the worker turns off local inference for itself and its call processes', () => {
  const env: Record<string, string | undefined> = {}
  turnOffLocalInference(env)
  expect(env).toEqual({ LIVEKIT_AGENTS_LOCAL_EOT: '0', LIVEKIT_AGENTS_PRELOAD_LOCAL_INFERENCE: '0' })
})

test('the worker slows the event-loop monitor unless the environment sets it', () => {
  const env: Record<string, string | undefined> = {}
  slowLoopMonitor(env)
  expect(env.LIVEKIT_AGENTS_LOOP_BLOCK_WARN_MS).toBe('250')
  const off: Record<string, string | undefined> = { LIVEKIT_AGENTS_LOOP_BLOCK_WARN_MS: '0' }
  slowLoopMonitor(off)
  expect(off.LIVEKIT_AGENTS_LOOP_BLOCK_WARN_MS).toBe('0')
})
