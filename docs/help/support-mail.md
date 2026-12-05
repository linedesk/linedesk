---
title: Support mail
description: Connect your Gmail or Outlook support mailbox, read only, so the assistant learns what customers ask most and answers the same way on the phone.
topic: after-call
order: 7
app: integrations/gmail
updated: 2026-12-05
---

Linedesk finds the most common requests in your support mailbox and how your team answers them. You choose which answers go into the assistant's business info. Only owners and admins can connect a mailbox.

Linedesk gets read-only access. It never sends, changes or deletes email.

## Connect a mailbox

1. Open [Integrations › Gmail](app:integrations/gmail) for Gmail or Google Workspace, or [Integrations › Outlook](app:integrations/outlook-mail) for Outlook or Microsoft 365.
2. Click **Connect Gmail** (or **Connect Microsoft 365**).
3. Sign in to the mailbox and allow access.
4. You come back to Linedesk. The mailbox shows under **Mailboxes**.

You can connect more than one mailbox, also from both providers. The first time a mailbox is connected, Linedesk starts reading the support mail of the last 12 months by itself.

## Review what your support mail shows

Under **What your support mail shows**, you see the analysis. It takes a few minutes. You can leave the page; the result stays.

1. When it is done, you see a list of topics. Each topic has **When a caller asks** and **The assistant answers**.
2. If you have more than one assistant, pick one under **Add to**.
3. Open a topic. Edit the text if needed.
4. Click **Add to business info**, or click **Drop** to leave the topic out.

Use **J** and **K** to move through the list. Click **Undo** on a topic to review it again. Added topics show in [Assistant › Business info](app:assistant/business).

To read the mail again, pick **How far back** (6 or 12 months) and click **Analyze again**. A new analysis replaces the topics. What you added stays in the business info.

## Privacy

Linedesk reads only support conversations: a customer wrote and the mailbox answered. Names, email addresses, phone numbers and street addresses are removed before the language model reads anything. Only the result is kept, never an email.

## Disconnect

Click **Disconnect** next to the mailbox, then click again. Linedesk's access is withdrawn. Nothing in the mailbox changes.

## Good to know

- If the provider no longer allows access, the mailbox shows that it needs connecting again. Click **Connect again**.
- You can run up to 3 analyses a day.
- Connecting the same mailbox again does not start a new analysis. Use **Analyze again**.
- On a self-hosted server, a server admin first sets up Google or Microsoft under [Server admin › Providers](app:admin/providers). Until then the page says it is not set up on this server.

## Related

- [Business info](business-info.md)
- [Integrations](integrations.md)
- [Connect your calendar](connect-calendar.md)
