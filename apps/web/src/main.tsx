import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { AppSignInPage } from './native/sign-in/AppSignInPage.tsx'
import { readAppSignInPage } from './native/sign-in/appSignIn.ts'
import { desktopAppReady, startDesktopApp } from './native/desktop/bridge.ts'
import { nativeAppReady, startNativeApp } from './native/mobile/init.ts'
import { OpenedInDesktopPage } from './native/desktop/OpenedInDesktopPage.tsx'
import { desktopLinkHere } from './native/desktop/openInDesktop.ts'
// Fonts ship with the app: no request to a font CDN when a self-hosted install opens.
import '@fontsource/geist/400.css'
import '@fontsource/geist/500.css'
import '@fontsource/geist/600.css'
import '@fontsource/geist/700.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import './styles.css'
import './app.css'
import './mobile.css'
import { captureAttribution } from './attribution.ts'
import { captureOpenRouterReturn } from './admin/openrouterAuth.ts'
import { fetchAuthMethods } from './auth.ts'
import { activate, initialLocale, languageFromAddress, LocaleRoot } from './i18n/index.tsx'
import { startErrorReporting } from './errorReporting.ts'
import { startErrorLog } from './feedback/errorLog.ts'
import { loadBrand } from './brand.ts'
import { loadLiveCoverage } from './liveCoverage.ts'
import { NewVersionBar } from './shell/NewVersionBar.tsx'
import { registerServiceWorker } from './serviceWorker.ts'
import { watchUnauthorized } from './signedOutWatch.ts'
import { installTooltips } from './ui/tooltips.ts'

// Inside the iOS or Android app: status bar, back button, links (native/mobile/init.ts). Nothing in a browser.
startNativeApp()
// Inside the desktop app: notifications' clicks, its CSS class (native/desktop/bridge.ts). Nothing in a browser.
startDesktopApp()
// Signed out on any screen: the app goes to the sign-in page (signedOutWatch.ts, App.tsx).
watchUnauthorized()
// The last errors on the page, for Help › Report a bug (feedback/errorLog.ts).
startErrorLog()
// Sentry only when the install sends a DSN (errorReporting.ts); nothing is loaded otherwise.
void fetchAuthMethods({ attempts: 3 })
  .then(methods => startErrorReporting(methods.errorReporting))
  .catch(() => {})
installTooltips()
void loadBrand()
// The carrier's prices as the server has them now (liveCoverage.ts).
void loadLiveCoverage()
registerServiceWorker()

// Where this visit came from (utm_* in the address, the referring site), kept for the sign-up (attribution.ts).
captureAttribution()

// Back from "Connect with OpenRouter": keep its answer for Server admin › Providers and clear the address.
const openRouterBack = captureOpenRouterReturn(window.location.search)
if (openRouterBack) window.history.replaceState(null, '', `${window.location.pathname}${openRouterBack}`)

// The Linedesk app's provider sign-in, in the system browser (native/sign-in/appSignIn.ts): only its own page, not the app.
const appSignIn = readAppSignInPage()
// A link from an email that this browser hands to the desktop app (native/desktop/openInDesktop.ts): only a note stays here.
const toDesktop = appSignIn ? null : desktopLinkHere()
if (toDesktop) window.location.href = toDesktop

// The language's messages load before the first render (the static boot line shows meanwhile), so no English flashes.
// A language that fails to load leaves English.
void activate(initialLocale(), { remember: !languageFromAddress() })
  .catch(() => {})
  .finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <LocaleRoot>
          {appSignIn ? (
            <AppSignInPage page={appSignIn} />
          ) : toDesktop ? (
            <OpenedInDesktopPage link={toDesktop} />
          ) : (
            <>
              <App />
              <NewVersionBar />
            </>
          )}
        </LocaleRoot>
      </StrictMode>,
    ),
  )
  .then(() =>
    requestAnimationFrame(() => {
      nativeAppReady()
      desktopAppReady()
    }),
  )
