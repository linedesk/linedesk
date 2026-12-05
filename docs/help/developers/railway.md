---

title: Railway
description: Run Linedesk on Railway from the published images: Postgres, Electric, API, web app, proxy and voice agent on Railway's private network, with LiveKit Cloud for calls.
topic: dev-install
order: 12
updated: 2026-12-05
---

Linedesk runs on [Railway](https://railway.com) as six services from the images of one release, talking over Railway's private network. Railway opens no UDP ports, so call audio and phone calls go through [LiveKit Cloud](livekit-cloud.md). Unlike [Render](render.md) and [Heroku](heroku.md), Railway keeps Postgres with logical replication, so changes stream to the browser through Electric at once.

> **Needs Linedesk v0.2.21 or newer** (the first release with the all-in-one image, read sync without Electric and LiveKit Cloud settings). Older releases cannot run this way.

## What runs

| Service    | Image                             | What it does                                                      |
| ---------- | --------------------------------- | ----------------------------------------------------------------- |
| `Postgres` | `postgres:17`, with a volume      | The database, with `wal_level=logical`                            |
| `electric` | `electricsql/electric`            | Streams changes to the browser                                    |
| `api`      | `ghcr.io/linedesk/linedesk/api`   | The API; migrates the database on start                           |
| `web`      | `ghcr.io/linedesk/linedesk/web`   | The web app's files                                               |
| `proxy`    | `ghcr.io/linedesk/linedesk/proxy` | The only public service: routes to the API and the web app        |
| `agent`    | `ghcr.io/linedesk/linedesk/agent` | The voice agent; reaches the API at `proxy.railway.internal:3100` |

## Deploy

1. Create the [LiveKit Cloud project](livekit-cloud.md#create-the-project) and keep its URL, key, secret and SIP URI at hand.
2. In Railway, create an empty project. Use a new project: older ones resolve private names to IPv6 only.
3. Add the six services with **+ Create › Docker Image**, named exactly as in the table above (the variables refer to the names).
4. Set each service's variables, start command, volume and restart policy as listed in the [template definition](https://github.com/linedesk/linedesk/blob/main/docs/deploy/railway.md). Railway's **Raw Editor** under **Variables** takes them as one block per service.
5. On `proxy`, open **Settings › Networking** and click **Generate Domain** for port 80.
6. Click **Deploy**. Until Postgres and Electric answer, the API and the agent restart; that is expected.
7. Open `api` › **Logs** and find the lines after `enter this setup code`.
8. Open the `proxy` address, enter the setup code and continue with [First admin and next steps](first-admin.md).

When it worked, [Server admin › Providers › Call audio](app:admin/providers/call-audio) names LiveKit Cloud.

## Good to know

- **Restart policy Always** on `api` and `agent`: both end themselves to apply a settings change and expect to be started again.
- **Deploys and calls**: `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=900` on `agent` lets the old agent finish its calls for up to 15 minutes before it stops.
- **Your own domain**: add it on `proxy` under **Settings › Networking**, then set `WEB_ORIGIN` and `BETTER_AUTH_URL` on `api` to `https://<your domain>`.
- **Private network**: every service of the project can reach the others, like the containers of a Docker Compose install. Keep other apps in their own project.
- **Updates**: the images are pinned to a release, so a redeploy keeps it. To update, change the tag of `api`, `web`, `proxy` and `agent` to the new release (for example `api:v0.2.21`), always all four to the same one.
- **Rate limits**: Railway's edge sends no client address Linedesk can trust, so all visitors share one rate-limit bucket (sign-in tries, sign-up). Busy installs can hit the limits sooner; a proxy in front that you trust (such as Cloudflare) fixes it.
- **Costs**: Railway bills by use. Expect roughly 1.5 GB of memory in all, most of it the agent (1 GB), plus LiveKit Cloud and your speech, model and voice providers.

## Related

- [LiveKit Cloud for call audio](livekit-cloud.md)
- [Render](render.md), [Heroku](heroku.md)
- [First admin and next steps](first-admin.md)
