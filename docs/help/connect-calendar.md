---
title: Connect your calendar
description: Connect Google, Microsoft, iCloud or another CalDAV calendar, Cal.com or Calendly, choose the calendars your assistant books into, and disconnect.
topic: calls
order: 3
app: assistant/booking
updated: 2026-12-05
---

Appointment types and which calendar gets a booking are in [Booking and calendar](booking.md).

## Which services work

| Service | What you need |
| --- | --- |
| **Google** | Sign in with Google and allow access. |
| **Microsoft** | Sign in with Microsoft (Outlook, Microsoft 365) and allow access. |
| **iCloud / CalDAV** | iCloud, Fastmail, Nextcloud or another CalDAV server: your user name and an app-specific password. Another server also needs its address. |
| **Cal.com** | An API key from Cal.com (cloud only), or a sign-in if your server has the Cal.com app set up. |
| **Calendly** | A personal access token from Calendly, or a sign-in if your server has the Calendly app set up. |

Which services you see depends on your server. A server admin sets them up under [Server admin › Providers](app:admin/providers/calendar).

## Connect an account

1. Open [Assistant › Booking & calendar](app:assistant/booking).
2. With no account yet, click **Connect** next to your service, for example **Connect Google**. With accounts already, open **Show calendar accounts** at the bottom and click **Add account**.
3. Sign in, or enter the key. The page shows step by step where to make a key or app password.
4. In **Calendars of …**, tick the calendars Maya books into, and save.

The page says **Calendar connected**. The ticked calendars show under **Activated calendars**. To add more later, click **Choose calendars**.

## Which calendars are checked for busy times

Maya checks only the calendar she books into. She offers a time only when that calendar is free then, and no other Linedesk booking is in it.

- Events in calendars you did not tick do not block a time, even in the same account.
- Only calendars you can add events to are listed. A read-only calendar cannot be ticked.
- With Cal.com or Calendly, the tool decides the free times. Maya offers only the times its event type allows.

## Several assistants

A calendar account belongs to the workspace. Every assistant can use it, and each assistant ticks its own calendars. See [More than one assistant](more-assistants.md).

## Connect again

If access was withdrawn, the account shows **Access withdrawn: connect again**. Open **Show calendar accounts**, click **⋯** next to the account and choose **Connect again**.

## Disconnect

1. Open **Show calendar accounts**.
2. Click **⋯** next to the account and choose **Disconnect**.

Its calendars are taken off every assistant. Events already booked stay in your calendar.

Google access, and Cal.com or Calendly access by sign-in, is withdrawn at once. Otherwise the message says what to remove yourself:

- **Microsoft**: remove the app at account.microsoft.com, under Privacy, Apps and services.
- **iCloud / CalDAV**: delete the app-specific password you made for it (iCloud: account.apple.com, Sign-In and Security, App-Specific Passwords).
- **Cal.com** with a key: delete the API key under Settings, Developer, API keys.
- **Calendly** with a token: delete the token under Integrations, API and webhooks.

## Good to know

- Only owners and admins can connect or disconnect calendars.
- Maya books with your own calendars or with one Cal.com or Calendly account, not both.

## Related

- [Booking and calendar](booking.md)
- [More than one assistant](more-assistants.md)
- [Go-live checklist](go-live-checklist.md)
