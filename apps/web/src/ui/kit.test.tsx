import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Button, Kbd } from './kit.tsx'

describe('Kbd and shortcut keys', () => {
  test('a Button with a shortcut hides the key from its accessible name', () => {
    const html = renderToStaticMarkup(
      <Button shortcut={['S']} title="Save (S)">
        Save
      </Button>,
    )
    // The key stays visible, but inside aria-hidden so a screen reader (and axe's
    // label-content-name-mismatch check) only sees "Save".
    expect(html).toContain('<span class="k-kbds" aria-hidden="true"><kbd class="k-kbd">S</kbd></span>')
    expect(html).toContain('<span>Save</span>')
  })

  test('a standalone Kbd still reads its keys', () => {
    const html = renderToStaticMarkup(<Kbd keys={['J', 'K']} />)
    expect(html).toBe('<span class="k-kbds"><kbd class="k-kbd">J</kbd><kbd class="k-kbd">K</kbd></span>')
  })
})

// #356: on Windows and Linux the shortcut hints show Ctrl, because the shortcuts work with Ctrl there.
test('Kbd shows Ctrl instead of ⌘ on Windows and Linux', () => {
  const apple = /mac|iphone|ipad|ipod/i.test(navigator.platform) || /Macintosh|iPhone|iPad/.test(navigator.userAgent)
  const mod = apple ? '⌘' : 'Ctrl'
  expect(renderToStaticMarkup(<Kbd keys={['⌘', 'K']} />)).toBe(
    `<span class="k-kbds"><kbd class="k-kbd">${mod}</kbd><kbd class="k-kbd">K</kbd></span>`,
  )
})
