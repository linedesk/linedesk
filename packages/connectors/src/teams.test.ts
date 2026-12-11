import { describe, expect, it } from 'vitest'
import { createTeamsConnector, isTeamsWebhookUrl, teamsMessage } from './teams.ts'
import type { AppAccess, AppError, FinishedCall } from './types.ts'

type Reply = { status?: number; body?: unknown; text?: string; headers?: Record<string, string> }
type Seen = { url: string; method: string; headers: Headers; body: string }

function fakeFetch(route: (url: string, req: Seen) => Reply) {
  const seen: Seen[] = []
  const doFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const req = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: String(init?.body ?? ''),
    }
    seen.push(req)
    const reply = route(url, req)
    return new Response(reply.text ?? JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
      headers: reply.headers,
    })
  }) as typeof fetch
  return { doFetch, seen }
}

const HOOK =
  'https://default123.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke'

const call = (over: Partial<FinishedCall> = {}): FinishedCall => ({
  callId: 'call-1',
  direction: 'in',
  callerNumber: '+15035550142',
  businessNumber: '+15035550100',
  startedAt: '2026-11-16T15:00:00.000Z',
  durationSec: 125,
  title: 'Leaking water heater',
  summary: 'Water heater leaks in the basement.',
  nextSteps: ['Call back with a time', ' '],
  callUrl: 'https://app.example/#call/call-1',
  caller: { name: 'Dana Whitfield', email: null, company: null, phone: '+15035550142' },
  linkedRecordId: null,
  urgent: false,
  labels: {
    nextSteps: 'Next steps',
    openCall: 'Open the call in Linedesk',
    caller: 'Caller',
    number: 'Number',
    urgent: 'Urgent',
    when: 'Nov 16, 2026',
    duration: 'Duration',
  },
  ...over,
})

const accessOf = (webhookUrl?: string): AppAccess => {
  const fn = (async () => '') as AppAccess
  if (webhookUrl !== undefined) fn.webhookUrl = async () => webhookUrl
  return fn
}

describe('isTeamsWebhookUrl', () => {
  it('accepts official HTTPS Power Automate and Teams webhook hosts', () => {
    expect(isTeamsWebhookUrl(HOOK)).toBe(true)
    expect(isTeamsWebhookUrl('https://prod-01.westus.logic.azure.com/workflows/123/triggers/manual/paths/invoke')).toBe(
      true,
    )
    expect(isTeamsWebhookUrl('https://prod-01.usgovtexas.logic.azure.us/workflows/123/triggers/manual')).toBe(true)
    expect(isTeamsWebhookUrl('https://tenant.webhook.office.com/webhookb2/abc/IncomingWebhook/def/ghi')).toBe(true)
    expect(isTeamsWebhookUrl('https://env.api.powerplatform.us/powerautomate/workflows/1')).toBe(true)
  })

  it('rejects non-HTTPS, arbitrary hosts, bare origins, ports, and credentials', () => {
    expect(isTeamsWebhookUrl('http://prod-01.westus.logic.azure.com/workflows/123')).toBe(false)
    expect(isTeamsWebhookUrl('https://evil.example.com/logic.azure.com/workflows/1')).toBe(false)
    expect(isTeamsWebhookUrl('https://logic.azure.com/workflows/1')).toBe(false)
    expect(isTeamsWebhookUrl('https://prod-01.westus.logic.azure.com/')).toBe(false)
    expect(isTeamsWebhookUrl('https://prod-01.westus.logic.azure.com:8443/workflows/1')).toBe(false)
    expect(isTeamsWebhookUrl('https://user:pass@prod-01.westus.logic.azure.com/workflows/1')).toBe(false)
    expect(isTeamsWebhookUrl('not a url')).toBe(false)
  })
})

describe('teamsMessage', () => {
  it('builds a standard Adaptive Card v1.4 payload without an urgent banner', () => {
    const msg = teamsMessage(call({ urgent: false }))
    expect(msg.type).toBe('message')
    const card = msg.attachments[0].content
    expect(card.type).toBe('AdaptiveCard')
    expect(card.version).toBe('1.4')
    expect(card.body[0].text).toBe('Leaking water heater')
    expect(card.body.some((block: { color?: string }) => block.color === 'Attention')).toBe(false)
    expect(card.body[1]).toEqual({
      type: 'FactSet',
      facts: [
        { title: 'Caller', value: 'Dana Whitfield' },
        { title: 'Number', value: '+15035550142' },
        { title: 'Duration', value: '2m 5s' },
      ],
    })
    expect(card.actions).toEqual([
      { type: 'Action.OpenUrl', title: 'Open the call in Linedesk', url: 'https://app.example/#call/call-1' },
    ])
  })

  it('includes a bold Attention banner when the call is urgent', () => {
    const msg = teamsMessage(call({ urgent: true }))
    const card = msg.attachments[0].content
    expect(card.body[1]).toMatchObject({ type: 'TextBlock', weight: 'Bolder', color: 'Attention', text: 'Urgent' })
  })
})

describe('createTeamsConnector', () => {
  it('posts a regular call Adaptive Card and accepts 200 and 202 responses', async () => {
    const { doFetch, seen } = fakeFetch(() => ({ status: 202, text: '' }))
    const logged: string[] = []
    const res = await createTeamsConnector({ fetch: doFetch }).pushCall(accessOf(HOOK), call(), {
      onLogged: async id => {
        logged.push(id)
      },
    })
    expect(res).toEqual({ recordId: null, activityId: 'call-1' })
    expect(logged).toEqual(['call-1'])
    const req = seen[0]
    expect(req).toBeDefined()
    if (!req) return
    expect(req.method).toBe('POST')
    expect(req.headers.get('content-type')).toBe('application/json')
    const sent = JSON.parse(req.body)
    expect(sent.attachments[0].content.body.some((b: { color?: string }) => b.color === 'Attention')).toBe(false)
  })

  it('posts an urgent call with the Attention urgent indicator in the card body', async () => {
    const { doFetch, seen } = fakeFetch(() => ({ status: 200, text: '1' }))
    await createTeamsConnector({ fetch: doFetch }).pushCall(accessOf(HOOK), call({ urgent: true }))
    const req = seen[0]
    expect(req).toBeDefined()
    if (!req) return
    const sent = JSON.parse(req.body)
    expect(sent.attachments[0].content.body[1]).toMatchObject({ color: 'Attention', text: 'Urgent' })
  })

  it('returns retriable errors with Retry-After on 429, 5xx, and network failures', async () => {
    const rateLimited = fakeFetch(() => ({
      status: 429,
      headers: { 'retry-after': '12' },
      text: 'Too Many Requests',
    }))
    await expect(
      createTeamsConnector({ fetch: rateLimited.doFetch }).pushCall(accessOf(HOOK), call()),
    ).rejects.toMatchObject({
      app: 'teams',
      kind: 'rate_limited',
      status: 429,
      retryAfterSec: 12,
    } satisfies Partial<AppError>)

    const serverError = fakeFetch(() => ({ status: 503, text: 'Service Unavailable' }))
    await expect(
      createTeamsConnector({ fetch: serverError.doFetch }).pushCall(accessOf(HOOK), call()),
    ).rejects.toMatchObject({
      app: 'teams',
      kind: 'unavailable',
      status: 503,
    } satisfies Partial<AppError>)

    const networkError = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    await expect(createTeamsConnector({ fetch: networkError }).pushCall(accessOf(HOOK), call())).rejects.toMatchObject({
      app: 'teams',
      kind: 'unavailable',
    } satisfies Partial<AppError>)
  })

  it('maps 400 to invalid, 401/403/404/410 to auth, and rejects bad webhook URLs before fetching', async () => {
    const badRequest = fakeFetch(() => ({ status: 400, text: 'Invalid Adaptive Card payload' }))
    await expect(
      createTeamsConnector({ fetch: badRequest.doFetch }).pushCall(accessOf(HOOK), call()),
    ).rejects.toMatchObject({
      app: 'teams',
      kind: 'invalid',
      status: 400,
    } satisfies Partial<AppError>)

    for (const status of [401, 403, 404, 410]) {
      const { doFetch } = fakeFetch(() => ({ status, text: 'Error' }))
      await expect(createTeamsConnector({ fetch: doFetch }).pushCall(accessOf(HOOK), call())).rejects.toMatchObject({
        app: 'teams',
        kind: 'auth',
        status,
      } satisfies Partial<AppError>)
    }

    const { doFetch, seen } = fakeFetch(() => ({ status: 200 }))
    await expect(
      createTeamsConnector({ fetch: doFetch }).pushCall(accessOf('https://evil.example.com/hook'), call()),
    ).rejects.toMatchObject({ app: 'teams', kind: 'auth' } satisfies Partial<AppError>)
    await expect(createTeamsConnector({ fetch: doFetch }).pushCall(accessOf(), call())).rejects.toMatchObject({
      app: 'teams',
      kind: 'auth',
    } satisfies Partial<AppError>)
    expect(seen).toHaveLength(0)
  })
})
