---
title: Team and roles
description: Invite people to your workspace, choose what each person may do as Owner, Admin or Member, and change or remove access.
topic: workspace
order: 1
app: workspace/team
updated: 2026-12-05
---

Add the people who work your calls to the workspace. Each person has one role that decides what they can see and change.

## Roles

| | Owner | Admin | Member |
| --- | --- | --- | --- |
| Calls, contacts, reminders, calendar | Yes | Yes | Yes |
| Change settings (assistant, numbers, integrations) | Yes | Yes | No |
| Invite, remove people, change roles | Yes | Yes | No |
| Export calls, delete calls permanently, make outbound calls | Yes | Yes | No |
| Billing | Yes | Yes | No |
| Hand the workspace over, delete it | Yes | No | No |

A workspace has exactly one owner. Members see the team list but cannot change it.

## Invite someone

1. Open [Workspace settings › Team](app:workspace/team/invite).
2. Under the members, enter the person's email address.
3. Pick **Admin** or **Member**. New invitations start as **Member**.
4. Click **Invite**.

The person gets an email. The link works for 7 days. They sign in or create an account with the invited address (a code by email proves it is theirs), then join. If they already have an account, they can also join from the workspace menu at the top of the navigation.

Pending invitations show under **Invitations**, with the days left. In the row's **⋯** menu:

- **Resend** sends the email again. The link then works for another 7 days. An expired invitation shows **Expired**: resend it to renew the link.
- **Revoke** stops the link. Click **Revoke invitation** a second time to confirm.

## Change a role

Owners and admins pick a new role in the menu next to a person: **Admin** or **Member**. You cannot change your own role or the owner's.

To hand the workspace over, the owner picks **Owner** for someone and confirms with **Make owner**. That person becomes the owner and you become an admin. The new owner must have confirmed their email address.

## Edit a teammate

Owners and admins can click **Edit** in a person's **⋯** menu to change their name, picture and notifications in this workspace. Their email, password, passkeys and sessions stay with them. Only an owner can edit the owner. If the person is also in another workspace, only they can change their name and picture.

## Remove someone

1. In the person's **⋯** menu, click **Remove** followed by their name.
2. Confirm with **Remove**.

They lose access at once. Invitations they sent and that are still pending are canceled. Their account stays: without a workspace, they wait for an invitation. Only the owner also gets a box to delete their account when this is their only workspace. They get an email, and this needs a sign-in from the last 10 minutes.

To leave a workspace yourself, see [Leave or delete a workspace](leave-or-delete-workspace.md).

## Good to know

- You can invite people only after you confirm your own email address.
- Invitations are limited per hour. If you see "too many invitations", try again later.
- On a self-hosted server, invitations need email. Without it, a server admin connects it under [Server admin › Providers › Email](app:admin/providers/email).
- People with a partner badge are on the team of your workspace's partner. The partner manages their access, so you cannot change their role or remove them here.

## Related

- [Assign calls](assign-calls.md)
- [Notifications](notifications.md)
- [Sign-in and security](sign-in-and-security.md)
- [Leave or delete a workspace](leave-or-delete-workspace.md)
