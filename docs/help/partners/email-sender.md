---
title: Email sender
description: Send your clients' emails from an address on your own domain, and get their replies at your confirmed support email.
topic: partner-brand
order: 3
app: partner/email
updated: 2026-12-05
---

By default, emails come from the service's address with your name. With your own sender, they come from your domain, for example `notify@mail.yourcompany.com`.

**Email sender** shows in Partner settings only where the server can verify partner domains. Only the partner's owner can change it. Your team sees it read-only.

## Before you start

- Your brand must be approved. See [Brand](brand.md).
- Your first invoice must be paid. See [Billing](partner-bill.md).
- You need access to the DNS settings of your domain.

## Add your sender address

1. Open [Partner settings › Email sender](app:partner/email).
2. Under **Send from**, enter one address on your domain, for example `notify@mail.yourcompany.com`. Use a subdomain such as `mail.yourcompany.com`: its records never touch the email you send and receive yourself.
3. Click **Continue**.
4. The page lists the DNS records to add: TXT, MX and TXT records for signing and bounces. Click **Copy name** and **Copy value** to copy each one.
5. Add each record at your DNS host, exactly as shown.
6. Back on the page, click **Check now**.

When the records are found, the page shows **Verified. Emails come from your address now.** The owner also gets an email.

To check it, click **Send a test email**. It goes to your own account's email address.

## Confirm your support email for replies

Replies to your clients' emails go to the **Support email** of your brand, but only after you confirm it.

1. Add a support email on the [Brand](brand.md) page, if you have none.
2. On the Email sender page, under **Replies**, click **Confirm…**.
3. Enter the 6-digit code we sent to your support email, and click **Confirm**.

The page shows **Replies go to \<address\>.** Until you confirm it, emails have no reply address. When you change the support email, confirm the new one again.

## What happens next

- We check a new address every 5 minutes in the first hour, then every 30 minutes, for 72 hours. Then the page says **We stopped checking.** Add the records and click **Check now**.
- An address that is never verified is removed 7 days after you added it. Add it again any time.
- We check a verified address once a day. If its records are not found two times in a row, emails come from the standard address again until they are back, and the owner gets an email.

## Remove your sender

1. Click **Remove…**.
2. Click **Remove sender**.

Emails to your clients come from the standard address with your name again.

## Good to know

- One sender address per partner account. To change it, remove the old one first.
- The part before the @ may use letters, digits, `.`, `_` and `-`, at most 32 characters.
- Your own sender is used for your clients' emails. Billing emails for your partner bill never use it.
- Emails are never held back because of the sender: until it is verified, they go out from the standard address.
- **Check now** works up to 10 times in 10 minutes. **Send a test email** works up to 5 times an hour.
- **On a self-hosted server**, partner senders need Resend as the email provider, with a second key in **Domains API key (partners)**. See [Email](../developers/email.md).

## Related

- [Brand](brand.md)
- [Domain](domain.md)
- [Call emails](../call-emails.md)
