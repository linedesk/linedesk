// The own phone system's guides (LIN-960): every phone system in the list has a text for each of its steps.
import en from '@linedesk/i18n/locales/en/settings.json'
import { describe, expect, test } from 'vitest'
import { SYSTEMS } from './OwnPhoneSystem.tsx'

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
})
