import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { windowsBadge } from './badge.ts'

test('the Windows overlay caps the icon only, and clearing it restores the tray name', () => {
  for (let count = 1; count <= 12; count++) {
    const description = `Ungelesen: ${count}`
    const badge = windowsBadge(count, description, 'Linedesk')
    assert.ok(badge?.icon)
    assert.equal(badge.icon, count < 10 ? `badge-${count}.png` : 'badge-9+.png')
    assert.ok(existsSync(new URL(`../static/${badge.icon}`, import.meta.url)))
    assert.equal(badge.description, description)
    assert.equal(badge.tooltip, `Linedesk — ${description}`)
  }
  assert.deepEqual(windowsBadge(0, '', 'Linedesk'), { icon: null, description: '', tooltip: 'Linedesk' })
})

test('the overlay rejects missing, malformed or oversized descriptions', () => {
  for (const value of [undefined, 1, {}, ' ', 'a'.repeat(301)]) assert.equal(windowsBadge(1, value, 'Linedesk'), null)
})
