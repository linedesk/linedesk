import { describe, expect, test } from 'vitest'
import { displayKey, displayKeys, usesCommandKey } from './shortcutKeys.ts'

describe('shortcut modifier by keyboard (#356)', () => {
  test('a Mac, an iPhone and an iPad use ⌘', () => {
    expect(usesCommandKey({ platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe(
      true,
    )
    expect(
      usesCommandKey({ platform: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }),
    ).toBe(true)
    expect(
      usesCommandKey({
        platform: 'MacIntel',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        userAgentData: { platform: 'macOS' },
      }),
    ).toBe(true)
    expect(usesCommandKey({ userAgentData: { platform: 'macOS' } })).toBe(true)
  })

  test('Windows and Linux use Ctrl', () => {
    expect(usesCommandKey({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false)
    expect(usesCommandKey({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(false)
    expect(usesCommandKey({ platform: 'Linux armv81', userAgent: 'Mozilla/5.0 (Linux; Android 15)' })).toBe(false)
  })

  test('⌘ is shown as Ctrl off Apple keyboards, and kept on them', () => {
    expect(displayKey('⌘', false)).toBe('Ctrl')
    expect(displayKeys(['⌘', 'K'], false)).toEqual(['Ctrl', 'K'])
    expect(displayKeys(['⌘', 'A'], false)).toEqual(['Ctrl', 'A'])
    expect(displayKey('⌘S', false)).toBe('Ctrl+S')
    expect(displayKey('⌘↵', false)).toBe('Ctrl+↵')
    expect(displayKey('⌘K', false)).toBe('Ctrl+K')
    expect(displayKey('⌘ K', false)).toBe('Ctrl+K')
    expect(displayKeys(['⇧', 'E'], false)).toEqual(['⇧', 'E'])
    expect(displayKeys(['⌘', 'K'], true)).toEqual(['⌘', 'K'])
    expect(displayKey('⌘S', true)).toBe('⌘S')
  })
})
