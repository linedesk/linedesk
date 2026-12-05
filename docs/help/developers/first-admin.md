---
title: First admin and next steps
description: Create the first admin with the setup code, add your passkey, connect the providers a call needs, and add workspaces and people.
topic: dev-install
order: 10
app: admin/overview
updated: 2026-12-05
---

A new install has no accounts. The first person who enters the setup code becomes its server admin. From there you connect the providers and add the businesses that use it.

## Create the first admin

1. Open the install's address (`PUBLIC_URL`).
2. On **Set up Linedesk**, enter the **Setup code** from the install. The **?** in the field shows where to find it.
3. Enter **Your name**, your email and a password of at least 12 characters.
4. Click **Create admin account**.
5. Add a passkey when the app asks. Server admin needs it, so only you can change the server. Your workspaces work without it.

Lost the setup code? See [Get the setup code again](install.md#get-the-setup-code-again).

Lost your passkey? Run this in `/opt/linedesk`. It removes the passkey and prints a code for a new one:

```sh
docker compose exec api node apps/api/src/user-passkeys.ts --remove --email <your email>
```

## Check "Ready for calls"

Open [Server admin › Overview](app:admin/overview). It starts with **Ready for calls**: each part a first answered call needs, with its status.

| Part | What to connect | Article |
| --- | --- | --- |
| Email | An SMTP service, Resend, Postmark, SendGrid, Brevo, Mailgun, Amazon SES or Gmail | [Email](email.md) |
| Phone carrier | Telnyx or Twilio | [Phone carrier](phone-carrier.md) |
| Answering calls | Speech to text, a language model and a voice, or one realtime model | [Speech, AI model and voice](speech-ai-voice.md) |
| Call audio | LiveKit and its SIP bridge, set in `.env` (the one-command install does it), or a LiveKit Cloud project under Server admin › Providers › Call audio | [Firewall and alerts](firewall.md) |

Each part links to [Server admin › Providers](app:admin/providers), where every provider has its steps, a rough cost and a connection test. Keys are stored encrypted.

The same check in the terminal, in `/opt/linedesk`: `scripts/setup.sh --check`.

You can also let an AI agent connect the providers with you. See [Set up with an AI agent](../setup-with-ai-agent.md).

Optional next: [sign-in with Google, Microsoft, GitHub or your own OIDC](sign-in-providers.md), [where recordings go](recordings-storage.md), and [your own domain](domain-and-https.md).

## Add workspaces and people

A workspace is one business, with its own assistant, numbers and calls. Only server admins create workspaces.

- **New workspace:** [Server admin › Workspaces](app:admin/workspaces), **New workspace**. Enter the **Business name** and its country, and pick the **Owner**: **Me**, or **Someone else** by email. An existing account with a confirmed address becomes the owner at once; anyone else gets an email and becomes the owner once they confirm their address.
- **Add someone:** [Server admin › Users](app:admin/users), **Add user**, with a **Role** in a workspace, or as server admin. Workspace owners and admins can also invite their team themselves. See [Team and roles](../team-and-roles.md).

From the server, in `/opt/linedesk`, for scripts:

```sh
docker compose exec api node apps/api/src/workspace-create.ts --name "Brightwater Plumbing & Heating" --owner mike@example.com --owner-name "Mike Brennan"
```

It does what **New workspace** does, as the only server admin. With several server admins, add `--as <your email>`. It is safe to run again.

Another server admin:

```sh
docker compose exec api node apps/api/src/user-create.ts --email <email> --name "<name>" --admin
```

The new admin gets an email with how to sign in, and the command prints a one-time code for their first passkey. Connect email first. `workspace-create.ts` also needs email, unless the owner's account is already confirmed.

## No open sign-up

Strangers who reach the address cannot create accounts or workspaces. People get in only through an invitation or a server admin. Self-serve sign-up, where businesses sign up and pay on their own, is off until you turn it on; it needs billing through Stripe. See [Bill your own workspaces](bill-your-workspaces.md).

## Good to know

- The API applies database migrations on every start; there is nothing to run by hand.
- Before real calls, read [Your responsibilities](responsibilities.md): recording notices, AI disclosure, callers' data and emergencies.

## Related

- [Install with one command](install.md)
- [Phone carrier](phone-carrier.md)
- [Speech, AI model and voice](speech-ai-voice.md)
- [Email](email.md)
- [Troubleshooting](troubleshooting.md)
