import { type EnrolmentCode, rememberEnrolmentCode } from './enrolment-code.ts'
import { browserPlace } from './countryHint.ts'
import { passkeyClient } from '@better-auth/passkey/client'
import { emailOTPClient, inferAdditionalFields, organizationClient } from 'better-auth/client/plugins'
import type { AuthMethods, LegalLinks, SsoMethod } from '@linedesk/api/auth-types'
import { createAuthClient } from 'better-auth/react'
import type { BuyOffer, FirstUse, MyPartner, OnboardingStep, StarPrompt } from '@linedesk/actions'
import type { PlanPrices } from '@linedesk/db/types'

import type { Impersonation } from './impersonation.ts'
import { authErrorMessage, noAccountText } from './sign-in-code.ts'
import { readLastUsedMethod } from './sign-in-methods.ts'
import { announceSwitch } from './tabWorkspace.ts'
import { brandName } from './brand.ts'
import { i18n } from './i18n/index.tsx'
import { desktopApp, isDesktopApp } from './native/desktop/bridge.ts'
import { isNativeApp } from './native/mobile/platform.ts'

export type { AuthMethods, LegalLinks, SsoMethod }

export const auth = createAuthClient({
  // Same origin as the page (the API is proxied). Not read at import time, so tests can load this module without a browser.
  baseURL: typeof window === 'undefined' ? undefined : window.location.origin,
  plugins: [
    organizationClient(),
    emailOTPClient(),
    passkeyClient(),
    // The UI language fields of the user (apps/api/src/user-locale.ts), set through updateUser.
    inferAdditionalFields({
      user: { locale: { type: 'string', required: false }, localeAuto: { type: 'string', required: false } },
    }),
  ],
})

/** Whether this server can set up phone numbers and with which carrier. `detail` (what the server lacks) only reaches instance admins. */
/** `canAttach`: the member may connect a number already in the carrier account (else only a new one). */
/** `buy`: where a number can be bought on the carrier account (numberBuyOffers); absent from an older server. */
export type PhoneSetupStatus = {
  provider: string | null
  available: boolean
  detail: string | null
  canAttach: boolean
  buy?: BuyOffer[]
  /** Whose carrier account numbers are set up on: the install's, or the workspace's own; absent from an older server. */
  account?: 'install' | 'workspace'
}
/** Present while the workspace is in onboarding and this member may finish it. */
/**
 * `businessLookup`: the install can look businesses up by name and city. `websiteImport`: whether the business step
 * may offer to read the website: `no_model` without a language model, `paused` when today's lookups are used up or
 * turned off. Both absent in what an older version remembered.
 */
export type WebsiteImport = 'on' | 'no_model' | 'paused'
export type OnboardingState = {
  step: Exclude<OnboardingStep, 'done'>
  phone: PhoneSetupStatus
  businessLookup?: boolean
  websiteImport?: WebsiteImport
  /** Waiting for its trial with its setup done before (it left its partner): only the card is left (`activate`). */
  onlyCard?: true
}

/**
 * What starting the trial (or the plan, after a refused trial: `trialDays` null) means, as the activation step shows
 * it and the API records it with the accepted terms: the plan's price before tax, the first
 * charge's date (null without a trial: today), the days before it a reminder email goes out, what
 * the plan includes, and the terms in effect (null: the install has none, and Checkout cannot start).
 */
export type Activation = {
  planCents: number
  interval: 'month' | 'year'
  /**
   * The plan's price per interval, for the Monthly / Yearly switch before Checkout (`planCents` is the bill's
   * interval's). Absent from an older server: no switch.
   */
  planCentsByInterval?: { month: number; year: number }
  trialDays: number | null
  firstChargeAt: string | null
  reminderDays: number[]
  includedMinutes: number
  standardMicrosPerMinute: number
  /**
   * Calls at the same time (LIN-450): included per workspace, and the add-on the step offers (more in steps of `step`,
   * up to `maxExtra`, at `extraCallCents` a month each). Absent from an older server: no add-on on the step.
   */
  calls?: { included: number; step: number; maxExtra: number; extraCallCents: number }
  /**
   * The install's prices for the shared plan card (ui/PlanCard.tsx). Absent from an older server: no included rows and no
   * "See all details".
   */
  prices?: PlanPrices
  terms: LegalTerms | null
}

/** The install's terms and privacy policy: the links, and the version of the text behind each (A9). */
export type LegalTerms = { termsUrl: string; termsVersion: string; privacyUrl: string; privacyVersion: string }

export type Me = {
  actorId: string
  /** How the install syncs reads: Electric, or polling without it (READ_SYNC=poll); absent from an older server. */
  readSync?: 'electric' | 'poll'
  role: string
  permissions: string[]
  /** The member's own profile picture; null or absent (an older version remembered it): the initials show. */
  avatarUrl?: string | null
  /** An owner or admin changed the member's name or picture last; null when they did (absent from an older server). */
  profileChangedBy?: { name: string; at: string } | null
  /** `iconUrl`: the workspace icon (Workspace settings › General); null or absent: the initial shows. */
  /**
   * `billingState`: on a bill, `pending_payment` until Checkout, then `active` or `suspended`; null or absent off
   * billing. `trialDays` and `plan`: while `pending_payment`, the install's free trial length and the plan's price at
   * the chosen interval. `includedNumberMaxCents`: on a bill, up to which carrier price a month the first number is included (every other number costs its carrier price; null: free or no bill).
   */
  workspace: {
    id: string
    name: string
    /** Made by sign-up and not named yet (a placeholder name): the Business step asks for the name. */
    unnamed?: boolean
    disabled?: boolean
    iconUrl?: string | null
    billingState?: 'pending_payment' | 'active' | 'suspended' | null
    /**
     * This install bills its workspaces (Linedesk Cloud), whether or not this one is on a bill yet; absent from an
     * older server (then only `billingState` tells).
     */
    billingOn?: boolean
    /** A white-label client on its partner's bill: no prices anywhere in the workspace (absent from an older server). */
    partnerManaged?: boolean
    /**
     * The member is here through a white-label partner's team (a client workspace they work in for the partner), not
     * as one of the workspace's own people (absent from an older server).
     */
    viaPartner?: boolean
    trialDays?: number | null
    plan?: { interval: 'month' | 'year'; cents: number } | null
    includedNumberMaxCents?: number | null
    /** In the free trial: when it ends, the day of the first charge; null otherwise (absent from an older server). */
    trialEndsAt?: string | null
    /**
     * While `pending_payment`, for the bill's owner: what the onboarding's last step (`activate`) shows before
     * Checkout; null otherwise (absent from an older server).
     */
    activation?: Activation | null
  } | null
  /** Every workspace this member belongs to, by name (absent in what an older version remembered). */
  workspaces?: { id: string; name: string; disabled?: boolean; iconUrl?: string | null }[]
  onboarding: OnboardingState | null
  /**
   * After onboarding, for owners and admins: what "Find your business" offers when they go through the setup steps
   * again from the settings (onboarding/StepByStep.tsx). Null otherwise; absent from an older server.
   */
  businessSetup?: Pick<OnboardingState, 'businessLookup' | 'websiteImport'> | null
  /** null for members who cannot change settings. */
  phoneSetup: PhoneSetupStatus | null
  /** Set while an instance admin is signed in as this user. */
  impersonation: Impersonation | null
  /** The UI language the member chose; null: Automatic (follows the browser). Absent from an older server. */
  locale?: string | null
  /** What Automatic last resolved to in the member's browser (for emails). */
  localeAuto?: string | null
  /** When the session ends unless it is used again; null for an API key (absent in what an older version remembered). */
  sessionExpiresAt?: string | null
  /** An instance admin whose session has not passed the passkey check for Server admin: what is still missing. */
  adminSecondFactor?: AdminSecondFactor | null
  /** An instance admin without a passkey: their first needs the enrolment code another admin (or the CLI) gave them. */
  passkeyEnrolment?: boolean
  /** Whether the member has a passkey; null when this install has passkeys off (absent in what an older version remembered). */
  hasPasskey?: boolean | null
  /** An instance admin's authenticator app, the alternative to the passkey for Server admin; null for everyone else. */
  hasAuthenticator?: boolean | null
  /** This session's check was a passkey sign-in (not the app's code): changing the authenticator app needs it. */
  passkeySignedIn?: boolean
  /** The address is not confirmed yet: the app asks for a code, and sensitive actions wait for it. */
  emailUnconfirmed?: boolean
  /** How this install introduces a new workspace after onboarding: tour, sample calls, both or off. */
  firstUse?: FirstUse
  /** The GitHub star prompt while it is due for this member (absent in what an older version remembered). */
  starPrompt?: StarPrompt | null
  /** An instance admin who chose to set up this install by hand: no agent setup page first (absent for others). */
  setupByHand?: boolean
  /** The white-label partners whose team the person is on (the partner area, `#partner`); absent from an older server. */
  partners?: MyPartner[]
  /** Set by the web app (session.ts partnersHere): partners listed with `areaOrigin`, whose area opens elsewhere. */
  partnersElsewhere?: MyPartner[]
  /**
   * A Cloud customer may add a workspace of their own (the workspace menu's "New workspace…", the sign-up page without
   * the email step): whether its plan gets a free trial (one per account), the interval of their latest bill, and a
   * sign-up still waiting for Checkout, which the menu opens instead. Null or absent: not offered.
   */
  newWorkspace?: NewWorkspaceOffer | null
  /**
   * The terms changed since this person, the owner of a bill, last accepted them: the app asks once (TermsUpdate.tsx,
   * LIN-420). Null or absent: nothing to accept.
   */
  termsUpdate?: LegalTerms | null
}

/** `Me.newWorkspace`, as the API decides it (apps/api/src/signup-handlers.ts `newWorkspaceOffer`). */
export type NewWorkspaceOffer = {
  trial: boolean
  interval: 'month' | 'year'
  waiting: { id: string; name: string } | null
}

/**
 * What an instance admin still has to do before Server admin (apps/api/src/admin-second-factor.ts): `confirm` with
 * their passkey in this session (it counts 12 hours), `enrol` their first passkey (with an enrolment code), or confirm
 * their `email` address first (adding a passkey needs it).
 */
export type AdminSecondFactor = 'email' | 'enrol' | 'confirm'

/**
 * An instance admin: the one check for every place that offers Server admin or its links (Server admin › Providers). One who still
 * has to pass the passkey check (`adminSecondFactor`, sent only to instance admins) counts too: Admin opens on that
 * prompt, so the link still leads to the fix.
 */
export const isInstanceAdmin = (me: Pick<Me, 'permissions' | 'adminSecondFactor'>): boolean =>
  me.permissions.includes('instance:admin') || Boolean(me.adminSecondFactor)

/** Who am I and which workspace am I in? null when signed out or without a workspace. */
export async function fetchMe(): Promise<Me | null> {
  const res = await fetch('/v1/me', { credentials: 'include' })
  return res.ok ? ((await res.json()) as Me) : null
}

/** The signed-in account's id, or null when signed out. */
export async function signedInAccount(): Promise<string | null> {
  return (await auth.getSession()).data?.user.id ?? null
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Keeps trying while the API is unreachable (for example during a restart), so the screen recovers by itself.
 * With `attempts`, gives up after that many tries and throws, so a page can show its error instead.
 */
export async function fetchAuthMethods({
  retryMs = [500, 1000, 2000, 4000, 8000],
  attempts = Number.POSITIVE_INFINITY,
} = {}): Promise<AuthMethods> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch('/v1/auth-methods').catch(() => null)
    if (res?.ok) return (await res.json()) as AuthMethods
    if (attempt >= attempts) throw new Error(i18n().t('auth.error.methodsUnreachable'))
    await wait(retryMs[Math.min(attempt - 1, retryMs.length - 1)] ?? 8000)
  }
}

/** The first admin of a fresh install, with the setup code from the server log (apps/api/src/setup.ts). Signs them in. */
export async function completeSetup(input: { code: string; name: string; email: string; password: string }) {
  const res = await fetch('/v1/setup', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
    throw new Error(body?.error ?? body?.message ?? i18n().t('auth.setup.failed'))
  }
  const body = (await res.json().catch(() => ({}))) as { signedIn?: boolean; enrolment?: EnrolmentCode | null }
  // The first passkey's enrolment code: Account › Sign-in & security fills it in (enrolment-code.ts).
  rememberEnrolmentCode(body.enrolment)
  return body
}

/**
 * `country`: where the business is, only when picked (saved as set); null: left as prefilled, so it stays Automatic and
 * a number connected later still decides it. The time zone and browser language go along: the API keeps the country
 * hint the field was prefilled with (country-hint.ts), only its two-letter code.
 */
export async function createWorkspace(name: string, country: string | null) {
  const res = await fetch('/v1/workspaces', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    // The workspace's time zone for working hours; the API falls back to US Eastern.
    body: JSON.stringify({ name, ...(country ? { country } : {}), ...browserPlace() }),
  })
  const body = (await res.json().catch(() => ({}))) as { error?: string; workspace?: { id: string } }
  if (!res.ok) throw new Error(body.error ?? i18n().t('auth.createWorkspace.failed'))
  // The new workspace is now the session's: other open tabs say which one they are on.
  if (body.workspace) announceSwitch(body.workspace.id)
}

/** Where the API sends the browser back to: errors arrive as `?error=CODE` on the sign-in screen. */
// A successful sign-in returns to the page it started from (`#account` after "Sign in again").
/**
 * Where a provider sign-in comes back to: this page with its query, so the sign-up page keeps its plan and interval
 * (`/signup?plan=partner` came back as a business sign-up without it, LIN-931); a past redirect error is left out.
 */
export const providerReturn = (here: string = window.location.href) => {
  const url = new URL(here)
  url.searchParams.delete('error')
  url.searchParams.delete('error_description')
  return { callbackURL: url.href, errorCallbackURL: url.href }
}

/**
 * A code request's fetch options that keep the wait Better Auth's own limit per IP sends only as `X-Retry-After`: it is
 * put on the error as `retryAfter`, like the API's own code limits answer it (LIN-661), so the page says when.
 */
function keepRetryAfter() {
  let retryAfter: number | null = null
  const fetchOptions = {
    onError: (context: { response: Response }) => {
      const header = Number(context.response.headers.get('x-retry-after'))
      retryAfter = Number.isFinite(header) && header > 0 ? header : null
    },
  }
  const withWait = <R extends { error: unknown }>(res: R): R => {
    const error = res.error as { retryAfter?: unknown } | null
    if (error && typeof error === 'object' && error.retryAfter === undefined && retryAfter)
      error.retryAfter = retryAfter
    return res
  }
  return { fetchOptions, withWait }
}

/** Emails a sign-in code. The answer is the same whether or not the address has an account. */
export async function requestSignInCode(email: string) {
  const { fetchOptions, withWait } = keepRetryAfter()
  return withWait(await auth.emailOtp.sendVerificationOtp({ email, type: 'sign-in', fetchOptions }))
}

/** "Forgot password?": a code to this address, if it has an account (the answer is the same either way). */
export async function requestPasswordResetCode(email: string) {
  const { fetchOptions, withWait } = keepRetryAfter()
  return withWait(await auth.emailOtp.requestPasswordReset({ email, fetchOptions }))
}

/** Sets a new password with the emailed code. Every session of the account ends; sign in with it afterwards. */
export function resetPasswordWithCode(email: string, otp: string, password: string) {
  return auth.emailOtp.resetPassword({ email, otp, password })
}

/** Signs in with the emailed code (there is no sign-up; an invited address gets its account on this first sign-in). */
export function signInWithCode(email: string, otp: string) {
  return auth.signIn.emailOtp({ email, otp })
}

/**
 * Whether this browser can use passkeys: WebAuthn, on https or localhost. Not in the macOS desktop app yet: Electron
 * offers passkeys there only to a signed app with the server as its associated domain (app.configureWebAuthn), which
 * the app does not have before its first signed release.
 */
export function passkeySupported(): boolean {
  if (desktopApp()?.platform === 'mac') return false
  return typeof window !== 'undefined' && window.isSecureContext && typeof window.PublicKeyCredential === 'function'
}

/** Asks the browser for one of this site's passkeys and signs in with it. Only existing accounts have one. */
export function signInWithPasskey() {
  return auth.signIn.passkey()
}

/**
 * Leaves the page for the provider; the session exists when the browser comes back. In the Linedesk app (phone or
 * desktop) the provider page opens in the system's sign-in browser instead and the session comes back by a one-use code (native/sign-in/appSignIn.ts):
 * Google refuses sign-ins inside an app's web view. `cancelled`: the person closed that browser, nothing to say.
 */
export async function startSso(
  method: SsoMethod,
): Promise<{ error: { code?: string; message?: string } | null; cancelled?: true }> {
  if (!isNativeApp() && !isDesktopApp()) {
    const res = await auth.signIn.social({ provider: method.id, ...providerReturn() })
    return { error: res.error }
  }
  const { nativeProviderSignIn } = await import('./native/sign-in/appSignIn.ts')
  const { error } = await nativeProviderSignIn(method.id)
  if (error === 'cancelled' || error === 'user_cancelled_authorize' || error === 'access_denied')
    return { error: null, cancelled: true }
  if (error) return { error: { code: error, message: redirectErrorMessage(error, method.id) } }
  // Signed in: the app starts again on the session (like a provider's redirect back on the web).
  window.location.reload()
  return { error: null }
}

const providerNames: Record<string, string> = {
  google: 'Google',
  apple: 'Apple',
  microsoft: 'Microsoft',
  github: 'GitHub',
}

/** The provider didn't prove the address, so it signs nobody in (the API's account-linking rule). */
const unprovenEmail = (provider: string | null) => {
  const name = provider && providerNames[provider]
  return name ? i18n().t('auth.redirect.unproven', { provider: name }) : i18n().t('auth.redirect.unprovenUnknown')
}

const redirectErrors: Record<string, (provider: string | null) => string> = {
  // Better Auth's own: the state cookie or record of this sign-in is gone, expired or from another browser.
  state_mismatch: () => i18n().t('auth.redirect.stateMismatch'),
  state_not_found: () => i18n().t('auth.redirect.stateNotFound'),
  invalid_callback_request: () => i18n().t('auth.redirect.invalidCallback'),
  access_denied: () => i18n().t('auth.redirect.accessDenied'),
  account_not_linked: unprovenEmail,
  email_not_found: unprovenEmail,
  SIGNUP_CLOSED: noAccountText,
  // The app's hand-back code was used, too old, or the app that redeemed it did not start the sign-in.
  APP_SIGN_IN_REFUSED: () => i18n().t('auth.redirect.appSignInRefused'),
}

/** The words for a `?error=` code a provider sign-in came back with; unknown codes never show as such. */
export function redirectErrorMessage(code: string, provider: string | null): string {
  const message = Object.hasOwn(redirectErrors, code) ? redirectErrors[code] : undefined
  return message ? message(provider) : authErrorMessage({ code: code.toUpperCase() })
}

/**
 * Reads and clears the `?error=` a failed SSO redirect leaves in the address bar. The provider is the
 * one this device started with (the sign-in page remembers it before leaving).
 */
export function takeRedirectError(): { code: string; message: string } | null {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('error')
  if (!code) return null
  url.searchParams.delete('error')
  url.searchParams.delete('error_description')
  window.history.replaceState(null, '', url)
  return { code, message: redirectErrorMessage(code, readLastUsedMethod()) }
}

/** The codes of a provider sign-in that lost its state: what happens when it began on another address. */
const LOST_STATE = new Set(['state_mismatch', 'state_not_found', 'invalid_callback_request'])
export const lostSignInState = (code: string | undefined) => Boolean(code && LOST_STATE.has(code))

/**
 * The address provider sign-ins must start from, when this page is open at another one (a local
 * name while PUBLIC_URL is a tunnel): the provider would send the browser back to the other
 * address, where this sign-in's state cookie does not exist. null when this is the right address.
 */
export function providerSignInElsewhere(methods: Pick<AuthMethods, 'signInOrigin'>, here = window.location.origin) {
  const origin = methods.signInOrigin
  if (!origin || origin === here) return null
  const { host } = new URL(origin)
  // The same page there (Admin stays Admin); outside a browser just the address.
  const page = typeof window === 'undefined' ? '/' : window.location.pathname + window.location.hash
  return { origin, host, href: origin + page }
}

/** What the sign-in page says when a provider sign-in has to start at `host`. */
export const providerElsewhereMessage = (host: string) =>
  i18n().t('auth.redirect.elsewhere', { host, brand: brandName() })
