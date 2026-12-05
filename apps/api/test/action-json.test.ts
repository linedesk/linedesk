import { beforeAll, describe, expect, test } from 'vitest'
import { appRequest, createWorkspace, type Workspace } from './helpers.ts'

let workspace: Workspace

beforeAll(async () => {
  workspace = await createWorkspace('Brightwater Plumbing & Heating')
})

describe('action request JSON', () => {
  const send = (body?: string) =>
    appRequest('/v1/actions/calendar.findSlots', {
      method: 'POST',
      headers: { ...workspace.owner.headers, 'content-type': 'application/json' },
      body,
    })

  test.each(['{bad', '{"name":}', ' '])('rejects malformed JSON: %s', async body => {
    const response = await send(body)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ ok: false, error: 'Request body must be valid JSON', code: 'invalid_json' })
  })

  test('treats an empty body as an empty object', async () => {
    const empty = await send()
    const object = await send('{}')
    expect(empty.status).toBe(422)
    expect(await empty.json()).toEqual(await object.json())
  })

  test('valid JSON still reaches action validation', async () => {
    const response = await send('{"appointmentTypeId":"at_missing"}')
    expect(response.status).toBe(409)
  })
})
