import { retryAfter } from './slack.ts'
import { type AppConnector, AppError, type AppErrorKind, type FinishedCall, type Json } from './types.ts'

const ALLOWED_WEBHOOK_HOSTS = [
  '.powerplatform.com',
  '.powerplatform.us',
  '.logic.azure.com',
  '.logic.azure.us',
  '.webhook.office.com',
] as const

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value)

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

export function isTeamsWebhookUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname.length <= 1) return false
  const host = url.hostname.toLowerCase()
  return ALLOWED_WEBHOOK_HOSTS.some(suffix => host.endsWith(suffix) && host.length > suffix.length)
}

export function teamsMessage(call: FinishedCall): Json {
  const { labels } = call
  const body: Json[] = [
    { type: 'TextBlock', size: 'Large', weight: 'Bolder', text: clip(call.title.trim(), 200), wrap: true },
  ]
  if (call.urgent)
    body.push({ type: 'TextBlock', weight: 'Bolder', color: 'Attention', text: labels.urgent, wrap: true })

  const facts: { title: string; value: string }[] = []
  if (call.caller.name?.trim()) facts.push({ title: labels.caller, value: call.caller.name.trim() })
  if (call.callerNumber) facts.push({ title: labels.number, value: call.callerNumber })
  if (call.durationSec > 0 && labels.duration)
    facts.push({ title: labels.duration, value: formatDuration(call.durationSec) })
  if (facts.length) body.push({ type: 'FactSet', facts })

  const summary = call.summary.trim()
  if (summary) body.push({ type: 'TextBlock', text: clip(summary, 3000), wrap: true })

  const steps = call.nextSteps.map(s => s.trim()).filter(Boolean)
  if (steps.length) {
    body.push({ type: 'TextBlock', weight: 'Bolder', text: labels.nextSteps, wrap: true })
    body.push({ type: 'TextBlock', text: clip(steps.map(s => `• ${s}`).join('\n'), 3000), wrap: true })
  }
  if (call.startedAt)
    body.push({ type: 'TextBlock', size: 'Small', isSubtle: true, text: labels.when || call.startedAt, wrap: true })

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          actions: [{ type: 'Action.OpenUrl', title: clip(labels.openCall, 75), url: call.callUrl }],
        },
      },
    ],
  }
}

export function teamsWebhookError(status: number, body: string, retryAfterSec?: number): AppError {
  const detail = body.trim().slice(0, 80)
  const fail = (kind: AppErrorKind) =>
    new AppError('teams', kind, `posting the call failed: ${detail || status}`, status, retryAfterSec)
  if (status === 429) return fail('rate_limited')
  if (status >= 500) return fail('unavailable')
  if (status === 400) return fail('invalid')
  return fail('auth')
}

export function createTeamsConnector({
  fetch: doFetch = fetch,
  timeoutMs = 10_000,
}: {
  fetch?: typeof fetch
  timeoutMs?: number
} = {}): AppConnector {
  return {
    id: 'teams',
    crm: false,
    async pushCall(access, call, progress) {
      const url = access.webhookUrl ? await access.webhookUrl() : null
      if (!url || !isTeamsWebhookUrl(url))
        throw new AppError('teams', 'auth', 'no valid Teams webhook URL: connect it again')
      let res: Response
      try {
        res = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(teamsMessage(call)),
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        throw new AppError('teams', 'unavailable', 'posting the call could not reach Microsoft Teams')
      }
      const body = await res.text().catch(() => '')
      if (!res.ok) throw teamsWebhookError(res.status, body, retryAfter(res))
      await progress?.onLogged?.(call.callId)
      return { recordId: null, activityId: call.callId }
    },
  }
}
