// The assistant prompt's template model (LIN-964): prompt, template, presets, variables, contact memory and the Full
// prompt view, through the action endpoint, scoped to the workspace and for owners and admins only.
import { BLOCK_TEXTS, PRESET_TEXTS, SLOT_LINES, TEMPLATE_TEXTS } from '@linedesk/actions'
import { beforeAll, describe, expect, test } from 'vitest'
import { act, addMember, createWorkspace, getAssistant, type User, type Workspace } from './helpers.ts'

let ws: Workspace
let other: Workspace
let member: User
let admin: User
beforeAll(async () => {
  ws = await createWorkspace('Brightwater Plumbing & Heating')
  other = await createWorkspace('Other Business')
  member = await addMember(ws.id, 'member')
  admin = await addMember(ws.id, 'admin')
})

describe('the template model', () => {
  test('a new assistant has the Take messages template, the default presets and contact memory on', async () => {
    expect(await getAssistant(ws.assistant.id)).toMatchObject({
      prompt: `${TEMPLATE_TEXTS.take_messages.text}\n\n${SLOT_LINES}`,
      template: 'take_messages',
      presets: {},
      variables: [
        { name: 'assistant_name', value: ws.assistant.name },
        { name: 'business_name', value: 'Brightwater Plumbing & Heating' },
        { name: 'opening_hours', value: '' },
        { name: 'business_address', value: '' },
      ],
      contact_memory: true,
      tool_texts: {},
    })
  })

  test('applying a template fills the prompt and adds its variables from the settings', async () => {
    await act(ws.owner, 'assistant.update', {
      assistantId: ws.assistant.id,
      business_profile: { address: '12 Main St, Portland' },
    })
    await act(ws.owner, 'assistant.setVariables', {
      assistantId: ws.assistant.id,
      variables: [{ name: 'promo', value: '10% off' }],
    })
    const res = await act(ws.owner, 'assistant.applyTemplate', {
      assistantId: ws.assistant.id,
      template: 'take_messages',
    })
    expect(res.status).toBe(200)
    expect(await getAssistant(ws.assistant.id)).toMatchObject({
      prompt: `${TEMPLATE_TEXTS.take_messages.text}\n\n${SLOT_LINES}`,
      template: 'take_messages',
      variables: [
        { name: 'promo', value: '10% off' },
        { name: 'assistant_name', value: ws.assistant.name },
        { name: 'business_name', value: 'Brightwater Plumbing & Heating' },
        { name: 'opening_hours', value: '' },
        { name: 'business_address', value: '12 Main St, Portland' },
      ],
    })
  })

  test('a preset: on or off and its text, merged with the others; null text is the default again', async () => {
    const id = ws.assistant.id
    expect((await act(admin, 'assistant.setPreset', { assistantId: id, key: 'high_empathy', on: true })).status).toBe(
      200,
    )
    await act(ws.owner, 'assistant.setPreset', { assistantId: id, key: 'conversational', text: 'Talk like a plumber.' })
    expect((await getAssistant(id))!.presets).toEqual({
      high_empathy: { on: true, text: null },
      conversational: { on: true, text: 'Talk like a plumber.' },
    })
    await act(ws.owner, 'assistant.setPreset', { assistantId: id, key: 'conversational', text: null })
    expect((await getAssistant(id))!.presets.conversational).toEqual({ on: true, text: null })
  })

  test('the Full prompt: built from the settings, with the variables without a value', async () => {
    const id = ws.assistant.id
    await act(ws.owner, 'assistant.setContactMemory', { assistantId: id, on: false })
    expect((await getAssistant(id))!.contact_memory).toBe(false)
    const { status, body } = await act(ws.owner, 'assistant.fullPrompt', { assistantId: id, callerFirstName: 'Sarah' })
    expect(status).toBe(200)
    const text: string = body.data.text
    expect(
      text.startsWith(`## Role\nYou are ${ws.assistant.name}, the AI receptionist for Brightwater Plumbing & Heating.`),
    ).toBe(true)
    expect(text).toContain('- Name: Sarah \n')
    expect(text).toContain(PRESET_TEXTS.high_empathy.text)
    expect(text).toContain(`${BLOCK_TEXTS.global.text}\n`)
    expect(text.endsWith('Always reply in English.')).toBe(true)
    expect(body.data.missing).toEqual(['caller_number', 'caller_last_name', 'opening_hours'])
  })

  test('the prompt as the owner writes it; empty clears it', async () => {
    const id = ws.assistant.id
    await act(ws.owner, 'assistant.setPrompt', { assistantId: id, prompt: 'You are {{assistant_name}}.' })
    expect((await getAssistant(id))!.prompt).toBe('You are {{assistant_name}}.')
    await act(ws.owner, 'assistant.setPrompt', { assistantId: id, prompt: '' })
    expect((await getAssistant(id))!.prompt).toBeNull()
  })

  test('each change is a version (History): the prompt, a preset, the variables, contact memory, a tool text', async () => {
    const id = ws.assistant.id
    const latest = async () => {
      const { body } = await act(ws.owner, 'assistant.versions', { assistantId: id })
      return body.data.versions[0] as { number: number; summary: string }
    }
    const start = (await latest()).number
    await act(ws.owner, 'assistant.setPrompt', {
      assistantId: id,
      prompt: 'You are {{assistant_name}}.\n\n{{presets}}',
    })
    expect(await latest()).toMatchObject({ number: start + 1, summary: 'Assistant prompt' })
    await act(ws.owner, 'assistant.setPreset', { assistantId: id, key: 'scope_boundaries', on: true })
    expect(await latest()).toMatchObject({ number: start + 2, summary: 'Presets' })
    await act(ws.owner, 'assistant.setVariables', { assistantId: id, variables: [{ name: 'fee', value: '$149' }] })
    expect((await latest()).summary).toBe('Variables')
    await act(ws.owner, 'assistant.setContactMemory', { assistantId: id, on: true })
    expect((await latest()).summary).toBe('Contact memory')
    await act(ws.owner, 'assistant.setToolText', { assistantId: id, tool: 'cancel_order', text: 'Cancel it.' })
    expect((await latest()).summary).toBe('Tool descriptions')
    await act(ws.owner, 'assistant.applyTemplate', { assistantId: id, template: 'blank' })
    expect((await latest()).summary).toBe('Assistant prompt, Template and Variables')
    await act(ws.owner, 'assistant.setToolText', { assistantId: id, tool: 'cancel_order', text: null })
  })

  test('variables: a system name or the same name twice is refused', async () => {
    const id = ws.assistant.id
    const system = await act(ws.owner, 'assistant.setVariables', {
      assistantId: id,
      variables: [{ name: 'caller_number', value: 'x' }],
    })
    expect(system.status).toBe(422)
    const twice = await act(ws.owner, 'assistant.setVariables', {
      assistantId: id,
      variables: [
        { name: 'a', value: '' },
        { name: 'a', value: '' },
      ],
    })
    expect(twice.status).toBe(422)
  })

  test('a tool text: the owner text for one tool, merged with the others; null or empty is the default again', async () => {
    const id = ws.assistant.id
    const set = (tool: string, text: string | null) =>
      act(admin, 'assistant.setToolText', { assistantId: id, tool, text })
    expect((await set('check_availability', 'Look up free times.')).status).toBe(200)
    expect((await set('find_orders', 'Find the orders.')).status).toBe(200)
    expect((await getAssistant(id))!.tool_texts).toMatchObject({
      check_availability: 'Look up free times.',
      find_orders: 'Find the orders.',
    })
    expect((await set('check_availability', '  ')).status).toBe(200)
    expect((await set('find_orders', null)).status).toBe(200)
    expect((await getAssistant(id))!.tool_texts).toMatchObject({ check_availability: null, find_orders: null })
    expect((await set('end_call', 'x')).status).toBe(422)
  })

  test('members cannot change or view it; an assistant of another workspace is never touched', async () => {
    const id = ws.assistant.id
    for (const [name, input] of [
      ['assistant.setPrompt', { assistantId: id, prompt: 'x' }],
      ['assistant.applyTemplate', { assistantId: id, template: 'blank' }],
      ['assistant.setPreset', { assistantId: id, key: 'high_empathy', on: false }],
      ['assistant.setVariables', { assistantId: id, variables: [] }],
      ['assistant.setContactMemory', { assistantId: id, on: true }],
      ['assistant.setToolText', { assistantId: id, tool: 'book_appointment', text: 'x' }],
      ['assistant.fullPrompt', { assistantId: id }],
    ] as const)
      expect((await act(member, name, input)).status).toBe(403)
    const theirs = other.assistant.id
    expect((await act(ws.owner, 'assistant.applyTemplate', { assistantId: theirs, template: 'blank' })).status).toBe(
      409,
    )
    expect(
      (await act(ws.owner, 'assistant.setPreset', { assistantId: theirs, key: 'high_empathy', on: true })).status,
    ).toBe(409)
    expect((await act(ws.owner, 'assistant.fullPrompt', { assistantId: theirs })).status).toBe(409)
    expect(
      (await act(ws.owner, 'assistant.setToolText', { assistantId: theirs, tool: 'find_orders', text: 'x' })).status,
    ).toBe(409)
    expect(
      (await act(ws.owner, 'assistant.setPrompt', { assistantId: theirs, prompt: 'x' })).status,
    ).toBeGreaterThanOrEqual(400)
    expect(await getAssistant(theirs)).toMatchObject({
      prompt: `${TEMPLATE_TEXTS.take_messages.text}\n\n${SLOT_LINES}`,
      presets: {},
      tool_texts: {},
    })
  })
})
