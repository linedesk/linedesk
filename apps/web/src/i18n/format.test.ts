import { afterAll, describe, expect, test } from 'vitest'
import { compareNames } from './format.ts'
import { activate } from './index.tsx'

// Two names whose order depends on the language: Spanish has ñ as a letter of its own after n, so Penz comes before
// Peña; in English the tilde is only an accent on the n, so Peña comes first (CLAUDE.md rule 10).
const members = ['Peña', 'Penz']
const sorted = () => [...members].sort(compareNames)

describe('names sort in the language the person chose', () => {
  afterAll(() => activate('en', { remember: false }))

  test('English: Peña, then Penz', async () => {
    await activate('en', { remember: false })
    expect(sorted()).toEqual(['Peña', 'Penz'])
  })

  test('Spanish: Penz, then Peña', async () => {
    await activate('es', { remember: false })
    expect(sorted()).toEqual(['Penz', 'Peña'])
  })
})
