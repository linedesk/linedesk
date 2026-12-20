// Shortcut hints name the modifier key the way the keyboard in front of the user does: ⌘ on a Mac, an iPhone or an
// iPad, Ctrl on Windows and Linux (where the same shortcuts work with Ctrl).

/** Whether this device's shortcut modifier is the ⌘ key: a Mac, an iPhone or an iPad (iPadOS reports itself as a Mac). */
export function usesCommandKey(
  nav:
    | { platform?: string; userAgent?: string; userAgentData?: { platform?: string } }
    | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): boolean {
  if (!nav) return true
  const platform = nav.userAgentData?.platform || nav.platform || ''
  return /mac|iphone|ipad|ipod/i.test(platform) || /Macintosh|Mac OS X|iPhone|iPad|iPod/.test(nav.userAgent ?? '')
}

/**
 * A key as it is shown on this keyboard. `⌘` on its own (one key of a pair, `['⌘', 'K']`) becomes `Ctrl`; a `⌘`
 * written together with its key (`⌘S`, `⌘K`) becomes `Ctrl+S`, `Ctrl+K`, as the help center writes it.
 */
export function displayKey(key: string, command = usesCommandKey()): string {
  if (command || !key.includes('⌘')) return key
  // i18n-ignore: keyboard key names (Ctrl, like ⌘ and ⇧), the same in every language
  return key === '⌘' ? 'Ctrl' : key.replace(/⌘\s*/g, 'Ctrl+')
}

/** The keys of one shortcut as they are shown on this keyboard. */
export const displayKeys = (keys: string[], command = usesCommandKey()): string[] =>
  keys.map(k => displayKey(k, command))
