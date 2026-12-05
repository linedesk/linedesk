// Contract: every TextMessageProvider sends one text and names it by id; Telnyx runs against mocked HTTP.
import { describe, expect, test } from 'vitest'
import { createDevTextProvider, createTelnyxTextProvider, TextMessageError, type TextMessageProvider } from './index.ts'

const MESSAGE = {
  from: '+15035550100',
  to: '+15035550142',
  text: 'Brightwater: here is the link you asked for: https://example.com/book Reply STOP to opt out.',
}

type Sent = { url: string; auth: string; body: Record<string, unknown> }

function mockTelnyx(answer: { status?: number; json: unknown } | 'throw') {
  const sent: Sent[] = []
  const fakeFetch: typeof fetch = async (url, init) => {
    const headers = init!.headers as Record<string, string>
    sent.push({ url: String(url), auth: headers.authorization!, body: JSON.parse(String(init!.body)) })
    if (answer === 'throw') throw new TypeError('fetch failed')
    return Response.json(answer.json, { status: answer.status ?? 200 })
  }
  return { provider: createTelnyxTextProvider({ apiKey: 'KEY', messagingProfileId: 'mp_1', fetch: fakeFetch }), sent }
}

function contract(name: string, make: () => TextMessageProvider) {
  describe(`${name}: TextMessageProvider contract`, () => {
    test('sends a text and returns a non-empty id', async () => {
      const { id } = await make().send(MESSAGE)
      expect(typeof id).toBe('string')
      expect(id.length).toBeGreaterThan(0)
    })
  })
}

contract('dev', () => createDevTextProvider(() => {}))
contract('telnyx', () => mockTelnyx({ json: { data: { id: 'msg_1' } } }).provider)

describe('telnyx', () => {
  test('POSTs from, to, text and the messaging profile to /v2/messages with the key', async () => {
    const { provider, sent } = mockTelnyx({ json: { data: { id: 'msg_1' } } })
    expect(await provider.send(MESSAGE)).toEqual({ id: 'msg_1' })
    expect(sent).toEqual([
      {
        url: 'https://api.telnyx.com/v2/messages',
        auth: 'Bearer KEY',
        body: { ...MESSAGE, messaging_profile_id: 'mp_1' },
      },
    ])
  })

  test('a recipient who sent STOP (code 40300) is opted_out', async () => {
    const { provider } = mockTelnyx({
      status: 403,
      json: { errors: [{ code: '40300', title: 'Blocked due to STOP message' }] },
    })
    await expect(provider.send(MESSAGE)).rejects.toMatchObject({ code: 'opted_out', status: 403 })
  })

  test('any other error is failed, without Telnyx words or the number in the message', async () => {
    const { provider } = mockTelnyx({
      status: 422,
      json: { errors: [{ code: '40310', detail: `Invalid to ${MESSAGE.to}` }] },
    })
    const error = await provider.send(MESSAGE).catch(e => e)
    expect(error).toBeInstanceOf(TextMessageError)
    expect(error).toMatchObject({ code: 'failed', status: 422 })
    expect(error.message).not.toContain(MESSAGE.to)
    await expect(mockTelnyx('throw').provider.send(MESSAGE)).rejects.toMatchObject({ code: 'failed' })
    await expect(mockTelnyx({ json: { data: {} } }).provider.send(MESSAGE)).rejects.toMatchObject({ code: 'failed' })
  })
})

test('dev logs the text and sends nothing anywhere', async () => {
  const lines: string[] = []
  await createDevTextProvider(line => lines.push(line)).send(MESSAGE)
  expect(lines).toEqual([`[text message] from ${MESSAGE.from} to ${MESSAGE.to}: ${MESSAGE.text}`])
})
