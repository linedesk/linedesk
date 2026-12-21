---
title: Microsoft Teams
description: Post every finished phone call to a Microsoft Teams channel with a Workflows webhook URL.
topic: after-call
order: 7
app: integrations/teams
updated: 2026-12-06
---

Connect Microsoft Teams when your team works in a Teams channel and should see each finished call there. Only owners and admins can connect or disconnect it.

## Create a webhook URL in Microsoft Teams

1. Open Microsoft Teams and go to the channel where calls should be posted.
2. Click **More options** (**•••**) next to the channel name and select **Workflows**.
3. Pick **Post to a channel when a webhook request is received**.
4. Confirm the team and channel, then click **Add workflow**.
5. Copy the generated webhook URL.

## Connect Microsoft Teams

1. Open [Integrations › Microsoft Teams](app:integrations/teams).
2. Paste the URL into **Webhook URL**.
3. Click **Connect Microsoft Teams**.
4. The page shows Microsoft Teams as **Connected**.

After each phone call, Linedesk posts an Adaptive Card with the call title, caller name and number, duration, summary, next steps, time, and a button to open the call in Linedesk. Urgent calls show an **Urgent** label.

Under **What Linedesk does**, turn off **Also post calls that are not urgent** to post only urgent calls. Turn off **Post every call** to stop posting.

## Disconnect

Open [Integrations › Microsoft Teams](app:integrations/teams), click **Disconnect**, and click again to confirm. Messages already posted in Teams stay.

## Good to know

- Only phone calls are sent. Test calls and spam are not.
- Linedesk accepts only `https://` webhook URLs from official Microsoft hosts (`*.powerplatform.com`, `*.logic.azure.com`, or `*.webhook.office.com`).
- No server-level app keys are needed, including on self-hosted servers.
- If Teams rejects a post because the workflow was turned off or deleted, the card shows **Needs attention**. Create a new workflow URL in Teams and reconnect.

## Related

- [Integrations](integrations.md)
- [Shopify and Slack](shopify-and-slack.md)
- [CRM apps](crm-apps.md)
- [Zapier, Make and n8n](zapier-make-n8n.md)
