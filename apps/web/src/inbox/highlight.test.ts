import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { highlight } from './search.tsx'

test.each([
  ['José Müller called', 'muller', 'Müller'],
  ['ガス漏れの電話がありました。給湯器の故障', '給湯器', '給湯器'],
  ['한국 고객 전화 Kim', 'Kim', 'Kim'],
  ['Jose\u0301 Ramirez', 'ramirez', 'Ramirez'],
])('%s: searching %s marks %s', (text, query, marked) => {
  expect(renderToStaticMarkup(highlight(text, query))).toContain(`<mark>${marked}</mark>`)
})

test.each([
  ['が給湯器の', '給湯器', 'が<mark>給湯器</mark>の'],
  ['한국 고객 전화 Kim', '한국', '<mark>한국</mark> 고객 전화 Kim'],
  ['Jose\u0301 Ramirez', 'jose', '<mark>Jose\u0301</mark> Ramirez'],
  ['José Müller called', 'jose', '<mark>José</mark> Müller called'],
])('%s: searching %s renders %s', (text, query, html) => {
  expect(renderToStaticMarkup(highlight(text, query))).toBe(html)
})

test('clips a long hit around the original match, not the folded index', () => {
  const text = `${'あ'.repeat(20)}が給湯器の故障です。ほかの説明が続きます。`
  const html = renderToStaticMarkup(highlight(text, '給湯器', 24))
  expect(html).toContain('<mark>給湯器</mark>')
  expect(html.startsWith('…')).toBe(true)
})
