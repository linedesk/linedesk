import { afterAll, expect, test } from 'vitest'
import { compareNames } from './format.ts'
import { activate } from './index.tsx'

afterAll(() => activate('en', { remember: false }))

test('names sort in the app language, not the browser one', async () => {
  const names = ['Zane', 'Nube', 'Ñandú', 'Ana']
  await activate('en', { remember: false })
  expect([...names].sort(compareNames)).toEqual(['Ana', 'Ñandú', 'Nube', 'Zane'])
  await activate('es', { remember: false })
  expect([...names].sort(compareNames)).toEqual(['Ana', 'Nube', 'Ñandú', 'Zane'])
})
