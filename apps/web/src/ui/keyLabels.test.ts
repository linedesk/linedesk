import { describe, expect, it } from 'vitest'
import { isApplePlatform, keyLabel, keysText } from './keyLabels.ts'

describe('isApplePlatform (#356)', () => {
  it('finds ⌘ on a Mac, iPhone and iPad', () => {
    expect(isApplePlatform({ userAgentData: { platform: 'macOS' } })).toBe(true)
    expect(isApplePlatform({ platform: 'MacIntel' })).toBe(true)
    expect(isApplePlatform({ platform: 'iPhone' })).toBe(true)
    expect(isApplePlatform({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' })).toBe(true)
  })
  it('finds no ⌘ on Windows, Linux and Android', () => {
    expect(isApplePlatform({ userAgentData: { platform: 'Windows' }, platform: 'Win32' })).toBe(false)
    expect(isApplePlatform({ platform: 'Win32' })).toBe(false)
    expect(isApplePlatform({ platform: 'Linux x86_64' })).toBe(false)
    expect(isApplePlatform({ userAgentData: { platform: 'Android' } })).toBe(false)
  })
  it('keeps ⌘ when nothing says which system it is', () => {
    expect(isApplePlatform(undefined)).toBe(true)
  })
})

describe('key labels off Apple devices (#356)', () => {
  it('names ⌘ as Ctrl and leaves other keys alone', () => {
    expect(keyLabel('⌘', false)).toBe('Ctrl')
    expect(['⇧', 'E', 'esc', '?'].map(k => keyLabel(k, false))).toEqual(['⇧', 'E', 'esc', '?'])
  })
  it('writes ⌘ combinations as Ctrl+', () => {
    expect(keysText('⌘S', false)).toBe('Ctrl+S')
    expect(keysText('⌘ K', false)).toBe('Ctrl+K')
    expect(keysText('⌘↵', false)).toBe('Ctrl+↵')
    expect(keysText('Esc', false)).toBe('Esc')
  })
  it('keeps ⌘ on Apple devices', () => {
    expect(keyLabel('⌘', true)).toBe('⌘')
    expect(keysText('⌘ K', true)).toBe('⌘ K')
  })
})
