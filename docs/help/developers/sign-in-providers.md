---
title: Sign-in providers
description: Let people sign in with Google, Microsoft, GitHub, Apple or your own single sign-on, and let businesses connect Google and Microsoft calendars.
topic: dev-configure
order: 6
app: admin/providers/sign-in
updated: 2026-12-05
---

Password and passkey sign-in work from the start, and sign-in by email code once [email](email.md) is connected. You can add sign-in with Google, Microsoft, GitHub, Apple or your own OpenID Connect (OIDC) provider. The Google and Microsoft apps also let businesses connect their calendars for booking.

## Connect a provider

1. Open [Server admin › Providers › Sign-in](app:admin/providers/sign-in) and click **Connect** on the provider.
2. The dialog shows **Redirect URIs**. Copy them: they are built from your server's address.
3. Create the OAuth app at the provider with these redirect URIs (steps below).
4. Paste the client ID and client secret into the dialog and click **Save**.
5. Linedesk restarts in the background to apply it (a few seconds). The sign-in page then shows the new button.

## Google

1. In [Google Cloud](https://console.cloud.google.com/apis/credentials), create a project and set up the OAuth consent screen.
2. Open **Credentials › Create credentials › OAuth client ID**, type **Web application**, and add both redirect URIs from the dialog:

   ```
   https://<your server>/api/auth/callback/google
   https://<your server>/v1/calendar/callback/google
   ```

3. For calendars, add these scopes to the consent screen: `calendar.events`, `calendar.freebusy` and `calendar.calendarlist.readonly`.
4. Paste the **Client ID** and **Client secret**.

Sign-in asks for `openid`, `email` and `profile` only.

## Microsoft

1. In [Microsoft Entra](https://entra.microsoft.com/), open **App registrations › New registration**, platform **Web**, with the three redirect URIs from the dialog (sign-in, calendar, mail).
2. Under **API permissions**, add the delegated permissions `Calendars.ReadWrite`, `Mail.Read` (support mailboxes), `offline_access` and `User.Read`.
3. For work accounts, add the optional ID-token claims `xms_edov` and `email` (**Token configuration**). Without them, only personal Microsoft accounts sign in.
4. Under **Certificates & secrets**, create a **New client secret**.
5. Paste the **Application (client) ID** and the **Client secret**. **Tenant** is optional: empty means `common`; a tenant ID limits sign-in to one organization.

## GitHub

1. In GitHub, open **Settings › Developer settings › OAuth Apps › New OAuth App**, with the callback URL `https://<your server>/api/auth/callback/github`.
2. Generate a client secret.
3. Paste the **Client ID** and **Client secret**.

Only the account's primary email, and only when GitHub verified it, signs anyone in.

## Your own single sign-on (OIDC)

Works with Okta, Microsoft Entra, Keycloak, Authentik or any OpenID Connect provider.

1. In your identity provider, create an OpenID Connect web app with the redirect URI `https://<your server>/api/auth/oauth2/callback/oidc`.
2. Copy its discovery URL, client ID and client secret.
3. Paste them into **Discovery URL**, **Client ID** and **Client secret**. **Button label** is optional (default: "Single sign-on").
4. If your provider sends no `email_verified` claim, list the email domains it owns under **Trusted email domains** (comma-separated).

## Apple

Sign in with Apple needs a membership in the Apple Developer Program. The dialog lists the steps: a Services ID with your domain and the return URL, a key (`.p8` file), your team ID and the key ID.

## Calendars

Each business connects its own calendar in the app. Google and Microsoft calendars use the sign-in apps above, so you set them up once. [Server admin › Providers › Calendar](app:admin/providers/calendar) shows the same apps, plus optional OAuth apps for one-click Calendly and Cal.com. iCloud and other CalDAV calendars need no app; without an app, Calendly and Cal.com connect with a key. See [Connect your calendar](../connect-calendar.md).

## Good to know

- There is no open sign-up. A provider sign-in works only for an email address that already has an account or a pending invitation. See [First admin](first-admin.md).
- The email address is the account: a sign-in lands in the account with the same email, and only when the provider proves the address.
- Whoever controls sign-in can sign in as anyone. So a change here needs your passkey, and every server admin gets an email about it.
- After you change the server's address, add the new redirect URIs at every provider. See [Domain and HTTPS](domain-and-https.md).
- `AUTH_PASSWORD_ENABLED=false` in `.env` turns password sign-in off once single sign-on or email codes work.
- Keys can also go into `.env` (`GOOGLE_CLIENT_ID`, `MICROSOFT_CLIENT_ID`, `GITHUB_CLIENT_ID`, `OIDC_DISCOVERY_URL` and the others). A value saved in the app wins.
- Deep reference: [architecture.md](https://github.com/linedesk/linedesk/blob/main/docs/architecture.md) (sign-in providers and passkeys).

## Related

- [Email](email.md)
- [Sign-in and security](../sign-in-and-security.md)
- [Connect your calendar](../connect-calendar.md)
- [Domain and HTTPS](domain-and-https.md)
