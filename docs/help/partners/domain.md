---
title: Domain
description: Let your clients sign in at an address of yours, such as app.yourcompany.com, with two DNS records at your DNS host.
topic: partner-brand
order: 2
app: partner/domain
updated: 2026-12-05
---

The sign-in page, the links in emails and the app then carry your address as well as your brand.

**Domain** shows in Partner settings only where the server offers it. Only the partner's owner can change it. Your team sees it read-only.

## Before you start

- Your brand must be approved. See [Brand](brand.md).
- Your first invoice must be paid. See [Billing](partner-bill.md).
- You need access to the DNS settings of your domain.

Until then, the page says what is missing, for example **Your own address opens once your brand is approved.**

## Add your address

1. Open [Partner settings › Domain](app:partner/domain).
2. Under **Address**, enter a subdomain, for example `app.yourcompany.com`. Use a subdomain, not the bare domain: your own website and email stay as they are.
3. Click **Continue**.
4. The page lists the DNS records to add. Click **Copy name** and **Copy value** to copy each one.
5. At your DNS host, add each record:

| Type | Name | Value |
| --- | --- | --- |
| TXT | `_linedesk.app.yourcompany.com` | `linedesk-verify=<token>` |
| CNAME | `app.yourcompany.com` | the target the page shows |

6. Back on the page, click **Check now**.

Use exactly the name, value and target the page shows. The token is new each time you add an address.

Some DNS hosts add your domain to the name by themselves. Then enter only `_linedesk.app` and `app` as the names.

If your domain is on Cloudflare in another account, the page can ask for one more TXT record. Add it the same way.

## What happens next

The address goes through these states:

1. **Waiting for the records below.** We check every few minutes.
2. **Records found. Setting up the certificate**, usually a few minutes.
3. **Live.** Your clients sign in at your address now. The owner gets an email.

We check every 5 minutes in the first hour, then every 30 minutes, for 72 hours. Then the page says **We stopped checking.** Add the records and click **Check now** to start again.

## When the address stops working

We check every live address once a day. If the CNAME no longer points to us, or the address does not reach us, the page and an email tell you. Your clients then sign in at the standard address until it works again.

An address that does not work for 30 days is removed. You can add it again any time.

## Remove your address

1. Click **Remove…**.
2. Type the address and click **Remove address**.

Your clients sign in at the standard address again. Sign-ins at your address end.

## Good to know

- One address per partner account. To change it, remove the old one first.
- Refused: a bare domain, a public suffix (such as `co.uk`), the service's own domains, and an address someone else uses.
- **Check now** works up to 10 times in 10 minutes.
- On your address, people sign in with an email code. Passkeys, passwords and authenticator apps are set up on the service's own address; those pages link there.
- The partner area itself always opens on the service's own address.
- **On a self-hosted server**, a server admin first connects Cloudflare for SaaS in **Server admin › Providers › Partner domains**. See [Domain and HTTPS](../developers/domain-and-https.md).

## Related

- [Brand](brand.md)
- [Email sender](email-sender.md)
- [How White-label Cloud works](how-it-works.md)
