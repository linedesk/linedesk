---
title: Sign-in and security
description: Sign in with an email code, a passkey, a password or a sign-in provider, see your signed-in devices, and get back in when you lose access.
topic: workspace
order: 4
app: account/security
updated: 2026-12-05
---

Linedesk has no password you must remember. You sign in with a code sent to your email, and you can add a passkey to sign in with your fingerprint, face or screen lock. Manage both under [User settings › Sign-in & security](app:account/security).

## Ways to sign in

- **Email code**: enter your email and click **Send code**. Enter the 6-digit code from the email. It expires in 10 minutes.
- **Passkey**: click **Sign in with passkey** and confirm on your device. Where you have one, it is offered first, with **Use an email code instead** below it.
- **Sign-in provider**: **Continue with** Google, Microsoft, GitHub or your company's single sign-on, when your server offers them.
- **Password**: under **Show other options**, when your server offers passwords.

A sign-in lasts 30 days and renews while you use Linedesk, so you stay signed in if you open it at least once a month.

## Add a passkey

1. Open [User settings › Sign-in & security](app:account/security).
2. Under **Passkeys**, click **Add passkey**.
3. Confirm with your fingerprint, face or device PIN.

The passkey shows in the list, with when it was added. A passkey stays on your device (or syncs with your password manager) and works only for this site, so nobody can trick you into giving it away. Email codes keep working. To remove one, click **Remove** next to it.

## Password

If your server offers passwords, click **Set a password** (or **Change password**). Use at least 8 characters. Setting or changing it signs you out on your other devices.

## Sessions

**Sessions** lists the browsers and apps where you are signed in, with when each was last active. Click **Sign out** next to one to end it, or **Sign out others** to end all but this device. [User settings › Sign-in & security › Sessions](app:account/security/sessions) opens the list.

## Change your email address

Open [User settings › Profile](app:account/profile) and change your email. Your current address gets a code first to confirm it is you, unless you recently signed in with a passkey. Then the new address gets a code. Your address changes once you enter it.

## Lost access

- **No passkey on this device**: use an email code.
- **Forgot your password**: click **Forgot password?** on the sign-in page. We email you a code to set a new one. This signs you out on every other device. If the page says to ask your server admin, ask them.
- **No code arrives**: check your spam folder. After a short wait you can click **Resend code**.
- **A lost or stolen device**: sign in on another device and sign the lost one out under **Sessions**. Remove its passkey.
- **No account**: ask a workspace admin for an invitation. See [Team and roles](team-and-roles.md).

## Good to know

- Deleting a workspace, deleting your account and some billing changes ask you to sign in again, or to confirm with your passkey, if your last sign-in is older than a few minutes.
- Server admins also see **Authenticator app**. It is a backup to the passkey for Server admin only.
- On a partner's own web address, sign-in methods and sessions are managed at the standard sign-in page; the page links there.

## Related

- [Team and roles](team-and-roles.md)
- [Mobile and desktop apps](mobile-and-desktop-apps.md)
- [Leave or delete a workspace](leave-or-delete-workspace.md)
- [Sign-in providers](developers/sign-in-providers.md)
