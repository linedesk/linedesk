---
title: Plans and billing
description: See your plan and balance, buy minutes, set auto-recharge and its monthly cap, add calls at the same time, and get your invoices.
topic: workspace
order: 2
app: workspace/billing
updated: 2026-12-20
---

[Workspace settings › Billing](app:workspace/billing) shows what you pay and what you used. Your plan includes call minutes each month. Calls beyond them and extra phone numbers are paid from your balance.

The Billing page is there on Linedesk Cloud and on self-hosted servers that bill their workspaces. On a self-hosted server, the server admin sets the prices. See [Bill your workspaces](developers/bill-your-workspaces.md).

> **Note:** Linedesk Cloud, our hosted version, is not taking new customers at the moment. Existing Cloud workspaces keep their plan, balance and invoices as described here. To start with Linedesk, install it on your own server: see [Install](developers/install.md).

## Plan

The **Plan** card shows the price, what is included, and the state: **Free trial** with the days left, **Active**, **Ends** with a date, **Payment failed** or **Paused**.

- During the free trial you can switch between monthly and yearly. Nothing is charged until the trial ends.
- **Card and invoices** opens the Stripe portal. Update your card, billing address or tax ID there.
- **Cancel plan** (in the trial: **Cancel trial**) ends the plan at the end of the period. Nothing more is charged. Until then, **Keep my plan** undoes it.

## Balance

1. Click **Buy minutes**.
2. Pick an amount, or **Other** for any whole amount from $5 to $500.
3. Click **Pay** and confirm it is you. Your saved card is charged. To pay with a different card, click **Use another card**.

Tax is added where it applies.

## Auto-recharge

Turn on **Recharge automatically** so calls keep being answered. Choose how much to **Charge** and **When the balance falls below**. Your card is charged each time the balance drops under that amount.

**Monthly recharge cap** limits what auto-recharge charges in a calendar month. Click **Change** to set it; the dialog shows the highest cap you can set, and for more you write to support. Raising it asks you to confirm it is you. When the cap is reached, auto-recharge stops for the month.

If a recharge fails, click **Try again** (up to 3 tries in 24 hours) or **Update card**.

## Usage this period

**Usage this period** shows the included minutes used and the paid minutes per call quality level (Standard, Premium, Ultra).

## Invoices

**Invoices** lists the latest ones. Click **View**, or **Pay** for an open one. Older ones are in **Card and invoices**.

## Calls at the same time

Each workspace answers a number of calls at the same time. When all lines are busy, the next caller hears that you will call back, and the call shows in your inbox as missed. To add lines, open **Calls at the same time** at the bottom of the page and pick a number. You pay for the rest of the period now, prorated. You can add lines once your plan is paid, after the trial.

## Good to know

- When the balance runs out and auto-recharge is off or at its cap, new callers hear that you will call back. A banner at the top of the app warns you first.
- Only the person who pays the bill sees the full page: the owner or an admin when the bill pays for this workspace alone. Other owners and admins see this workspace's usage. Members do not see Billing.
- Billing is not in the iPhone and Android apps. Use a browser or the desktop app. See [Mobile and desktop apps](mobile-and-desktop-apps.md).
- If your workspace is on a partner's plan, the partner handles billing. You see the minutes your workspace used.
- After a plan ends, your numbers are kept for 30 days and you can read and export your calls for 90 days.
- On a self-hosted server with billing off, there is no Billing page and calls are not charged.

## Related

- [Getting a phone number](phone-numbers.md)
- [Recordings and call export](recordings-and-export.md)
- [Leave or delete a workspace](leave-or-delete-workspace.md)
- [Bill your workspaces](developers/bill-your-workspaces.md)
