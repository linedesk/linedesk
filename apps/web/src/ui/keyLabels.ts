// The app writes its shortcuts with the Mac's ⌘. Windows, Linux and Android keyboards have no ⌘: the same shortcuts
// take Ctrl there (the key handlers accept metaKey or ctrlKey), so on those systems the hints name Ctrl instead.

type PlatformInfo = { platform?: string; userAgent?: string; userAgentData?: { platform?: string } }

/** A Mac, iPhone or iPad: its keyboard has ⌘. iPadOS can report itself as a Mac, which still has ⌘. */
export function isApplePlatform(nav: PlatformInfo | undefined): boolean {
  if (!nav) return true
  const named = nav.userAgentData?.platform || nav.platform || ''
  if (named) return /mac|iphone|ipad|ipod|ios/i.test(named)
  return /Macintosh|iPhone|iPad|iPod/.test(nav.userAgent ?? '')
}

const onApple = isApplePlatform(typeof navigator === 'undefined' ? undefined : navigator)

// i18n-ignore: a key's name as the keyboard prints it; keys stay out of the catalogs, like ⌘ and Esc (docs/translations.md)
export const CTRL = 'Ctrl'

/** One key as this device's keyboard names it: ⌘ is Ctrl off Apple devices. */
export const keyLabel = (key: string, apple = onApple): string => (key === '⌘' && !apple ? CTRL : key)

/** A combination as a title or a sentence writes it ('⌘S', '⌘ K', '⌘↵'): 'Ctrl+S' off Apple devices. */
export function keysText(keys: string, apple = onApple): string {
  if (apple || !keys.startsWith('⌘')) return keys
  return `${CTRL}+${keys.slice(1).trim()}`
}
