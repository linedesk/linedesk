---
title: Mobile and desktop apps
description: Use Linedesk in the apps for iPhone, Android, Mac and Windows: sign-in, notifications, links from emails, and what the phone apps leave out.
topic: workspace
order: 5
updated: 2026-12-20
---

The mobile apps (iPhone, Android) and desktop apps (Mac, Windows) open the same Linedesk as the browser, with every feature and update. Use them to get notified about calls and open your [inbox](app:calls) in one tap.

## Get the apps

- **iPhone:** [Linedesk: AI Receptionist](https://apps.apple.com/app/linedesk-ai-receptionist/id6840383626) on the App Store.
- **Public beta of the new native apps:** on iPhone, [join with TestFlight](https://testflight.apple.com/join/8pxzfUsa) (install the TestFlight app first). On Android, [join the test on Google Play](https://play.google.com/apps/testing/ai.linedesk.app), then install Linedesk from Google Play. The beta replaces the Linedesk app on your phone; sign in again after you install it. Send feedback to [support@linedesk.ai](mailto:support@linedesk.ai).

## Sign in

Sign in as on the web: with an email code, a passkey or a password. When you pick Google, Microsoft, Apple, GitHub or single sign-on, the app opens your system's browser. Sign in there, then confirm. The browser hands you back to the app. In the desktop app, the browser then shows a page that tells you to go back to the app. See [Sign-in and security](sign-in-and-security.md).

## Notifications

**Mobile app**: turn on **Notifications on this device** under [User settings › Profile](app:account/profile) and allow them when the phone asks. You get a push for each call, also when the app is closed. Urgent calls come first. On Android, urgent calls use the **Calls** channel and show on the lock screen only that a notification came.

**Desktop app**: you get a notification for each call while the app runs, also with its window closed (Dock on Mac, tray on Windows). An urgent call shows as soon as the assistant flags it, and other calls when they end. Nothing comes while the app is not running. **Open at login** under [User settings › Profile](app:account/profile) starts the app when you sign in to your computer; it is on from the first start.

Notifications can include one line about what the call was about. Turn that on under **Include what the call was about**. See [Notifications](notifications.md).

> **Note:** Push notifications on a phone go through Apple or Google, who can read them: the caller's name or number, and the call line if you turned it on.

## Open links from emails in the app

On a phone, links in call emails open the mobile app.

On a Mac or Windows PC, turn on **Open links in the desktop app** under [User settings › Profile](app:account/profile) in your browser. Links from emails then open in the desktop app instead of that browser. The setting is kept per browser.

## What the phone apps leave out

The app stores do not allow buying inside these apps. The iPhone and Android apps have no **Billing** section, no plan step, and no extra phone numbers that cost money. Where a step would be, the app says **Not available in the app.** Do these in a browser or the desktop app. The desktop app can buy as on the web.

## Good to know

- On a self-hosted server, use the native apps from the public beta: on the sign-in screen, choose your server (iPhone: **Server** › **Self-hosted**; Android: **Use another server**) and enter its https address. The App Store app and the desktop apps open Linedesk Cloud; for your own server, build them for it, with its own app IDs and signing. See [docs/apps.md](https://github.com/linedesk/linedesk/blob/main/docs/apps.md).
- Delete your account from the app the same way as on the web: **Delete account…** under [User settings › Profile](app:account/profile) opens the Danger zone. See [Leave or delete a workspace](leave-or-delete-workspace.md).
- In a browser on iPhone or iPad, add Linedesk to your Home Screen first (Share, **Add to Home Screen**) and open it from there to get notifications.

## Related

- [Notifications](notifications.md)
- [Sign-in and security](sign-in-and-security.md)
- [Plans and billing](plans-and-billing.md)
- [The inbox](inbox.md)
