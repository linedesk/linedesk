import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { TextArea } from '../settings/fields.tsx'
import { Textarea } from './form.tsx'

// An Arabic greeting in a field without a direction showed its words in the wrong order (staging run 2026-12-05).
test('free-text fields follow the direction of their text', () => {
  expect(renderToStaticMarkup(<Textarea defaultValue="مرحبا" />)).toContain('dir="auto"')
  expect(renderToStaticMarkup(<TextArea id="g" value="مرحبا بكم في Al Noor" onChange={() => {}} />)).toContain(
    'dir="auto"',
  )
})
