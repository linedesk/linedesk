// The Linedesk desktop app for macOS and Windows (apps/desktop, Electron around these same pages). Its preload gives
// the server's own pages `window.linedeskDesktop`; in a browser and in the mobile app it is missing and everything
// here says "no". Unlike the mobile app (native/mobile/platform.ts isNativeApp), the desktop app is no store app: buying
// works in it as on the web.
import { brandName } from '../../brand.ts'
import { i18n, onLocaleChange } from '../../i18n/index.tsx'
import { callHash } from '../../shell/useRoute.ts'

/** A notification about a call (one per call id; a newer one replaces it). */
export type DesktopNotice = { id: string; title: string; body: string; urgent: boolean }

/** The bridge (apps/desktop/src/preload.ts and bridge.ts on the other side). */
export interface DesktopBridge {
  platform: 'mac' | 'windows' | 'linux'
  version: string
  /** Opens the server's sign-in page in the system browser; resolves with the loopback address it came back on. */
  signIn(url: string): Promise<{ url: string }>
  notify(notice: DesktopNotice): void
  setLabels(labels: Record<string, string>): void
  setBadge(count: number, description: string): void
  /** Whether the app opens when the person signs in to the computer; null where it cannot (a development build). */
  getOpenAtLogin(): Promise<boolean | null>
  setOpenAtLogin(on: boolean): Promise<void>
  onOpenCall(fn: (id: string) => void): () => void
}

/** The desktop app's bridge, or null in a browser and in the mobile app. */
export const desktopApp = (): DesktopBridge | null =>
  typeof window === 'undefined' ? null : ((window as { linedeskDesktop?: DesktopBridge }).linedeskDesktop ?? null)

/** True inside the desktop app. */
export const isDesktopApp = (): boolean => desktopApp() !== null

/** The menus' and the tray's words in the person's language (the shell carries none of its own). */
function menuLabels(): Record<string, string> {
  const { t } = i18n()
  const brand = brandName()
  return {
    open: t('shell.desktop.open', { brand }),
    settings: t('shell.desktop.settings'),
    quit: t('shell.desktop.quit', { brand }),
    back: t('shell.desktop.back'),
    forward: t('shell.desktop.forward'),
    reload: t('shell.desktop.reload'),
    file: t('shell.desktop.file'),
    edit: t('shell.desktop.edit'),
    view: t('shell.desktop.view'),
    window: t('shell.desktop.window'),
    help: t('shell.desktop.help'),
    docs: t('shell.desktop.docs', { brand }),
    moveTitle: t('shell.desktop.moveTitle', { brand }),
    moveText: t('shell.desktop.moveText', { brand }),
    moveButton: t('shell.desktop.moveButton'),
    notNow: t('shell.desktop.notNow'),
  }
}

/** Once at start in the desktop app: a class for its CSS, and a clicked notification opens its call here. */
export function startDesktopApp() {
  const desktop = desktopApp()
  if (!desktop) return
  document.documentElement.classList.add('desktop-app', `desktop-${desktop.platform}`)
  desktop.onOpenCall(id => {
    window.location.hash = callHash(id)
  })
}

/** After the first paint (the language is loaded), and again when it changes: the menus' words. */
export function desktopAppReady() {
  const desktop = desktopApp()
  if (!desktop) return
  desktop.setLabels(menuLabels())
  onLocaleChange(() => desktop.setLabels(menuLabels()))
}
