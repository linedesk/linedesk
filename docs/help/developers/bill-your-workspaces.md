---
title: Bill your own workspaces
description: Charge the businesses on your self-hosted server through your own Stripe account, at your prices and under your product name.
topic: dev-run
order: 7
app: admin/billing
updated: 2026-12-05
---

Your server can charge the businesses on it through your own Stripe account, at your prices and under your product name. Billing is off until you turn it on. Start in a Stripe sandbox.

## 1. Create a restricted key

In Stripe, create a restricted key with these permissions:

- **Write:** Customers, Checkout Sessions, Subscriptions, Invoices, Invoice Items, Credit Notes, Refunds, Billing Portal Sessions, Products, Prices, and the Customer portal (billing portal configurations).
- **Read:** PaymentMethods, SetupIntents, Charges, Disputes, Radar Early Fraud Warnings, Events, Tax settings.

Store it under [Server admin › Providers › Billing](app:admin/providers/billing) › **Stripe**, in **Secret key**. The provider test checks the write permissions without writing anything and warns when one is missing.

Live keys (`sk_live_…`, `rk_live_…`) are accepted only with `BILLING_LIVE_KEYS=1` in the server's `.env`.

## 2. Run the bootstrap script once

Use a separate key that may write the customer portal and webhook endpoints, not the restricted key above. Read it into the environment of this one command, so it is not in the shell history. Run it in a checkout of the code where `pnpm install` has run:

```sh
read -rs STRIPE_SECRET_KEY && export STRIPE_SECRET_KEY
pnpm --filter @linedesk/billing bootstrap --sandbox \
  --webhook-url https://<host>/v1/billing/stripe/webhook --return-url https://<host>/settings/billing \
  --terms-url https://<site>/terms --privacy-url https://<site>/privacy
```

It sets the tax default, the customer portal, card-only Checkout and the webhook endpoint. It makes no products or prices.

- For a live account, use `--live --i-know` instead of `--sandbox`.
- `--dry-run` only lists the changes.
- Run it once more: it must say "nothing to change".

If it created the webhook endpoint, paste the secret from `packages/billing/stripe-webhook-secret.<mode>.txt` into **Webhook signing secret** under Server admin › Providers › Billing › Stripe. Then delete the file: the script refuses to run while it exists.

## 3. Finish in the Stripe Dashboard

Set what the script cannot:

- the Terms of Service URL and Privacy Policy URL under **Settings › Business › Public details** (Checkout refuses every session without the terms URL);
- your branding, invoice settings and customer emails;
- Smart Retries (afterwards, leave subscriptions past due: Linedesk suspends and cancels by itself);
- Stripe Tax (head office address) and Radar rules.

## 4. Set your prices and name

1. Open [Server admin › Billing](app:admin/billing) › **Prices and rules**: plans, minutes, limits and the trial.
2. Set your product name in [Server admin › Branding](app:admin/branding).

When you save prices, Linedesk makes the matching products and prices in your Stripe account. If Stripe refuses (the key needs write on Products and Prices), every server admin gets an email at once.

## 5. Turn billing on

1. On [Server admin › Billing](app:admin/billing), under **Setup**, turn on **Bill workspaces through Stripe**.
2. Check it: run the provider test under Server admin › Providers › Billing › Stripe (it shows the account and the mode).
3. In the Stripe Dashboard, on the webhook endpoint's page, click **Send test event**. It must get 200.

Stripe events and how each was handled show under Server admin › Billing › **Stripe events**.

## Good to know

- Prices are in US dollars.
- A new price applies to new sign-ups. Running subscriptions keep theirs.
- Call prices, included minutes and limits apply to calls from the change on.
- Test keys charge nothing.
- More detail: [hosting.md, Bill your own workspaces](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#bill-your-own-workspaces).

## Related

- [Plans and billing](../plans-and-billing.md)
- [Settings reference](settings-reference.md)
- [Email](email.md)
