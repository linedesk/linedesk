// The prompt a call reads (LIN-964): the builder's prompt with this call's values, nothing else; an outbound call's
// goal in {{call_goal}}.
import { applyTemplate, BLOCK_TEXTS, TEMPLATE_TEXTS } from '@linedesk/actions'
import { expect, test } from 'vitest'
import { callInstructions, callPrompt, promptAssistantOf, splitName } from './call-instructions.ts'
import type { CallSession } from './call-session.ts'
import { BUSINESS_TEXT, baseAssistant, setup } from './llm-test/setups.ts'
import { SHOP_CONTEXT, simCall } from './llm-test/tools.ts'

const NOW = Date.UTC(2026, 10, 17, 18, 30)

test('a call reads the assistant prompt with the call values filled in, then the Global instructions', () => {
  const s = setup({ caller: 'contact', callerName: 'Dana Ruiz' })
  const text = callInstructions(simCall(s), { now: NOW })
  expect(text.startsWith('## Role\nYou are Maya, the AI receptionist for Brightwater Plumbing & Heating.')).toBe(true)
  expect(text).toContain('- Calling from: +1 503 555 0142')
  expect(text).toContain('- Name: Dana Ruiz')
  expect(text).toContain(`${BLOCK_TEXTS.global.text}\n${BUSINESS_TEXT}`)
  expect(text).not.toMatch(/\{\{\w+\}\}/)
  // No fixed rules, call notes or language rule of the old prompt.
  expect(text).not.toContain('flag_urgent')
  expect(text).not.toContain('get_name')
})

test('the call-start details, the store and the live instructions come after the prompt, fenced', () => {
  const s = setup({ shopify: true })
  const text = callInstructions(simCall(s), {
    now: NOW,
    details: { plan: 'Gold\nmember' },
    store: SHOP_CONTEXT,
    guide: 'LIVE BLOCK',
  })
  expect(text).toContain(`${BLOCK_TEXTS.webhook.text}\nplan: Gold member`)
  expect(text).toContain(`${BLOCK_TEXTS.shopify.text}\n<store>`)
  expect(text.indexOf(BLOCK_TEXTS.webhook.text)).toBeLessThan(text.indexOf(BLOCK_TEXTS.shopify.text))
  expect(text.endsWith('\n\nLIVE BLOCK')).toBe(true)
})

test('an outbound call fills {{call_goal}} with the goal', () => {
  const assistant = baseAssistant({
    ...applyTemplate('outbound', { assistantName: 'Maya', businessName: 'Brightwater Plumbing & Heating' }),
  })
  const call = {
    ...simCall(setup()),
    assistant,
    outbound: { to: '+15035550142', goal: 'Confirm the visit on Thursday at 8:30 AM.' },
  } as CallSession
  const built = callPrompt(call, { now: NOW })
  expect(built.text).toContain('## The goal of this call\nConfirm the visit on Thursday at 8:30 AM.')
  expect(built.text).toContain('You are Maya, an AI assistant calling on behalf of Brightwater Plumbing & Heating.')
})

test('an outbound call on an assistant whose prompt has no {{call_goal}} uses the Outbound call template', () => {
  const inbound = baseAssistant({ ...applyTemplate('take_messages', { assistantName: 'Maya' }) })
  expect(promptAssistantOf(inbound, false).prompt).toBe(inbound.prompt)
  expect(promptAssistantOf(inbound, true).prompt).toBe(TEMPLATE_TEXTS.outbound.text)
  const own = baseAssistant({ prompt: 'Call them. {{ call_goal }}' })
  expect(promptAssistantOf(own, true).prompt).toBe('Call them. {{ call_goal }}')
})

test('the caller name splits into first and last name', () => {
  expect(splitName('Dana Ortiz Ruiz')).toEqual({ first: 'Dana', last: 'Ortiz Ruiz' })
  expect(splitName('Dana')).toEqual({ first: 'Dana', last: '' })
  expect(splitName(null)).toEqual({ first: '', last: '' })
})
