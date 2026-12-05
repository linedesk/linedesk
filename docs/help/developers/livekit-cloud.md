---
title: LiveKit Cloud for call audio
description: Run call audio and phone calls (SIP) on a LiveKit Cloud project instead of your own server, for hosts without public UDP ports such as Railway, Render and Heroku.
topic: dev-install
order: 11
updated: 2026-12-05
---

Linedesk carries call audio and phone calls with LiveKit. The one-command install runs LiveKit on your server. On a host without public UDP ports (Railway, Render, Heroku and other app platforms), use a [LiveKit Cloud](https://cloud.livekit.io) project instead: your server then opens no call port, only HTTPS. The voice agent still runs on your side.

## Create the project

1. Sign in at [cloud.livekit.io](https://cloud.livekit.io) and create a project in the US region (closest to US callers and carriers).
2. Open **Settings › API keys** and click **Create key**. Copy the URL (`wss://<project>.livekit.cloud`), the API key and the secret.
3. Open **Telephony** and copy the SIP URI (`sip:<id>.sip.livekit.cloud`). Linedesk needs it without `sip:`.

## Give Linedesk the values

| Setting | Value |
| --- | --- |
| `LIVEKIT_URL` | `wss://<project>.livekit.cloud` |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | The key and secret from step 2 |
| `LIVEKIT_SIP_ENDPOINT` | `<id>.sip.livekit.cloud` |

- The deploy buttons ask for them: [Railway](railway.md), [Render](render.md), [Heroku](heroku.md).
- Docker Compose: put them in `.env` and add `docker-compose.livekit-cloud.yml` to `COMPOSE_FILE` (details in [docs/self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#livekit-cloud)).

Browsers connect to LiveKit Cloud directly for test calls, so the site's Content-Security-Policy must allow it: the deploy files set `LINEDESK_CSP_CONNECT=wss://*.livekit.cloud https://*.livekit.cloud`.

When it worked, [Server admin › Providers › Call audio](app:admin/providers/call-audio) names LiveKit Cloud, with SIP reachable.

## Phone numbers

Connect a number in the app as usual. Linedesk makes the inbound SIP trunk on LiveKit Cloud (`linedesk-inbound`, with your numbers) and the rule that sends each call to the agent, and keeps them in step. You do not run `setup-sip`.

## Good to know

- **Who may call in.** LiveKit Cloud applies the carrier address list only after LiveKit support enables "allowed addresses" for your project. Until then anyone who knows the project's SIP URI and one of your numbers can reach the assistant, and Server admin › Providers › Call audio says so. Ask LiveKit support to enable it, then set `LIVEKIT_CLOUD_ALLOWLIST=enabled`.
- **Recordings** need S3-compatible storage ([Recording storage](recordings-storage.md)): LiveKit Cloud cannot write to your server's disk.
- **Costs** (December 2026, check [livekit.io/pricing](https://livekit.io/pricing)): the free Build plan includes 1,000 SIP minutes and 5,000 participant minutes a month. Each phone call counts SIP minutes, and the agent joins as a participant, so it counts participant minutes too. Ship is $50 a month.

## Related

- [Railway](railway.md), [Render](render.md), [Heroku](heroku.md)
- [Phone carrier](phone-carrier.md)
- [Requirements](requirements.md)
