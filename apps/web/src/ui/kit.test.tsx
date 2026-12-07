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
