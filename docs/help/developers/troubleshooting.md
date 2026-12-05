---
title: Troubleshooting
description: Fixes for common problems on a self-hosted Linedesk server: no audio, calls not arriving, lost setup code or passkey, and missing sign-in emails.
topic: dev-run
order: 9
app: admin/overview
updated: 2026-12-05
---

Two checks show most problems at once.

1. Open [Server admin › Overview](app:admin/overview). **Ready for calls** lists each part a first answered call needs: **Email**, **Phone carrier**, **Answering calls** and **Call audio**. A part that fails says why and links to its provider. Click **Check again** after a fix.
2. In `/opt/linedesk`, run:

   ```sh
   scripts/setup.sh --check
   ```

   It prints the same groups in the terminal: what is still missing for a first answered call.

## Read the logs

Run these in `/opt/linedesk`:

```sh
docker compose ps                 # which services run, and their health
docker compose logs api           # the API: sign-in, migrations, setup code, provider errors
docker compose logs agent         # the voice agent: missing speech, model or voice keys
docker compose logs livekit-sip   # calls from the carrier
docker compose logs livekit       # call audio and agent dispatch
```

## A provider shows red

A background check tests every key every 6 hours and emails the server admins when one stops working. Under **Ready for calls**, click **Replace key** to enter a new key, or open the provider under [Server admin › Providers](app:admin/providers) and click **Test again**. The message says what is wrong: a rejected key, no credit left, a missing permission, or a model or voice the provider does not know.

## Calls do not arrive

1. Check that the number is set up and the carrier sends calls to `LIVEKIT_SIP_ENDPOINT` (your server's name or IP). Behind Cloudflare, that name must be DNS only (grey cloud).
2. Check that 5060 (tcp) is open from the carrier. See [Firewall and alerts](firewall.md).
3. Look for the call in the SIP log:

   ```sh
   docker compose logs livekit-sip | grep fromIP
   ```

   A call that got through shows the carrier's address on `processing invite`. A refused call shows "Rejecting inbound call, doesn't match any Dispatch Rules" with the sender's address. LiveKit takes calls only from the addresses in `LIVEKIT_SIP_ALLOWED_ADDRESSES` (default `telnyx twilio`). For your own phone system, add its IP and run `setup-sip` again.
4. If nothing shows, the call did not reach the server: check the carrier's settings and the firewalls.

## Calls show as missed

- Until speech, language model and voice are connected under Server admin › Providers, the agent says so in its log and calls are logged as missed. Check **Answering calls** on the Overview.
- If **Voice agent** shows "Not running", start it: `docker compose up -d agent`. With [separate voice servers](voice-servers.md), start it on each voice server.
- Without `AGENT_API_TOKEN` or the LiveKit settings in `.env`, the agent waits idle.

## No audio, or one-way audio

Call audio goes over UDP straight to the server, never through a proxy.

- `LIVEKIT_NODE_IP` in `.env` must be the server's public IP: the address callers and browsers send audio to. The one-command install sets it. If the IP changed, set it again (or run the install command again) and deploy.
- `LIVEKIT_BIND_IP` must be `0.0.0.0` on a server. Without it, the call audio and SIP ports are published on 127.0.0.1 only.
- Open the [call ports](requirements.md#ports) in every firewall in front of the server. See [Firewall and alerts](firewall.md).
- Real phone calls need a public IP: a computer at home, a tunnel or an app platform cannot take them.

## The setup code is lost

See [Get the setup code again](install.md#get-the-setup-code-again). Once the first admin exists, there is no setup code.

## A server admin lost their passkey

Another server admin can open the user in [Server admin › Users](app:admin/users) and use **Reset passkeys…**. If no other admin is left, run this in `/opt/linedesk`:

```sh
docker compose exec api node apps/api/src/user-passkeys.ts --remove --email <email>
```

It removes every passkey of the account, signs them out everywhere, and emails them. For a server admin it prints a one-time code: sign in with any method, then enter the code on Server admin's passkey page to add a new passkey.

## Sign-in emails do not arrive

Sign-in by email sends a 6-digit code. It needs an email provider.

1. Under [Server admin › Providers › Email](app:admin/providers/email), connect an SMTP service. Saving tests it; click **Test again** to test it later.
2. Check the API log for mail errors: `docker compose logs api`.
3. Check the spam folder, and that the **From** address is one your mail service may send from.

> **Warning:** `EMAIL_TO_LOG=true` in `.env` prints sign-in codes to the API log instead of sending them. It is for local development only: anyone who can read the log can sign in as anyone.

## Sign-in does not work at all

`PUBLIC_URL` in `.env` must be exactly the address people open, including `https://`. Sign-in only works on it.

## Good to know

- The API applies database migrations on every start. If the API does not come up after an update, `docker compose logs api` shows why.
- Still stuck? Use **Help › Report a bug** in the app, or open an issue on [GitHub](https://github.com/linedesk/linedesk/issues).

## Related

- [Firewall and alerts](firewall.md)
- [Phone carrier](phone-carrier.md)
- [Email](email.md)
- [Update](update.md)
