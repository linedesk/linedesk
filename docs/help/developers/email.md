---
title: Email
description: Connect a mail service so your server can send sign-in codes, invitations and call emails, and check that they really arrive.
topic: dev-configure
order: 5
app: admin/providers/email
updated: 2026-12-05
---

Your server sends sign-in codes, invitations and call emails through a mail service you connect. Until one is connected, sign-in by email code is off; passwords and passkeys still work.

## Pick a service

| Service | What you paste | Rough cost |
| --- | --- | --- |
| **Resend** (recommended) | An API key | Free up to about 3,000 emails a month |
| SMTP | One SMTP URL (any mail server, Amazon SES) | Your mail service's price |
| Postmark | A server API token | A small free allowance, then per email |
| SendGrid | An API key with Mail Send access | Your SendGrid plan |
| Brevo | SMTP login and SMTP key | A free daily allowance, then your plan |
| Mailgun | SMTP user and password (and region) | Your Mailgun plan |
| Gmail | Address and an app password | Free; a few hundred emails a day at most |

Resend sends over HTTPS (port 443). Pick it when your server host blocks outgoing SMTP ports. Gmail suits only a small team.

## Connect Resend

1. Sign up at [resend.com](https://resend.com).
2. Open **Domains › Add Domain**. Add the DNS records it shows at your DNS provider and wait until it says **Verified**.
3. Open **API Keys › Create API Key**, permission **Sending access**, domain **All domains**. Copy the key.
4. In Linedesk, open [Server admin › Providers › Email](app:admin/providers/email) and click **Connect** on **Resend**.
5. Paste the key into **API key**. In **From**, enter an address on the verified domain, for example `Brightwater Plumbing <desk@brightwater.example>`.
6. Click **Save**. Linedesk tests the key. When it works, the dialog closes and Resend shows **Works**.

## Connect any mail server (SMTP)

1. Get the host, port, user and password of your mail server or service.
2. Write them as one URL:

   ```
   smtps://<user>:<password>@<host>:465
   ```

   For port 587, use `smtp://<user>:<password>@<host>:587`.
3. In [Server admin › Providers › Email](app:admin/providers/email), open **SMTP** (under **Show more** if it is hidden). Paste the URL into **SMTP URL** and enter a **From** address the server may send as.
4. Click **Save**.

For Amazon SES, pick the **Amazon SES** preset and use SES SMTP credentials, not your AWS access key.

## Check that mail arrives

In the provider's dialog, open **Try it** and click **Send me a test email**. A six-digit code goes to your own address. Enter it in the dialog. This confirms that emails arrive, not only that they are sent.

## Good to know

- **From** is optional. Empty: the service's default (Gmail: the Gmail address). The address must be one the service lets you send as, usually on a verified domain.
- Whoever controls email can sign in as anyone with an email code. So a change here needs your passkey, and every server admin gets an email about it.
- With several services set up, one sends: the one you picked with **Use for calls**, else the first one set up.
- `EMAIL_TO_LOG=true` in `.env` prints every email, sign-in codes included, to the API log instead of sending it. Use it only for local development: anyone who can read the log can sign in as anyone.
- Keys can also go into `.env` (`RESEND_API_KEY`, `SMTP_URL`, `EMAIL_FROM` and others). A value saved in the app wins.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#install).

## Related

- [First admin](first-admin.md)
- [Sign-in providers](sign-in-providers.md)
- [Call emails](../call-emails.md)
- [Settings reference](settings-reference.md)
