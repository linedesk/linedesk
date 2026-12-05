---
title: Partner team
description: Invite the people who manage your client workspaces. Each one becomes an admin of every client workspace.
topic: partner-billing
order: 1
app: partner/team
updated: 2026-12-05
---

A partner team has exactly one owner and any number of admins. Everyone on the team is admin of every client workspace, also of ones you add later.

## Roles

- **Owner**: the person who created the partner account. Manages the team, the brand, the domain, the email sender, the AI keys and the partner bill. Invites the clients' owners, and hands clients over or deletes them.
- **Admin**: adds and opens client workspaces, and works in them as an admin. Can lower a client's usage limit. Sees the brand, domain, email sender and AI keys, but cannot change them.

## Invite an admin

Only the owner can invite, and only after you activate White-label Cloud.

1. Open [Partner settings › Team](app:partner/team).
2. Under **Invite an admin**, enter their email address.
3. Click **Send invitation**.

They get an email with **Join the partner team**. The list shows them as **Invited**, with the day the link stops working. The link works for 7 days.

## Join a partner team

1. Open the link in the invitation email.
2. Sign in with the address the invitation was sent to. A new address gets an account with an email code.
3. Click **Join the team**.

Clicked **Not now**, and you are in no workspace yet? Sign in to the app later. The invitation waits under **Partner team invitations**, with **Join**.

## Withdraw an invitation or remove someone

- To withdraw an open or expired invitation, click the trash icon on its row.
- To remove someone, click the trash icon on their row.

A removed person leaves every client workspace at once. Their API keys there stop working, and the invitations they sent there are canceled.

> **Note:** Removing someone does not undo what they set up in client workspaces, such as webhooks, call email recipients or connected calendars. Check those after you remove someone.

## Good to know

- The owner stays on the team and cannot be removed.
- Someone who owns one of your client workspaces cannot join your team.
- Your team members show in each client's **Workspace settings › Team** list with a badge that names your company. Their access is changed only here, never in the client workspace.
- If your partner account is suspended, your team has no access to client workspaces until it is approved again.
- Before you activate, the page says **Invitations go out once you activate White-label Cloud.**
- Invitations are limited per hour. When you send too many, the app asks you to try again later.

## Related

- [How White-label Cloud works](how-it-works.md)
- [Support your clients](support-clients.md)
- [Client workspaces](clients.md)
- [Sign-in and security](../sign-in-and-security.md)
