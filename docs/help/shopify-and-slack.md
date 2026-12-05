---
title: Shopify and Slack
description: Let the assistant look up orders and products in your Shopify store during calls, and post every finished call to a Slack channel.
topic: after-call
order: 6
app: integrations/shopify
updated: 2026-12-05
---

Connect Shopify when callers ask about their orders. Connect Slack when your team works in a Slack channel and should see each call there. Only owners and admins can connect them.

## Shopify

With Shopify connected, the assistant can, during the call:

- know the caller's last orders when they call from the number on their Shopify customer,
- find orders by order number, email, name or phone number, and tell the status, items, total and shipments,
- find your active products, with price, variants and stock,
- know your store's policies.

After the call, Linedesk adds a note with the summary and next steps to the caller's Shopify customer, and tags them "Linedesk".

### Connect Shopify

1. Open [Integrations › Shopify](app:integrations/shopify).
2. Follow what the page shows. It depends on how your server connects stores:
   - **Install from the Shopify App Store**: install the app in Shopify and pick your store. Then the app in your Shopify admin connects the store to this workspace.
   - **Request setup**: enter your store's address, like `brightwater.myshopify.com`. You get an email when the store is ready, usually within 30 minutes. Then click **Install in Shopify**. Shopify brings you back to finish.
   - **Connect Shopify**: sign in to Shopify and allow access.
3. The page shows the store as connected.

### Choose what the assistant may do

Looking up orders and products always works while Shopify is connected. The page shows the **Recommended setup**. Click **Edit setup** to change it:

- **What the assistant may do**: **Start a return**, **Change the shipping address**, **Cancel an order**. Address changes and cancellations work only for orders that have not shipped yet. The recommended setup allows returns and address changes, not cancellations.
- **Caller verification**: what a caller must confirm before a change, for example the **Name on the order** and the **ZIP code** (the recommended checks). Linedesk compares each answer with the order. The change only happens when all of them match.
- **After each call**: add the call as a note, fill in empty customer details, and add new callers as customers (off in the recommended setup).

## Slack

### Connect Slack

1. Open [Integrations › Slack](app:integrations/slack).
2. Click **Connect Slack**.
3. In Slack, pick the channel for your calls and click **Allow**.
4. The page shows the channel and your Slack workspace, for example "#calls in Brightwater".

After each phone call, Linedesk posts one message: the caller and number, the summary, the next steps, the time, and a button that opens the call. Urgent calls say so.

Under **What Linedesk does**, turn off **Also post calls that are not urgent** to post only urgent calls. Turn off **Post every call** to stop posting.

## Disconnect

Open the app's page and click **Disconnect**, then click again. Messages already posted in Slack, and customers and notes in Shopify, stay. Disconnecting Shopify also removes Linedesk from the store.

## Good to know

- Only phone calls are sent. Test calls and spam are not.
- If Slack refuses the post, for example because the channel was archived, the card shows **Needs attention**. Click **Connect again** and pick a channel.
- On a self-hosted server, a server admin first adds the app's keys under [Server admin › Providers](app:admin/providers/apps).

## Related

- [Integrations](integrations.md)
- [CRM apps](crm-apps.md)
- [Zapier, Make and n8n](zapier-make-n8n.md)
- [Business info](business-info.md)
