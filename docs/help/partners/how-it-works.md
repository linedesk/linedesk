---
title: How White-label Cloud works
description: Run Linedesk for your client businesses under your own name, logo and color, with one partner team and one partner bill.
topic: partner-start
order: 1
updated: 2026-12-20
---

White-label Cloud is for agencies, IT providers and resellers who run phone assistants for client businesses. Each client gets its own workspace. Your clients see your brand, and you pay one partner bill.

> **Note:** White-label Cloud on Linedesk Cloud, our hosted version, is not taking new partners at the moment. Existing partners keep working as described here. On your own server, the same partner features work: a server admin creates the partner account in **Server admin › Partners**. See [Install](../developers/install.md).

## The model

- **Partner account**: your company. It has a name, a team, a brand and a bill. It is not a workspace itself.
- **Partner team**: one owner and any number of admins. Everyone on the team is an admin of every client workspace. See [Team](team.md).
- **Client workspaces**: one per client business, with its own assistant, phone number, calls, contacts and team. A client workspace works like any other workspace. See [Clients](clients.md).
- **Partner bill**: a base fee plus one seat per client workspace, and the clients' call usage. You decide what you charge your clients. See [Billing](partner-bill.md).
- **Brand**: your product name, logo, color, support email, and terms and privacy links. See [Brand](brand.md).

You manage all of this in **Partner settings**. Open it from the navigation, below Settings, or from the workspace menu: **Partner: \<your company\>**.

## What your clients see

Once your brand is approved, your clients see the following. Emails, your own sign-in address and your own sender also need your first partner invoice paid.

Your clients see:

- Your product name, logo and color in the browser tab, on the home screen and in the app.
- Your name and color in the emails they and their callers get, for example call emails and invitations (once your account is approved and your first invoice is paid).
- Your terms and privacy links in the workspace menu. **Help › Email support** writes to your support email.
- No "Powered by" line, and no "Learn more" links to the Linedesk help center on settings pages.
- On their Billing page: only the minutes they used, never prices or amounts.

You can also give them your own sign-in address ([Domain](domain.md)) and your own email sender address ([Email sender](email-sender.md)).

The assistant never says a product name on calls. What it says comes from the client's own settings.

The client's people see your team in their **Workspace settings › Team** list, each with a badge that names your company. They cannot change the role of your team or remove single people from your team.

## What stays Linedesk's

- **Partner settings** itself, and its top bar, show the service's own name.
- Billing emails for the partner bill go to your owner with the service's brand.
- Sign-in codes asked for on the service's own address carry the service's brand. On your own address they carry yours.
- Passkeys, passwords, authenticator apps and personal keys are set up on the service's own address. On your address, those pages show a note with a link there.

## Who can do what

| | Partner owner | Partner admin | Client owner and admins |
| --- | --- | --- | --- |
| Open and change client workspaces | Yes | Yes | Their own workspace |
| Add client workspaces | Yes | Yes | No |
| Brand, domain, email sender, AI keys | Yes | See only | No |
| Invite partner admins | Yes | No | No |
| Invite the client's owner, hand a client over | Yes | No | No |
| Partner bill | Yes | No | No |
| Remove the partner from a workspace | No | No | The client's owner |

## Good to know

- Your team cannot make anyone an admin in a client workspace. The client's staff join as members. The client's own owner makes admins.
- The client's owner can remove your team at any time in **Workspace settings › Danger zone** with **Remove partner…**. The workspace then moves to its own bill.
- If a server admin suspends your partner account, your team loses access to every client workspace until it is approved again.

## Related

- [Activate White-label Cloud](activate.md)
- [Set up with an AI agent](setup-with-ai-agent.md)
- [Support your clients](support-clients.md)
- [Billing](partner-bill.md)
