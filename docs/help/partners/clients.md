---
title: Client workspaces
description: Add a workspace for each client business, open it to set it up, invite the client's owner, and hand it over or delete it.
topic: partner-clients
order: 1
app: partner/clients
updated: 2026-12-05
---

Each client business gets its own workspace.

## Add a client

1. Open [Partner settings › Client workspaces](app:partner/clients).
2. Click **Add client**.
3. Enter the **Business name**, for example "Brightwater Plumbing & Heating".
4. Check the **Country** and **Time zone**. They start as your browser's.
5. Optional, for the partner's owner: enter the **Owner's email** to invite the client's owner at once.
6. Click **Add client**.

The page shows **\<name\> is ready**. Click **Set up the number** to give it a phone number, or **Invite owner**.

Before you activate White-label Cloud, a new client is a free draft. Its row shows a grey **Draft** badge and a **Set up** menu: **With an AI agent** or **By hand**. See [Activate White-label Cloud](activate.md).

## Open a client

Click **Open** on the client's row. The app switches to that workspace, as the workspace menu does. Set it up like any workspace: [Business info](../business-info.md), [Phone numbers](../phone-numbers.md), [Transfers](../transfers.md) and more.

To come back, open **Partner settings** in the navigation, or **Partner: \<your company\>** in the workspace menu.

## Read the list

Each row shows:

- The business name, its owner (or **No owner yet**), its number and its last call.
- This period's usage: cost, calls and minutes, against its usage limit. See [Usage limits and call quality](usage-limits.md).
- Badges for what needs a look, the worst first: **Plan not active**, **Workspace disabled**, **Limit reached**, **Near its limit**, **No number**, **Forwarding failed**, **Forwarding not checked**, **Call errors this week**.
- **Own keys** when the client runs on your AI keys. See [AI keys](ai-keys.md).
- **Also in it**: people in the workspace who are not on your team. Only the partner's owner sees this line.

The list shows counts and money only, never call content.

## Invite the client's owner

The client's owner is the client's own person, for example Mike Brennan. They become the workspace's owner. Only the partner's owner can invite them, and only after you activate.

1. On the client's row, open the **⋯** menu and click **Invite owner**.
2. Enter their **Email**.
3. Click **Send invitation**.

The row shows **Invited: \<email\>**. To resend or withdraw it, click **Owner's invitation…** in the same menu. It opens the client's **Workspace settings › Team** page.

> **Note:** The client's owner can remove your team from the workspace at any time. Never invite someone from your own team as a client's owner. The app refuses it.

## Hand a client over

When a client leaves you, the partner's owner can hand the workspace over to its owner.

1. On the client's row, open the **⋯** menu and click **Hand over**.
2. Pick the people your team invited who should also leave. Nobody is picked by default.
3. Type the workspace's name and click **Hand over**.

Your team loses access at once, and their API keys there stop working. Calls, contacts and settings stay with the workspace. It leaves your partner bill. Its owner adds their own card before calls are answered again.

## Delete a client

While a client has no owner yet (none, or only invited), the partner's owner can delete it: **⋯** › **Delete…**, type the name, and click **Delete workspace**.

> **Warning:** This deletes its calls, contacts, numbers and settings for good. People your team invited lose access. Their accounts are deleted if they are in no other workspace.

## Good to know

- Partner admins can add and open clients. Inviting owners, handing over and deleting are for the partner's owner.
- A new client adds a seat to your partner bill. A removed seat is not refunded. See [Billing](partner-bill.md).
- Hand over and delete wait while calls run in the workspace.
- If your partner bill is not running, you cannot add clients until it runs again.

## Related

- [Usage limits and call quality](usage-limits.md)
- [Support your clients](support-clients.md)
- [Team](team.md)
- [Set up with an AI agent](setup-with-ai-agent.md)
