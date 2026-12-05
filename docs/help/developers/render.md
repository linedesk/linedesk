---

title: Render
description: Deploy Linedesk on Render with the Blueprint button: the all-in-one image as a web service, the voice agent as a worker, Render Postgres, and LiveKit Cloud for calls.
topic: dev-install
order: 13
updated: 2026-12-05
---

The Blueprint in the repository (`render.yaml`) sets up Linedesk on [Render](https://render.com) in one go. Render runs no public UDP ports, so call audio and phone calls go through [LiveKit Cloud](livekit-cloud.md).

> **Needs Linedesk v0.2.21 or newer** (the first release with the all-in-one image, read sync without Electric and LiveKit Cloud settings). Older releases cannot run this way.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/linedesk/linedesk)

## What it creates

| Render                                              | Linedesk                                         |
| --------------------------------------------------- | ------------------------------------------------ |
| Web service `linedesk` (Starter)                    | The all-in-one image: API, web app and its proxy |
| Background worker `linedesk-agent` (Standard, 2 GB) | The voice agent                                  |
| Postgres `linedesk-db` (Basic 256 MB)               | The database                                     |

Both services run the images published with a release (`ghcr.io/linedesk/linedesk/app` and `agent`), pinned to the tag `render.yaml` names. The agent reaches the API over Render's private network only, never over the public address, and the database takes no connections from the internet. Render Postgres has no logical replication, so the browser polls the API for changes (`READ_SYNC=poll`) instead of streaming them through Electric.

## Deploy

1. Create the [LiveKit Cloud project](livekit-cloud.md#create-the-project) and keep its URL, key, secret and SIP URI at hand.
2. Click **Deploy to Render** above and sign in.
3. Fill in the values Render asks for:

   | Value                                                  | What to enter              |
   | ------------------------------------------------------ | -------------------------- |
   | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | From LiveKit Cloud         |
   | `LIVEKIT_SIP_ENDPOINT`                                 | The SIP URI without `sip:` |

4. Click **Deploy Blueprint**. The first deploy takes a few minutes.
5. Open `linedesk` › **Logs** and find the lines after `enter this setup code`.
6. Open the address Render shows for `linedesk`, enter the setup code and continue with [First admin and next steps](first-admin.md).

When it worked, [Server admin › Providers › Call audio](app:admin/providers/call-audio) names LiveKit Cloud.

## Good to know

- **Your own domain**: add it under `linedesk` › **Settings › Custom Domains**, then set `PUBLIC_URL` on `linedesk` to `https://<your domain>`. The agent needs no change: it uses the private network. Without `PUBLIC_URL` the app uses the `onrender.com` address.
- **Secrets**: Render generates `BETTER_AUTH_SECRET`, `SECRETS_KEY` and `AGENT_API_TOKEN`. Keep `SECRETS_KEY`: the provider keys you connect are encrypted with it.
- **The agent over the private network**: `LINEDESK_INTERNAL_BIND=all` opens the API's internal entry (port 3100) on the private network of your Render workspace, and the agent finds it by the service's host name (`LINEDESK_API_HOST`). Other services in the same workspace and region can reach that port too; they still need the agent's token.
- **Updates**: a redeploy keeps the pinned release. To update, change the image tag of `linedesk` and `linedesk-agent` to the new release (for example `app:v0.2.21` and `agent:v0.2.21`, **Settings › Image**), always both to the same one.
- **Rate limits**: Render's edge sends no client address Linedesk can trust, so all visitors share one rate-limit bucket (sign-in tries, sign-up). Busy installs can hit the limits sooner; a proxy in front that you trust (such as Cloudflare) fixes it.
- **Deploys and calls**: a new deploy of `linedesk-agent` lets the old one finish its calls for up to 5 minutes (Render's maximum); a call still running then is cut off. Deploy at a quiet time.
- **Costs** (December 2026, check [render.com/pricing](https://render.com/pricing)): about $7 a month for the web service, $25 for the worker and $6 for Postgres, plus LiveKit Cloud and your speech, model and voice providers.
- **More people with the app open**: polling adds load on Postgres. For more than a few dozen at once, use a Postgres with logical replication and Electric ([Docker Compose](docker-compose.md)).

## Related

- [LiveKit Cloud for call audio](livekit-cloud.md)
- [Heroku](heroku.md), [Railway](railway.md)
- [First admin and next steps](first-admin.md)
