---
title: Update
description: Update a self-hosted Linedesk server to the newest release with one command, without downtime and without dropping calls.
topic: dev-run
order: 1
updated: 2026-12-05
---

One command updates your server to the newest release. The running version keeps serving while the new one builds, and calls in progress are not cut off.

## Update to the newest release

1. Back up first. See [Backups](backups.md).
2. On the server, go to the install folder (`/opt/linedesk` with the one-command install) as the user that owns it.
3. Run the update:

   ```sh
   scripts/update.sh
   ```

The script checks out the newest release (the highest `v*` tag) and runs `scripts/deploy.sh`. It prints `Linedesk <tag> (<commit>)` at the start. When it ends, the new version serves.

What changed in each release: [releases on GitHub](https://github.com/linedesk/linedesk/releases).

## Other ways to update

| Command | What it does |
| --- | --- |
| `LINEDESK_REF=<tag> scripts/update.sh` | Updates to that release instead of the newest. |
| `LINEDESK_REF=main scripts/update.sh` | The newest commit on `main`. Not a release: its full tests run only after the merge. |
| `git pull && scripts/deploy.sh` | For a checkout you manage yourself. |
| `scripts/deploy.sh --no-build` | Applies changed settings with the images already built. |
| `docker compose up -d --build` | Works, but restarts everything at once: the site is down until the API is up again, and calls in progress are cut off. |

## What happens during an update

1. The new images build while the old version keeps serving.
2. Only the services whose image or settings changed are replaced. Each new container starts next to the old one.
3. The API and the web app switch over once the new container is healthy. Caddy retries requests on the other container meanwhile.
4. The new API applies the database migrations when it starts. Migrations work with the previous release, so the old API keeps serving during the switch.
5. The new voice agent registers before the old one stops. The old agent takes no new calls and finishes the ones it has in the background, up to 2 hours (`LINEDESK_AGENT_DRAIN`, 130 minutes). The update does not wait for it.
6. The services every call runs through (LiveKit, LiveKit SIP, egress, Redis, Postgres) change only when their version or settings changed. Then the script waits for a moment without live calls.

## Downtime

- Normally none.
- A change to Caddy's own compose settings (ports, environment) recreates Caddy. This interrupts the site for a few seconds; the script says when.
- If no moment without calls comes within `LINEDESK_DEPLOY_QUIET_WAIT` seconds (default 1800), the call services stay on the old version until the next deploy. The script then exits with code 75, so the deploy shows as failed.
- `LINEDESK_DEPLOY_DROP_CALLS=1 scripts/update.sh` updates the call services at once and cuts off calls in progress. A security release for those services can need this.

> **Note:** Behind your own reverse proxy, let it hold requests for the few seconds Caddy restarts (for Caddy: `lb_try_duration 30s`). See [Proxy and Cloudflare](proxy-and-cloudflare.md).

## Going back to an earlier release

There is no rollback command. `LINEDESK_REF=<earlier tag> scripts/update.sh` installs an earlier release, but database migrations are not undone. If an update damaged data, restore the backup you made before it. See [Backups](backups.md).

## Good to know

- Data lives in Docker volumes: `pgdata` (database), `recordings` (call recordings on local disk) and `caddy_data` (certificates). An update keeps them.
- `.env` and `backup.env` stay as they are.
- With [separate voice servers](voice-servers.md), update each voice server to the same commit right after the app server.
- After an update, run `sudo ops/server/setup.sh` again if you use it. It changes only what differs.
- More detail: [self-hosting.md, Update and backup](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#update-and-backup).

## Related

- [Backups](backups.md)
- [Voice servers](voice-servers.md)
- [Troubleshooting](troubleshooting.md)
