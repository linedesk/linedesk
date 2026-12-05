// The own phone system's guides (LIN-960): every phone system in the list has a text for each of its steps.
import en from '@linedesk/i18n/locales/en/settings.json'
import { describe, expect, test } from 'vitest'
import { SYSTEMS, systemOrder } from './OwnPhoneSystem.tsx'

describe('own phone system guides', () => {
  test('every step of every system has its English text', () => {
    const texts = en as Record<string, string>
    for (const system of SYSTEMS)
      for (const step of system.steps)
        expect(texts[`sip.guide.${system.id}.${step}`], `${system.id}.${step}`).toBeTruthy()
  })

  test('the systems that cannot sign in say how they are known instead', () => {
    for (const system of SYSTEMS.filter(s => s.signIn === 'addresses')) expect(system.steps).toContain('trust')
  })

  test('the list starts with "Other phone system", then the phone systems, then the SIP providers', () => {
    const order = systemOrder()
    expect(order[0]?.id).toBe('other')
    expect(order.map(s => s.id).slice(1, 3)).toEqual(['threecx', 'freepbx'])
    const firstProvider = order.findIndex(s => s.kind === 'provider')
    expect(order.slice(firstProvider).every(s => s.kind === 'provider')).toBe(true)
    expect(order).toHaveLength(SYSTEMS.length)
  })
})
