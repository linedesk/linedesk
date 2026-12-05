---
title: Zapier, Make and n8n
description: Send every call to thousands of apps with Zapier, or to a Make scenario or n8n workflow through the assistant's webhook.
topic: after-call
order: 4
app: integrations/zapier
updated: 2026-12-05
---

Use an automation tool when the app you want is not in [Integrations](app:integrations), for example to add each call to a Google Sheet. Zapier has its own Linedesk app. Make and n8n get calls through the assistant's webhook. Only owners and admins can set these up.

## Zapier

1. Open [Integrations › Zapier](app:integrations/zapier).
2. Under **Connect Zapier**, click **Create key** for step 1. Copy the key: it shows only once.
3. Click **Linedesk on Zapier** to open the app on Zapier.
4. In a Zap, connect a Linedesk account. Paste the **Linedesk address** shown on the page and the key from step 2.
5. Pick a trigger or an action, then turn the Zap on.

Triggers:

- **Call Started**: an answered call, a few seconds in.
- **During-Call Lookup**: each time the assistant asks your during-call webhook something, with the answer.
- **Call Finished**: about 20 seconds after the call, with the caller, summary, next steps, bookings, transcript and a link to the call.

Actions and searches can change calls, contacts and bookings, and find a contact, a call, team members or free slots. **Run Any Action** reaches every action of the Linedesk API.

Each Zap that starts on a Linedesk trigger shows in the list on the page, with the key it uses. Click **Remove** twice to stop it. Revoking the key removes all of its Zaps.

## Make

1. In Make, create a scenario. As the first module, add **Webhooks › Custom webhook**, click **Add** and copy the address Make shows.
2. In Linedesk, open [Assistant › Advanced › Webhooks](app:assistant/advanced/webhook) and click **Add webhook**.
3. Paste the address as the **URL**. Under **Send**, tick **After the call**. Click **Add**.
4. Copy the **Signing secret** if you want to check requests later. It shows only once.
5. In Make, click **Run once**. In Linedesk, open the webhook's menu and click **Test: after the call**. Make now knows the fields.
6. Add the modules that use the call, then turn the scenario on.

## n8n

1. In n8n, create a workflow. Add a **Webhook** trigger node with the HTTP method **POST**.
2. Copy its **Production URL**.
3. In Linedesk, add it as a webhook in [Assistant › Advanced › Webhooks](app:assistant/advanced/webhook) with **After the call** ticked, as in Make steps 2 to 4.
4. Activate the workflow, then send **Test: after the call** from the webhook's menu.

## What the webhook sends

After each call, the webhook gets one JSON request with, among others: `title`, `summary`, `next_steps`, `from_number`, `caller`, `bookings`, `transcript_text`, `call_url` and `recording_url`. The recording link works for 24 hours. All fields: [Webhooks](developers/webhooks.md).

## Good to know

- Test calls and spam send nothing to Zapier or to the webhook after the call.
- Each assistant has one webhook. If you have more than one assistant, add the address to each.
- The webhook needs a public `https` address. A self-hosted n8n must be reachable from the internet on port 443 or 8443.
- A failed request after the call is tried again for about an hour. After 5 failures in a row, the webhook switches off. Open its menu and click **Log** to see why.
- On a self-hosted server, Zapier needs the server on a public `https` address, and a server admin sets the link to the Zapier app under **Server admin › Features**. The page says when either is missing.

## Related

- [Integrations](integrations.md)
- [Call emails and summaries](call-emails.md)
- [Webhooks](developers/webhooks.md)
- [REST API](developers/api.md)
