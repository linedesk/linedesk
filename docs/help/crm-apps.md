---
title: CRM apps
description: Connect HubSpot, Zoho CRM or Jobber so every phone call is logged on the right contact or client, and new callers are added.
topic: after-call
order: 5
app: integrations/hubspot
updated: 2026-12-05
---

Only owners and admins can connect a CRM.

## Connect

1. Open [Integrations](app:integrations) and click [HubSpot](app:integrations/hubspot), [Zoho CRM](app:integrations/zoho) or [Jobber](app:integrations/jobber).
2. Click **Connect HubSpot** (or **Connect Zoho CRM**, **Connect Jobber**).
3. Sign in to the app and allow access.
4. You come back to Linedesk. The page says the app is connected and shows the account.

The next finished phone call shows under **Recent calls**, with its state: **Sent**, **Sending**, **Skipped** or **Failed**.

## What Linedesk writes

After each phone call, Linedesk finds the caller in the app by phone number, then by email. If nobody matches, it adds the caller.

| App | Caller | The call |
| --- | --- | --- |
| HubSpot | Contact | A call on the contact |
| Zoho CRM | Contact | A call in the Calls module, linked to the contact |
| Jobber | Client | A note on the client |

Each call carries the summary, the next steps and a link to the call in Linedesk.

Linedesk only fills fields that are empty in the app, such as the name, email or company. It never changes a value that is already there. Linedesk remembers which record belongs to which contact, so the next call goes to the same record.

## Choose what Linedesk does

While the app is connected, **What Linedesk does** has three switches. All are on at first. A change applies from the next call.

- **Log every call on the contact** (Jobber: **Add every call as a note on the client**): off, no calls are sent.
- **Add new callers as contacts** (Jobber: **as clients**): off, calls from callers who have no record are not sent.
- **Fill in empty contact details** (Jobber: **client details**): off, existing records are never changed.

## Disconnect

1. Open the app's page in [Integrations](app:integrations).
2. Click **Disconnect**, then click again to confirm.

Calls stop going to the app. Contacts, clients and calls already in the app stay. Disconnecting Jobber also removes Linedesk from the Jobber account.

## Good to know

- Only phone calls are sent. Test calls and spam are not.
- If the app refuses the access, or calls fail several times in a row, the card shows **Needs attention**. Open the page and click **Connect again**.
- No recording or transcript is sent to the app.
- Another CRM? Use [Zapier, Make or n8n](zapier-make-n8n.md).
- On a self-hosted server, a server admin first adds each app's keys under [Server admin › Providers](app:admin/providers/apps). Until then the page says the app is not set up on this server.

## Related

- [Integrations](integrations.md)
- [Zapier, Make and n8n](zapier-make-n8n.md)
- [Shopify and Slack](shopify-and-slack.md)
- [Contacts](contacts.md)
