---
title: Integrations
description: See every app Linedesk connects to, by category, what each one does with your calls, and who can connect it.
topic: after-call
order: 3
app: integrations
updated: 2026-12-05
---

Integrations send your calls to the tools you already use, and let the assistant use them during a call.

## Find an integration

1. Open [Integrations](app:integrations).
2. Pick a category at the top, or press **/** and type a name.
3. Click a card. It opens its own page, or the place in the settings where it is set up.

On top, **Suggested for …** shows up to three integrations that fit your kind of business, for example Jobber for a plumber. Click **Change** to change your kind of business.

Each card shows its state: **Connected**, **Needs attention** (calls do not go through: open it to see why), **Coming soon**, or **Not on this server**.

## Categories

| Category | Integrations | What they do |
| --- | --- | --- |
| Automation | Zapier, Make, n8n, Webhooks | Send calls to thousands of apps, or to your own server. See [Zapier, Make and n8n](zapier-make-n8n.md) and [Webhooks](developers/webhooks.md). |
| Calendars and booking | Google Calendar, Microsoft Outlook, iCloud and CalDAV, Cal.com, Calendly | The assistant books appointments. These open [Assistant › Booking & calendar](app:assistant/booking). See [Connect your calendar](connect-calendar.md). |
| CRM and field service | HubSpot, Zoho CRM, Jobber | Log every call on the caller's contact or client. See [CRM apps](crm-apps.md). ServiceTitan is coming soon. |
| Online stores | Shopify | The assistant finds orders and products during the call. See [Shopify and Slack](shopify-and-slack.md). |
| Team chat | Slack, Microsoft Teams | Post every finished call to a channel. See [Shopify and Slack](shopify-and-slack.md) and [Microsoft Teams](microsoft-teams.md). |
| Email | Gmail, Outlook | Learn from your support mailbox, read only. See [Support mail](support-mail.md). |
| Developers and AI agents | API keys, REST API, MCP server | Connect your own programs and AI agents. See [Connect an AI agent](connect-ai-agent.md) and [REST API](developers/api.md). |

## Who can connect

Only owners and admins connect and disconnect integrations, create API keys and see Zapier and webhooks. Members can open the pages and see the state. Zapier and API keys show **Set up by admins** to members. See [Team and roles](team-and-roles.md).

## Good to know

- Integrations work for the whole workspace, not per person.
- Test calls and spam are never sent to a connected app.
- On a self-hosted server, some integrations need a server admin first. They are folded into one line at the end, **Not on this server**. Click **Show** to see them. A server admin adds the app's keys under [Server admin › Providers](app:admin/providers).

## Related

- [Zapier, Make and n8n](zapier-make-n8n.md)
- [CRM apps](crm-apps.md)
- [Shopify and Slack](shopify-and-slack.md)
- [Microsoft Teams](microsoft-teams.md)
- [Support mail](support-mail.md)
