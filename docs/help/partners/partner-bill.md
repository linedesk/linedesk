---
title: Partner billing
description: One partner bill for White-label Cloud: a base fee, a seat per client workspace, and your clients' call usage.
topic: partner-billing
order: 2
app: partner/billing
updated: 2026-12-20
---

Your clients do not pay the service. You decide what you charge them.

> **Note:** White-label Cloud on Linedesk Cloud, our hosted version, is not taking new partners at the moment. This page describes the bill of existing partners. On your own server, the server admin sets the prices or runs without billing. See [Bill your workspaces](../developers/bill-your-workspaces.md).

Only the partner's owner sees **Billing** in Partner settings.

## What you pay

- **Base fee**: White-label Cloud, monthly or yearly.
- **One seat per client workspace**, at the same price as a Linedesk Cloud workspace.
- **Usage**: the minutes your clients' calls use beyond what each workspace includes, at their call quality level.

Each client workspace includes a phone number, call minutes each month, and calls at the same time. The **Activate White-label Cloud** step shows the exact price, what each client workspace includes, and the tax. For current prices, see [linedesk.ai/partners](https://linedesk.ai/partners).

## How charges work

- **Activate**: Stripe Checkout charges the base fee and one seat per draft client workspace at once. There is no free trial.
- **A new client**: adds a seat. On a yearly plan, the seat is invoiced at once. On a monthly plan, it is prorated on the next invoice.
- **A removed client** (handed over or deleted): the seat drops. Seats are not refunded.

## Manage the bill

1. Open [Partner settings › Billing](app:partner/billing).
2. The **Plan** card shows the base fee a month, plus the seat price times your client workspaces.

On the same page you manage your card and invoices, buy minutes, set auto-recharge, and add calls at the same time for a client. It works like a workspace's Billing page. See [Plans and billing](../plans-and-billing.md).

## Track each client's usage

[Partner settings › Client workspaces](app:partner/clients) shows each client's cost, calls and minutes in the current period of your partner bill. To cap a client, set a monthly usage limit. See [Usage limits and call quality](usage-limits.md).

To cut usage fees, run calls on your own AI keys. See [AI keys](ai-keys.md).

## What your clients see

- On their Billing page: only the minutes they used, never amounts. The page says the workspace is on your plan.
- No prices anywhere in their workspace, also not on call quality.
- Spending cap emails of client workspaces go to your owner, not to the client.

## When the bill is not paid

When the partner plan is not running, Partner settings shows **The partner plan is not running.** You cannot add clients. If the plan is suspended because it was not paid, callers of your client workspaces hear that the business will call back, and calls are filed as missed. Pay the open invoice in **Billing** to answer calls again.

## Good to know

- A partner bill cannot be handed over to someone else.
- A client workspace leaves the partner bill only when it is handed over to its owner, or its owner removes your partner. It then moves to its own bill, and its owner adds a card before calls are answered again.
- If you cancel, your client workspaces' numbers are kept for 30 days, so they can be moved to another carrier. Their calls stay readable and exportable for 90 days.
- Billing is not available in the iPhone and Android apps.
- **On a self-hosted server**, the server admin sets the prices in **Server admin › Billing**, or runs without billing. See [Bill your workspaces](../developers/bill-your-workspaces.md).

## Related

- [Activate White-label Cloud](activate.md)
- [Usage limits and call quality](usage-limits.md)
- [AI keys](ai-keys.md)
- [Plans and billing](../plans-and-billing.md)
