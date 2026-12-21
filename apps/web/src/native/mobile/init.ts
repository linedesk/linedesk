// What the web app does once at start inside the Linedesk app (apps/mobile): the status bar, the splash screen, the
// Android back button, links from emails (universal links / app links) and the page's edges around the notch.
// Nothing here runs in a browser.
import { i18n } from '../../i18n/index.tsx'
import { App, Keyboard, SplashScreen, StatusBar } from './plugins.ts'
import { prepareNativePush } from './push.ts'
import { nativePlatform } from './platform.ts'

/**
 * A link to the app's own server that should show here: only its start page (`/`, with the page in the hash, as links
 * in emails are), the one path besides the sign-in hand-back that the app claims (apps/api/src/app-links.ts, the
 * Android intent filter). The hand-back belongs to the sign-in that waits for it (native/sign-in/appSignIn.ts); any other path
 * (the API, a download) never loads in the app's web view. Links elsewhere open in the system browser (Capacitor's
 * default).
 */
export const pageToOpen = (url: string, origin = window.location.origin) => {
  try {
    const u = new URL(url)
    return u.origin === origin && u.pathname === '/'
  } catch {
    return false
  }
}

/**
 * What Android's back button closes first. Not the small cards on the inbox (.star-card: the star prompt, the passkey
 * card): they are dialogs too, but no layer over the page, and only an answer closes them, not Escape.
 */
const OPEN_ON_TOP = '[role="dialog"]:not(.star-card), [role="menu"], [role="listbox"], .app.nav-open'

/**
 * Android's back button: first closes what is open on top (a dialog, a menu, the navigation drawer: they all close on
 * Escape), then goes back in the app's history, and at the start puts the app in the background like other apps.
 */
function onBack(canGoBack: boolean) {
  const open = document.querySelector(OPEN_ON_TOP)
  if (open) {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return
  }
  if (canGoBack && window.history.length > 1) window.history.back()
  else void App.minimizeApp()
}

export function startNativeApp() {
  const platform = nativePlatform()
  if (!platform) return
  const root = document.documentElement
  root.classList.add('native-app', `native-${platform}`)
  // The page reaches under the status bar and the home indicator; the CSS keeps content inside the safe area.
  const viewport = document.querySelector('meta[name="viewport"]')
  viewport?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover')

  void StatusBar.setStyle({ style: 'LIGHT' }).catch(() => {})
  if (platform === 'android') {
    void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {})
    void StatusBar.setBackgroundColor({ color: '#FAFAF8' }).catch(() => {})
    void App.addListener('backButton', ({ canGoBack }) => onBack(canGoBack))
  } else {
    // Above the keyboard: the "Done" bar iOS adds over forms.
    void Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => {})
  }
  // A link from an email (https://app…/#call/…) opened the app: show that page.
  void App.addListener('appUrlOpen', ({ url }) => {
    if (pageToOpen(url) && url !== window.location.href) window.location.href = url
  })
}

/**
 * After the first paint of the app (its language is loaded): the splash screen goes, and when the phone already allows
 * notifications, Android's calls channel is made (native/mobile/push.ts prepareNativePush), signed in or not.
 */
export function nativeAppReady() {
  if (!nativePlatform()) return
  void SplashScreen.hide({ fadeOutDuration: 150 }).catch(() => {})
  void prepareNativePush(i18n().t('account.notify.callsChannel')).catch(() => {})
}
