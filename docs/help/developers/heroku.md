---

title: Heroku
description: Deploy Linedesk on Heroku with the button: the all-in-one image as the web dyno, the voice agent as a worker dyno, Heroku Postgres, and LiveKit Cloud for calls.
topic: dev-install
order: 14
updated: 2026-12-05
---

`app.json` and `heroku.yml` in the repository set up Linedesk on [Heroku](https://www.heroku.com) as a container app. Heroku opens no UDP ports, so call audio and phone calls go through [LiveKit Cloud](livekit-cloud.md).

> **Needs Linedesk v0.2.21 or newer** (the first release with the all-in-one image, read sync without Electric and LiveKit Cloud settings). Older releases cannot run this way.

[![Deploy to Heroku](https://www.herokucdn.com/deploy/button.svg)](https://www.heroku.com/deploy?template=https://github.com/linedesk/linedesk)

## What it creates

| Heroku                        | Linedesk                                         |
| ----------------------------- | ------------------------------------------------ |
| `web` dyno (Basic)            | The all-in-one image: API, web app and its proxy |
| `worker` dyno (Standard-2X)   | The voice agent                                  |
| Heroku Postgres (Essential-0) | The database                                     |

Both dynos run the images published with each release (`ghcr.io/linedesk/linedesk/app` and `agent`, pinned to the release tag `deploy/heroku/` names). Heroku Postgres has no logical replication, so the browser polls the API for changes (`READ_SYNC=poll`) instead of streaming them through Electric.

## Deploy

1. Create the [LiveKit Cloud project](livekit-cloud.md#create-the-project) and keep its URL, key, secret and SIP URI at hand.
2. Make the encryption key on any computer: `openssl rand -base64 32`.
3. Click **Deploy to Heroku** above, sign in and choose an app name.
4. Fill in `SECRETS_KEY` (step 2) and the four `LIVEKIT_*` values. Leave `PUBLIC_URL` and `LINEDESK_API_URL` empty for now: Heroku gives the address only once the app exists.
5. Click **Deploy app** and wait for the build and the release.
6. Copy the app's address from **Settings › Domains** (`https://<app>-<id>.herokuapp.com`) and set it twice, without a trailing slash:

   ```sh
   heroku config:set PUBLIC_URL=https://<app>-<id>.herokuapp.com LINEDESK_API_URL=https://<app>-<id>.herokuapp.com -a <app>
   ```

7. Run `heroku logs --tail -a <app> --dyno web` and find the lines after `enter this setup code`.
8. Open the address, enter the setup code and continue with [First admin and next steps](first-admin.md).

When it worked, [Server admin › Providers › Call audio](app:admin/providers/call-audio) names LiveKit Cloud.

## Good to know

- **Daily restart**: Heroku restarts every dyno once a day and on every config change, with 30 seconds between the stop signal and the end. A restart of the worker cuts off a call in progress; a restart of the web dyno can delay the agent's writes for a few seconds (it tries again). Linedesk cannot prevent this. Change config at a quiet time.
- **Secrets**: Heroku generates `BETTER_AUTH_SECRET` and `AGENT_API_TOKEN`. Keep `SECRETS_KEY`: the provider keys you connect are encrypted with it.
- **Config vars are shared**: Heroku gives both dynos every config var, so the agent also sees the database address and `SECRETS_KEY`. With Docker Compose it gets only what it needs.
- **The agent over the public address**: Heroku has no private network between dynos, so the agent reaches the API over HTTPS with `AGENT_PUBLIC_ENTRY=on`. [Why and what it means](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#agent-over-the-public-address).
- **No HSTS**: the app serves plain HTTP behind Heroku's router, and the router adds no `Strict-Transport-Security`. With your own domain, set it where TLS ends (a CDN in front).
- **Updates**: a new build keeps the pinned release. To update, change the tag in both `deploy/heroku/*.Dockerfile` files to the new release (for example `v0.2.21`) in a clone and `git push heroku main`.
- **Costs** (December 2026, check [heroku.com/pricing](https://www.heroku.com/pricing)): about $7 a month for the web dyno, $50 for the worker and $5 for Postgres, plus LiveKit Cloud and your speech, model and voice providers.

## Related

- [LiveKit Cloud for call audio](livekit-cloud.md)
- [Render](render.md), [Railway](railway.md)
- [First admin and next steps](first-admin.md)
