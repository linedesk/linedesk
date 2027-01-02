# Self-hosting reference

Everything about running Linedesk on your own machine or server: settings, ports and firewall, memory, updates, backups and restore. To pick a server and install with one command, start with [hosting.md](hosting.md); before you take real calls, read [your responsibilities when you run Linedesk](operator-responsibilities.md).

## Install

One command starts the whole application in its own Docker project (`linedesk`): Postgres, Electric (read sync), the API, LiveKit with its SIP bridge and Valkey (calls), the voice agent, the web app's files, and Caddy, the single web entry point in front of the web app, the API and LiveKit signalling.

On a new server (Ubuntu or Debian), one command installs everything: Docker, the code, the settings with random secrets, HTTPS, and the server's public IP for calls. It ends with the address and the setup code. Where to get a server, which size and which ports: [hosting.md](hosting.md).

```sh
curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo sh
```

Real phone calls need a server with a public IP (carriers send calls and their audio over UDP). On your own computer everything else works, including test calls in the browser.

By hand, on any machine: Docker with Compose v2.24 or newer and about 2 GB of free RAM. Everything stays inside the install folder and Docker: data in named volumes, no files written elsewhere, no host networking.

```sh
git clone https://github.com/linedesk/linedesk.git && cd linedesk
scripts/setup.sh                 # makes .env with a random value for every secret; or: scripts/setup.sh https://desk.example.com
docker compose up -d --build
docker compose logs api | grep -A3 "setup code"
```

Then open `PUBLIC_URL` (default `http://localhost`) and enter the setup code from the log: you create the first account, which is the instance admin. Everything else is connected in the app, under Server admin › Providers: the phone carrier (Telnyx or Twilio), speech, language model and voice (AssemblyAI or Deepgram, OpenRouter or OpenAI, ElevenLabs or Cartesia), email (any SMTP service), sign-in with Google, Microsoft, GitHub or your own OIDC provider (Google and Microsoft also connect calendars), and where call recordings go. Keys are stored encrypted with `SECRETS_KEY`; each one has a "Test connection". Push notifications need nothing: the first start makes their keys.

Server admin › Overview starts with "Ready for calls": each provider group a first answered call needs (email, phone carrier, answering calls, call audio) with its status, linking to Server admin › Providers, where every provider has its steps, a rough cost, Test again and Try it. A background check tests the keys every 6 hours and emails the instance admins when one stops working; `scripts/setup.sh --check` prints the same groups in the terminal.

For scripted installs and AI agents: the same steps, non-interactive. `scripts/setup.sh` is safe to run again (it keeps every value that is set). Provider keys can also go into `.env` under the variable names in `packages/actions/src/admin.ts`; a value connected in the app wins. `docker compose exec api node apps/api/src/providers-import.ts` moves such variables into the app.

There is no open sign-up, so strangers who reach the URL cannot create accounts or workspaces; only people you add get in. Accounts come from an invitation to a workspace (the account is made and joins in one step), or from a server admin: Server admin › Workspaces › New workspace creates a workspace with its owner, Add user in Server admin › Users puts someone into a workspace with a role, and from the server `docker compose exec api node apps/api/src/workspace-create.ts --name "Brightwater Plumbing" --owner mike@example.com --owner-name "Mike Brennan" [--as <server admin email>]` does what New workspace does, as that server admin (`--as` may be left out while there is only one). `user-create.ts --email … --name … --admin` makes another server admin. Only server admins create workspaces.

The API applies database migrations on every start. Sign-in by email works with a 6-digit code (no links) once email is connected. `EMAIL_TO_LOG=true` (commented out in `.env.example`) prints the codes to the API log instead; it is for local development only, since anyone who can read the log can sign in as anyone.

## Three ways to put it on the web

|                                                                                   | In `.env`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plain HTTP (trying it out)                                                        | Nothing: Caddy listens on port 80, `PUBLIC_URL=http://localhost`. Another port: `LINEDESK_HTTP_BIND=8080` and `PUBLIC_URL=http://localhost:8080`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Behind a reverse proxy you already run                                            | `LINEDESK_HTTP_BIND=127.0.0.1:8480` and `PUBLIC_URL=https://front.example.com`. Caddy then listens only on that local address, without certificates; your proxy terminates TLS and forwards everything.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| HTTPS by Linedesk's own Caddy                                                     | `COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml` and `PUBLIC_URL=https://front.example.com`. Caddy listens on 80 and 443 and gets the certificate itself; DNS must point at the machine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Extra sites on the same Caddy (e.g. an old address that redirects to the new one) | With HTTPS above, add `docker-compose.sites.yml` to `COMPOSE_FILE` and set `LINEDESK_CADDY_SITES_DIR` to a directory outside the checkout; every `*.caddy` file there is imported (`docker/Caddyfile`); validate and reload after a change (see the file).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Behind Cloudflare's proxy (orange cloud)                                          | `COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml:docker-compose.cloudflare.yml`, a Cloudflare Origin CA certificate for the host in `LINEDESK_ORIGIN_CERT_DIR` (`origin.pem`, and `origin.key` with mode 600, owned by uid 1000) and SSL mode "Full (strict)" in Cloudflare. Caddy then trusts only Cloudflare's addresses and takes the visitor from `CF-Connecting-IP` (ignored from anyone else), so rate limits and logs see the visitor. With Cloudflare's IP Geolocation on (Network, on by default), New workspace starts with the visitor's country from `CF-IPCountry` (only the two-letter code is kept, never the address; Caddy passes it on only for requests that came through Cloudflare's addresses, and drops any the client sent itself). Calls do not go through Cloudflare: `LIVEKIT_SIP_ENDPOINT` must be a DNS-only (grey cloud) name for the same machine, and the call audio ports stay direct. Cloudflare needs WebSockets on (LiveKit signalling); cache nothing but `/assets/*`. Let the origin accept only Cloudflare: allow 80 and 443 only from [Cloudflare's ranges](https://www.cloudflare.com/ips/) (in `DOCKER-USER`, like the SIP rules below), or turn on Cloudflare's Authenticated Origin Pulls. Otherwise anyone who finds the server's address can skip Cloudflare's protection. With IPv6 on the host, Docker also publishes 80 and 443 on IPv6 through its own proxy process (`docker-proxy`): those connections pass the host's `INPUT` chain (ufw), never `DOCKER-USER`, so allow 80 and 443 there only from Cloudflare's IPv6 ranges too. Check from another machine that the origin answers neither address: `curl -6 --resolve <host>:443:[<server IPv6>] https://<host>/healthz` (and `-4` with the IPv4 address) must time out. |

For the reverse proxy case, this is all the outer proxy needs (Caddy shown; WebSockets for LiveKit signalling under `/rtc` and the long-lived sync responses pass through as they are):

```
front.example.com {
	reverse_proxy 127.0.0.1:8480 {
		# Holds requests for the few seconds Linedesk's Caddy itself restarts (rare; see Update below).
		lb_try_duration 30s
	}
}
```

### Nginx

Run Nginx on the same host as the Compose stack. In `.env`, set:

```sh
LINEDESK_HTTP_BIND=127.0.0.1:8480
PUBLIC_URL=https://front.example.com
LINEDESK_TRUSTED_PROXY_RANGES=127.0.0.1/32
```

The trusted range is the loopback address Nginx uses to reach Linedesk's Caddy. This lets Caddy use the forwarded client address and HTTPS scheme; leave the range empty if no proxy is in front. In the Nginx `http` context (for example, `/etc/nginx/conf.d/linedesk.conf` on Debian and Ubuntu), add:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl http2;
    server_name front.example.com;

    ssl_certificate /etc/letsencrypt/live/front.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/front.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8480;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        # /v1/shape/* responses stay live instead of being buffered before delivery.
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
```

This also passes the `/rtc` WebSocket upgrade through to LiveKit. Nginx's `proxy_read_timeout` is the maximum idle time between reads from the upstream, not a limit on the total stream duration; see the [Nginx proxy module documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_read_timeout). If Nginx runs in a container, use the host address and Docker subnet that container actually connects from, and restrict the host port with your firewall.

### Traefik file provider

This example assumes Traefik runs on the same host and its `websecure` entry point already has TLS configured. In `.env`, set `LINEDESK_HTTP_BIND=127.0.0.1:8480`, `PUBLIC_URL=https://front.example.com`, and `LINEDESK_TRUSTED_PROXY_RANGES=127.0.0.1/32`. The trusted range is the loopback address Traefik uses to reach Linedesk's Caddy, so Caddy can use the forwarded client address and HTTPS scheme. Enable the file provider in Traefik's static configuration if it is not already enabled:

```yaml
providers:
  file:
    directory: /etc/traefik/dynamic
    watch: true
```

Put this in `/etc/traefik/dynamic/linedesk.yml`.

```yaml
http:
  routers:
    linedesk:
      rule: Host(`front.example.com`)
      entryPoints:
        - websecure
      service: linedesk
      tls: {}
  services:
    linedesk:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:8480
```

Traefik handles the `/rtc` WebSocket upgrade automatically; do not add a buffering middleware, so `/v1/shape/*` stays streamed. Traefik 3.6 leaves response writes unlimited by default. If your static configuration sets a finite write timeout, use an entry point with `transport.respondingTimeouts.writeTimeout: 0s` for Linedesk. Changes to this setting affect every router on that entry point.

See Traefik's [WebSocket guidance](https://doc.traefik.io/traefik/user-guides/websocket/) and [entry point timeout options](https://doc.traefik.io/traefik/v3.6/reference/install-configuration/entrypoints/#configuration-options). If Traefik runs in Docker, `127.0.0.1` is the Traefik container itself: use a host-reachable Caddy address, bind it only to a private interface, restrict that port to Traefik, and set `LINEDESK_TRUSTED_PROXY_RANGES` to Traefik's actual Docker subnet.

`PUBLIC_URL` must be exactly the address people open: sign-in only works on it.

## Deploy methods

Docker Compose, as above, is the supported way: one file for the whole stack, `scripts/deploy.sh` for updates. On a platform that builds one service at a time from a Dockerfile instead (Railway, Render, Fly.io, Dokku, Coolify or Dokploy without compose), build each service from the repository root with its target:

| Service    | Target                                                          | Notes                                                                                                                                                                                                                                                                                                                                            |
| ---------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API        | `api` (also the default when the platform cannot pick a target) | Checks its secrets and applies migrations on start (`docker/api-entrypoint.sh`). Needs the settings below plus `DATABASE_URL`, `ELECTRIC_URL`, `WEB_ORIGIN` and `BETTER_AUTH_URL` (both `PUBLIC_URL`), which compose otherwise sets.                                                                                                             |
| Proxy      | `proxy`                                                         | Required, and the only public service. The web app calls `/api`, `/v1` and `/mcp` on its own address, so it only works behind this Caddy; it also sets the security headers and keeps the agent's endpoints off the public site. Tell it where the others are: `API_HOST`, `WEB_HOST`, `LIVEKIT_UPSTREAM` (defaults: the compose service names). |
| Web        | `web`                                                           | The built web app's files, reached only through the proxy.                                                                                                                                                                                                                                                                                       |
| Agent      | `agent`                                                         | Reaches the API through the proxy's internal port: `LINEDESK_API_URL=http://<proxy>:3100`. Never publish that port: the API refuses the agent's token on any other way in (unless `AGENT_PUBLIC_ENTRY=on`, below).                                                                                                                               |
| All in one | `app`                                                           | API, web files and proxy in one container, for hosts with one web process per app (below). Listens on `$PORT`.                                                                                                                                                                                                                                   |

Postgres (with `wal_level=logical`, which Electric needs), Electric, LiveKit with its SIP bridge, and Valkey come from their images in `docker-compose.yml` or as managed services. Call audio and SIP need public UDP ports (see Ports), which app platforms (Railway, Render, Heroku, Fly.io without dedicated IPs) do not offer; there, use [LiveKit Cloud](#livekit-cloud) for call audio and SIP, and run only the four services above plus Postgres and Electric. Nixpacks, Railpack and Heroku buildpacks are not supported: every platform that uses them also builds a Dockerfile.

### Railway, Render and Heroku

Ready-made setups, all from the published images and with [LiveKit Cloud](#livekit-cloud) for call audio:

| Platform | File                                                                                | Database and read sync                                          | How the agent reaches the API                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Render   | `render.yaml` (Blueprint, "Deploy to Render")                                       | Render Postgres (no access from the internet), `READ_SYNC=poll` | The app's internal port on the private network: `LINEDESK_INTERNAL_BIND=all` on the app, `LINEDESK_API_HOST` (the app's host name) on the agent |
| Heroku   | `app.json` and `heroku.yml` ("Deploy to Heroku"; `deploy/heroku/` names the images) | Heroku Postgres, `READ_SYNC=poll`                               | The public `https://` address, `AGENT_PUBLIC_ENTRY=on`                                                                                          |
| Railway  | [docs/deploy/railway.md](deploy/railway.md) (the template's definition)             | Postgres from its image with `wal_level=logical`, Electric      | The proxy's internal port on the private network, `http://proxy.railway.internal:3100`                                                          |

The agent sends its token over plain `http://` only to a loopback or private address, a single-label name, or a name under `.internal` (the top-level domain kept for private networks, such as Railway's). Without `LINEDESK_API_URL`, `LINEDESK_API_HOST` (a host, or `host:port`) gives `http://<host>:3100`, for platforms that hand out only a host name (Render).

All three name the images of one release by its tag (such as `v0.2.15`, never `latest`): a redeploy keeps that version, and an update is a change of the tag on every Linedesk service at once. Known limit on Railway and Render: their edge sends no client address Linedesk can trust, so all visitors share one rate-limit bucket (sign-in tries, sign-up); a proxy in front that you trust (such as Cloudflare, with `LINEDESK_TRUSTED_PROXY_RANGES`) fixes it. Step by step: the help center's [Railway](help/developers/railway.md), [Render](help/developers/render.md) and [Heroku](help/developers/heroku.md) articles.

## LiveKit Cloud

Instead of running LiveKit, its SIP bridge, Valkey and egress yourself, Linedesk can use a [LiveKit Cloud](https://cloud.livekit.io) project for call audio and SIP. Your server then opens no call port at all (only HTTPS), so Linedesk runs on app platforms without public UDP. The agent still runs on your side and joins each call through LiveKit Cloud.

1. Create a project at [cloud.livekit.io](https://cloud.livekit.io), in the US region (closest to US callers and carriers).
2. Under Settings › Keys, create an API key. Under Telephony (or Settings › Project), copy the project's SIP URI, e.g. `sip:<id>.sip.livekit.cloud`.
3. In `.env`:

   ```sh
   LIVEKIT_URL=wss://<project>.livekit.cloud
   LIVEKIT_API_KEY=<API key>
   LIVEKIT_API_SECRET=<API secret>
   LIVEKIT_SIP_ENDPOINT=<id>.sip.livekit.cloud   # the SIP URI without "sip:"
   COMPOSE_FILE=docker-compose.yml:docker-compose.livekit-cloud.yml
   ```

   Or leave out the first four lines and enter the same values under Server admin › Providers › Call audio (stored encrypted). The URL, API key and API secret go in together (a stored URL is never used with the key and secret from `.env`); stored, they win over `.env`, and so does a stored SIP endpoint. The API follows a change within 15 seconds; the agent within a minute, and it restarts only after its running calls end. Change them in a quiet time: calls already running stay on the previous LiveKit until they end, so keep its key valid until the agent restarted, and point your carrier at the new SIP endpoint. `providers:import` leaves LiveKit in `.env`. The test there checks the key, the secret and SIP access, and warns when the proxy's Content-Security-Policy (`LIVEKIT_PUBLIC_URL`) does not allow the project.

   On a platform without compose, give the API and the agent the same four `LIVEKIT_*` values, and the proxy `LIVEKIT_PUBLIC_URL="wss://<project>.livekit.cloud wss://*.livekit.cloud https://*.livekit.cloud"` (browsers connect to LiveKit Cloud directly for test calls; the proxy's Content-Security-Policy must allow it).
4. `docker compose up -d`. `docker-compose.livekit-cloud.yml` keeps LiveKit, SIP, Valkey and egress off and points the API and the agent at LiveKit Cloud. Connect a number in the app: the API makes the inbound SIP trunk (`linedesk-inbound`, with the number) and the dispatch rule that sends each call to the agent, and keeps the trunk's numbers in step from then on. `setup-sip` is not needed (it still works, for `--outbound` and to repair the trunk by hand).

Server admin › Status names LiveKit Cloud under call audio; the port and firewall steps do not apply.

**Who may call in.** On your own LiveKit server, the inbound trunk takes calls only from the carriers' signaling addresses (`LIVEKIT_SIP_ALLOWED_ADDRESSES`). LiveKit Cloud keeps that list on the trunk but applies it only after LiveKit support has enabled "allowed addresses" for the project ([LiveKit's docs](https://docs.livekit.io/sip/trunk-inbound/)). Until then the trunk is open: anyone who knows the project's SIP URI and one of your numbers can reach the assistant, and Server admin › Status says so ("open to any caller"). The SIP URI is easy to guess: it carries the project name, which is in `LIVEKIT_URL` and in your site's public Content-Security-Policy. An open trunk means:

- any caller ID: a caller can pose as a known contact, and the assistant greets and treats them as that contact;
- any SIP header: a caller can fake or leave out the carrier's spam flag, so spam screening does not see it;
- every such call costs you SIP, speech and LLM minutes.

Until `LIVEKIT_CLOUD_ALLOWLIST=enabled` is set, Linedesk also refuses trusted addresses for a workspace's own phone system (Settings › Phone numbers): a trunk with trusted addresses has no password, so on an open project it would take calls from anyone.

Ask LiveKit support to enable allowed addresses for your project; once they confirm, set `LIVEKIT_CLOUD_ALLOWLIST=enabled` in `.env`, which stops the warning. The trunk the API makes always carries the list, so it is covered from then on; a trunk made without one (with `LIVEKIT_SIP_ALLOWED_ADDRESSES=any`, or by hand) stays open: remove `any` and run `setup-sip` with your numbers to write the list to it. If LiveKit Cloud refuses a trunk with an address list, the API makes no trunk at all: it logs an ALERT and Server admin shows no trunk, so no call arrives. To take calls from any address on purpose, set `LIVEKIT_SIP_ALLOWED_ADDRESSES=any`. Digest authentication (a user name and password on the trunk) is not a way around it: Telnyx and Twilio do not answer a password challenge on calls they deliver to you (Telnyx's FQDN credentials and Twilio's credential lists only cover calls you send to them).

**Recordings.** LiveKit Cloud's egress runs on LiveKit's machines and cannot write to your server's disk: pick S3-compatible storage under Server admin › Providers › Recording storage. Local disk is not offered and is refused while `LIVEKIT_URL` is LiveKit Cloud.

**Costs** (LiveKit's prices in December 2026; check [livekit.io/pricing](https://livekit.io/pricing)): the free Build plan includes 1,000 SIP minutes and 5,000 participant minutes a month. Each phone call counts as SIP minutes, and the agent, which runs on your side, joins as a WebRTC participant, so a call also counts participant minutes. The Ship plan ($50 a month) has more of both. Carrier and speech or model providers bill as before.

### Without Electric (managed Postgres)

Electric reads changes from Postgres's logical replication (`wal_level=logical`). Many managed Postgres services do not offer it (Render Postgres, Heroku Postgres). There, set `READ_SYNC=poll`: the API then answers the web app's reads from Postgres itself (`GET /v1/poll/<table>`), and Electric is not needed. With docker compose, add the override that sets it and leaves Electric out:

```sh
COMPOSE_FILE=docker-compose.yml:docker-compose.no-electric.yml docker compose up -d --build
```

On another platform, set `READ_SYNC=poll` on the API and do not deploy Electric (`ELECTRIC_URL` and `ELECTRIC_SECRET` are then not used).

What changes:

- The inbox, transcripts, contacts and bookings follow changes about every 3 seconds instead of at once; the other lists every minute and whenever the page is focused or the user saves something. What a user does shows at once in either mode.
- More load on the database: every open browser asks once per table every few seconds (a small indexed query each). Polls use their own few connections (`POLL_DB_CONNECTIONS`, default 3), so they never take the ones calls and saves need. Fine for a small install (a few dozen people with the app open); for more, use Electric.
- At its first start in this mode the API builds an index on `(workspace_id, version)` for each synced table, in the background and without blocking writes (`CREATE INDEX CONCURRENTLY`; the log says when). Apply the schema only with the migrations (the API does at start), never `drizzle-kit push`: it would drop these indexes.
- Postgres must show the API's role every session's transaction (`pg_stat_activity`): give it `pg_read_all_stats` if other roles write to the database. Otherwise the API logs it once and waits 10 s before it counts a change as final.
- A deleted row is kept for 14 days (`sync_deletes`), so a browser that comes back after more than 13 days loads its tables afresh.

The Server admin overview then shows read sync as working while the database answers. To switch back to Electric, remove `READ_SYNC` and start Electric again; open pages reload once and load their tables afresh.

### All-in-one image

Some hosts run one web process per app and give services no private network: Heroku's Common Runtime, and other one-service hosts. There, build the `app` target (`docker build --target app .`, or the published `ghcr.io/linedesk/linedesk/app`). It runs the entry point's Caddy (the same `docker/Caddyfile`: security headers, the routes, the rules for the agent's endpoints) on `$PORT`, and the API and the web app's files on the container's loopback. `docker/app-entrypoint.sh` starts both:

- Caddy opens `$PORT` at once; while the API migrates and starts, Caddy holds requests for up to 30 s.
- The API runs its usual checks and migrations on every start (`docker/api-entrypoint.sh`). When it ends by itself to apply a settings change, it starts again in the same container.
- When the API ends by itself 5 times in a row, each within a minute of its start, the container stops.
- When the API fails or Caddy ends, the container stops, so the platform starts it again (Heroku: after a crash it waits longer each time).
- On SIGTERM both stop; the API finishes open requests within 3 s. Anything left after 20 s is killed.

Set the same settings as for the `api` target, plus:

| Variable                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                        | The port the platform routes to (Heroku sets it). Default 8080. The container uses 3100, 3101 and 3102 on its loopback; `LINEDESK_INTERNAL_PORT`, `LINEDESK_APP_API_PORT` and `LINEDESK_APP_WEB_PORT` move them if the platform's port is one of them.                                                                                                                                                                                                                                                                                                                    |
| `DATABASE_URL`                                | The platform's database address. A managed Postgres that needs TLS with a certificate Node cannot check (Heroku Postgres): `PGSSLMODE=no-verify`. It encrypts the connection but does not check the certificate. Heroku Postgres has no `wal_level=logical`: set `READ_SYNC=poll` (see "Without Electric").                                                                                                                                                                                                                                                               |
| `LINEDESK_TRUSTED_PROXY_RANGES`               | The platform's router, so Caddy keeps the client address and the scheme it forwards. Heroku's Common Runtime only: `private_ranges` (its router connects from private addresses, and nothing else reaches a dyno there). On a host where other services share a private network with the app (Railway, Render, Heroku Private Spaces), they could send a made-up client address and scheme: set the router's exact range from the host's documentation, or nothing. Without it every client shares the router's rate-limit bucket and every request counts as plain HTTP. |
| `LIVEKIT_UPSTREAM`                            | Where `/rtc` goes, when LiveKit runs somewhere this container reaches (`host:port`). With LiveKit Cloud leave it unset: browsers connect to LiveKit Cloud directly.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `LINEDESK_CSP_CONNECT`                        | With LiveKit Cloud: `wss://*.livekit.cloud https://*.livekit.cloud`, so browsers may connect to the project and the region host it hands out. Leave `LIVEKIT_PUBLIC_URL` unset here: in this image it is both the address the API gives browsers and a source of Caddy's Content-Security-Policy, and it can hold only one of them.                                                                                                                                                                                                                                       |
| `PUBLIC_URL`                                  | The site's address, when `WEB_ORIGIN` and `BETTER_AUTH_URL` are not set (one of those two alone sets the other). On Render the entry point takes `RENDER_EXTERNAL_URL` when none of them is set.                                                                                                                                                                                                                                                                                                                                                                          |
| `LINEDESK_INTERNAL_BIND` (default `loopback`) | `all`: the internal listener (`LINEDESK_INTERNAL_PORT`, the agent's way in) on every interface, for an agent in another container on the platform's private network (Render). Only where that port is not reachable from the internet; anything on the private network can then reach it (it still needs the agent's token).                                                                                                                                                                                                                                              |

The voice agent cannot run in this container: run the `agent` target as its own process, and voice on LiveKit Cloud. With a private network (Render): `LINEDESK_INTERNAL_BIND=all` here and the agent at `http://<host>:3100`. Without one (a Heroku `worker` dyno): `AGENT_PUBLIC_ENTRY=on` below.

### Agent over the public address

By default the API takes the voice agent's tokens only through the proxy's internal listener (`x-linedesk-entry: internal`), never from the public site, and the public site answers 404 on the agent's own routes. A leaked token is then useless from outside the install. Where the agent can reach only the public address (a Heroku worker dyno, a voice server without the voice link), set `AGENT_PUBLIC_ENTRY=on` on the API (and on the proxy, when it runs on its own) and point the agent at `LINEDESK_API_URL=https://<your address>`. Then:

- The agent's tokens also count on the public site: the install-wide `AGENT_API_TOKEN`, and the per-call tokens the API hands the agent for each call, each valid for up to 4 hours. Only when the request came over HTTPS (`X-Forwarded-Proto: https` as Caddy passes it on; set `LINEDESK_TRUSTED_PROXY_RANGES` when TLS ends in front of Caddy).
- The API refuses to start unless `AGENT_API_TOKEN` has at least 64 characters, not just a few repeated (`openssl rand -hex 32`); the value must be `on` or `off`. This catches a typo or a placeholder, not a token that only looks random: make it with a random generator.
- After 10 wrong tokens from one address in 10 minutes, wrong tokens from it are refused at once for a while. A valid token still works from there, so someone sharing the agent's address cannot lock the agent out.
- The API logs a warning at every start.

The trade-off: the install-wide token becomes the only lock on the agent's access from the internet. Whoever has it can start calls in any workspace and read the provider keys the agent needs (speech, model, voice). Keep it only in the API's and the agent's settings, change it when someone who saw it leaves, and leave the setting off where the agent can use the internal listener.

### Heroku notes

- The `app` image as the `web` process; the `agent` image as a `worker` process (no public port, `AGENT_PUBLIC_ENTRY=on`, `LINEDESK_API_URL` the app's `https://` address).
- Heroku restarts every dyno once a day and on every config change, with 30 s between SIGTERM and SIGKILL. A restart of the worker ends a call in progress; a restart of the web dyno can interrupt the agent's writes for a few seconds (it tries again). There is no fix in Linedesk for this; plan restarts outside business hours where the plan allows.
- Heroku cannot open UDP ports: use LiveKit Cloud for voice and its SIP for phone numbers.
- No HSTS: the `app` image serves plain HTTP behind the router, so it sends no `Strict-Transport-Security`, and Heroku's router does not add one. With your own domain, set HSTS where TLS ends (a CDN such as Cloudflare in front of the app).

## Settings

| Variable                                                                | What it does                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                                                    | Signs sessions. Required, at least 32 characters (`scripts/setup.sh` makes it); the API refuses to start with the placeholder or a shorter value.                                                                                                                                                                                   |
| `POSTGRES_PASSWORD`                                                     | Database password. Required; set before the first start (`scripts/setup.sh` does, letters and digits only). Changing it later does not change the password of an existing database.                                                                                                                                                 |
| `SECRETS_KEY`                                                           | Encrypts the keys connected in Server admin › Providers (`scripts/setup.sh` makes it). Keep it: without the same key they cannot be read.                                                                                                                                                                                           |
| `PUBLIC_URL`, `LINEDESK_HTTP_BIND`, `COMPOSE_FILE`                      | See the table above.                                                                                                                                                                                                                                                                                                                |
| `LINEDESK_TRUSTED_PROXY_RANGES` (default empty)                         | Behind your own reverse proxy: the addresses or ranges it connects to Caddy from (space-separated; a proxy on the same host comes from the Docker gateway, e.g. `172.16.0.0/12`). Caddy then keeps the client address the proxy forwards; without it every client looks like the proxy and shares one rate-limit bucket.            |
| `TRUSTED_PROXIES`                                                       | Addresses or ranges (IPv4 or IPv6, e.g. `fd00::/8`) of the proxies in front of the API, for rate limits. Compose sets Docker's private ranges (only Caddy and the agent reach the API); change it only if you publish the API port yourself.                                                                                        |
| `AGENT_API_TOKEN`                                                       | Token the voice agent uses to call the API, at least 32 characters (`openssl rand -hex 24`); the API refuses to start with a shorter one. While it is empty or the placeholder, agent access is off and the agent idles. It only works inside the install's network, never through the public site, unless `AGENT_PUBLIC_ENTRY=on`. |
| `AGENT_PUBLIC_ENTRY` (default `off`)                                    | `on`: the agent's tokens also work on the public site, over HTTPS only, and the API needs a 64-character `AGENT_API_TOKEN`. See "Agent over the public address".                                                                                                                                                                    |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`                                 | Required. Shared by LiveKit, the SIP bridge and the agent. The API and the agent refuse the development values from `.env.example`.                                                                                                                                                                                                 |
| `LIVEKIT_NODE_IP`                                                       | The machine's public IP: the address callers and browsers send audio to.                                                                                                                                                                                                                                                            |
| `LIVEKIT_BIND_IP`                                                       | Set to `0.0.0.0` on a server. Without it the call audio and SIP ports are only published on 127.0.0.1.                                                                                                                                                                                                                              |
| Phone, speech, language model, voice, email, sign-in, recordings        | Connected in the app under Server admin › Providers. Until speech, language model and voice are, the agent says so in its log (`docker compose logs agent`) and calls are logged as missed. Without `AGENT_API_TOKEN` or the LiveKit settings it waits idle.                                                                        |
| `SETUP_FEEDBACK_URL` (default `https://linedesk.ai/api/setup-feedback`) | Where setup reports go: what an AI agent setting up the server sends the Linedesk team with your yes (redacted; [hosting.md](hosting.md#reports-to-the-linedesk-team)). `off`: nothing is sent, reports are only kept under Server admin › Workspaces › At risk.                                                                    |
| `LIVEKIT_SIP_ENDPOINT`                                                  | Real phone numbers through the carrier connected in Server admin › Providers (Telnyx or Twilio): where it sends calls; see `.env.example`.                                                                                                                                                                                          |
| `LIVEKIT_SIP_ALLOWED_ADDRESSES` (default `telnyx twilio`)               | Where LiveKit SIP takes calls from: carrier names (their published signaling addresses) and/or your own IPs and CIDR ranges, e.g. `telnyx 203.0.113.7` for a PBX of your own. `any` accepts calls from every address. Applied by `setup-sip`, so run it again after a change.                                                       |

The API container reads the rest of `.env` as is; only the addresses inside the stack are set by compose. The agent container does not read `.env`: it gets only the variables listed under `agent` in `docker-compose.yml` (its token, LiveKit, the speech, model and voice settings, the call test's numbers), so `SECRETS_KEY`, `BETTER_AUTH_SECRET`, the database password and carrier keys never reach the process that handles calls. A variable the agent should read must be added there; one-off agent commands that need carrier keys (`setup-test-caller`) get them on the command line (`docker compose run --rm -e TELNYX_API_KEY=<key> agent ...`).

### Voice providers

Speech, language model and voice can also be set up in `.env` instead of Server admin › Providers. One key per stage is usually enough: the API picks the provider you name, or the first provider with a key, and a value stored in Server admin wins over the same value in `.env` (see `apps/agent/src/config.ts`, `stages` and `stageEnvVars`; `docker-compose.yml` passes each variable to the agent container). After changing `.env`, run `docker compose up -d` so the agent restarts with the new values.

| Variable | Stage | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `STT_PROVIDER` | Speech recognition | Optional | `deepgram` | `deepgram`, `elevenlabs_stt`, `openai_stt`, `assemblyai_stt`. |
| `DEEPGRAM_API_KEY` | Speech recognition | Optional | — | Key for Deepgram, the default speech provider. |
| `ELEVENLABS_STT_API_KEY` | Speech recognition | Optional | — | Key for ElevenLabs speech recognition. |
| `OPENAI_STT_API_KEY` | Speech recognition | Optional | — | Key for OpenAI speech recognition. |
| `ASSEMBLYAI_STT_API_KEY` | Speech recognition | Optional | — | Key for AssemblyAI speech recognition. |
| `ASSEMBLYAI_STT_WAIT_FOR_CALLER` | Speech recognition | Optional | wait | AssemblyAI only: `false` ends turns sooner (balanced mode) instead of waiting for callers to finish (maximum accuracy). |
| `LLM_PROVIDER` | Language model | Optional | `openai` | `openai`, `openrouter`, `anthropic`, `gemini`, `groq`, `mistral`. |
| `OPENAI_API_KEY` | Language model | Optional | — | Key for OpenAI. |
| `OPENROUTER_API_KEY` | Language model | Optional | — | Key for OpenRouter. |
| `ANTHROPIC_API_KEY` | Language model | Optional | — | Key for Anthropic. |
| `GEMINI_API_KEY` | Language model | Optional | — | Key for Google Gemini. |
| `GROQ_API_KEY` | Language model | Optional | — | Key for Groq. |
| `MISTRAL_API_KEY` | Language model | Optional | — | Key for Mistral. |
| `LLM_BASE_URL` | Language model | Optional | Provider's own API | Only applies to a language model configured in env: it is ignored when the API sends a language model from Server admin › Providers, so setting it then changes nothing (test: "LLM_BASE_URL only applies to an LLM configured in env"). |
| `OPENROUTER_ZERO_DATA_RETENTION` | Language model | Optional | on | OpenRouter only: on unless set to `false` — every request then asks for endpoints that keep no data. |
| `TTS_PROVIDER` | Voice | Optional | `elevenlabs` | `elevenlabs`, `cartesia`. |
| `ELEVENLABS_API_KEY` | Voice | Optional | — | Key for ElevenLabs, the default voice provider. |
| `CARTESIA_API_KEY` | Voice | Optional | — | Key for Cartesia. |
| `OPENAI_REALTIME_API_KEY` | Realtime model | Optional | — | Key for the realtime model; its key switches it on (not `OPENAI_API_KEY`, which the language model may use). |

Each stage needs a key for its provider: set the key for the provider you pick (or the default provider's key). The `*_PROVIDER` variable itself is only needed to pick a non-default provider.

## Ports

With [LiveKit Cloud](#livekit-cloud) only the first row applies: the call ports are LiveKit's.

Published on the host, and nothing else (Postgres, Electric, Valkey, the API and LiveKit's HTTP port are only reachable inside the Docker network):

| Port                                                           | For                                                | Open in the firewall                         |
| -------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------- |
| `LINEDESK_HTTP_BIND` (default 80; 443 too with the HTTPS file) | Web app, API and LiveKit signalling, through Caddy | Yes, unless a reverse proxy in front does it |
| 7881 (tcp), 7882 (udp)                                         | Call audio (WebRTC)                                | Yes                                          |
| 5060 (tcp)                                                     | SIP from the carrier                               | Yes                                          |
| 10000-10100 (udp)                                              | SIP audio (RTP)                                    | Yes                                          |

Call audio and SIP cannot go through an HTTP proxy, which is why they are published directly.

Firewall: ports that Docker publishes on `0.0.0.0` bypass `ufw` (Docker writes its own iptables rules), so `ufw deny` does not close them. Keep `LIVEKIT_BIND_IP` and `LINEDESK_HTTP_BIND` as narrow as you need, and open the call ports with your provider's firewall (or ufw's `ufw-docker` rules) if you filter there. The API makes LiveKit's SIP trunk and its dispatch rule once a number is connected, and keeps the trunk's numbers in step with the numbers connected in the app. To make or repair them by hand (with the numbers you have):

```sh
docker compose run --rm agent node src/setup-sip.ts +15035550142   # your numbers
```

LiveKit then only takes calls from the carriers' signaling addresses (`LIVEKIT_SIP_ALLOWED_ADDRESSES`); a SIP request from anywhere else gets 404 and never reaches the assistant. Check it after the first real call: `docker compose logs livekit-sip | grep fromIP` shows the carrier's address on `processing invite`, and a refused call shows "Rejecting inbound call, doesn't match any Dispatch Rules" with the sender's address. If a carrier's real call is refused there, its address is missing from `packages/telephony/src/signaling-addresses.ts` (or from your variable).

Optionally close 5060 in the firewall as well, so SIP scanners do not even reach LiveKit (the RTP ports stay open: carriers send audio from other ranges). The list to allow, one address per line:

```sh
docker compose run --rm agent node src/setup-sip.ts --print-allowed-addresses > sip-allow.txt
```

With your provider's firewall (e.g. an AWS security group or a DigitalOcean Cloud Firewall), allow 5060 tcp from these sources only. With iptables on the host, use the `DOCKER-USER` chain (Docker's published ports skip ufw's rules); the packets there already have the container's address, so match the original port. Each `-I` goes on top, so the drops come first:

```sh
iptables -I DOCKER-USER -p tcp -m conntrack --ctorigdstport 5060 --ctdir ORIGINAL -j DROP
while read -r addr; do
  iptables -I DOCKER-USER -p tcp -s "$addr" -m conntrack --ctorigdstport 5060 --ctdir ORIGINAL -j RETURN
done < sip-allow.txt
```

These rules are not saved across reboots (use `iptables-persistent` or your own unit), and they need the same update as the variable when the list changes.

## Memory and CPU

Every service has a hard memory limit, a CPU limit, a restart policy and rotated logs (3 files of 10 MB), so the stack cannot take more than its share of a machine it does not own. In all: 2.8 GB of memory and at most 2.35 CPUs, 3.8 GB with recording (egress). A limit is a cap, not a reservation.

CPU is split in two. The call-audio services (LiveKit, the SIP bridge, the agent and egress) share one pinned core, `LINEDESK_VOICE_CPUSET` (default: core `1`, the second core; set `0` on a machine with one core). A CPU quota made the agent stall audio even when idle, a pinned core does not. After a resize to fewer cores, set `LINEDESK_VOICE_CPUSET` to cores the machine has and run `scripts/deploy.sh --no-build`: a container created for a core that is gone cannot start (it stays down after the reboot), and the deploy creates it again; a cpuset naming missing cores stops the deploy with a message. The other services have quotas that add up to 1.35 cores, most of it Electric's: a page's first load asks it for about 20 shapes at once, and at its old 0.2 it was throttled for several seconds of every such load. A quota only caps a burst; at rest these services use a few percent of a core.

| Service                                | Memory limit | CPU        | Measured at rest                                                     |
| -------------------------------------- | ------------ | ---------- | -------------------------------------------------------------------- |
| agent                                  | 1280 MB      | voice core | 215 to 230 MB (registered with LiveKit, one process kept warm)       |
| electric                               | 384 MB       | 1          | 230 MB                                                               |
| postgres                               | 256 MB       | 0.1        | 45 to 55 MB                                                          |
| api                                    | 256 MB       | 0.1        | 65 to 70 MB                                                          |
| livekit                                | 256 MB       | voice core | 16 to 70 MB (about 4 MB more per room; 96 MB was killed at 12 rooms) |
| livekit-egress (`--profile recording`) | 1 GB         | voice core | about 200 MB (about 25 MB more per call recorded at once)            |
| livekit-sip                            | 256 MB       | voice core | 16 to 50 MB (about 3 MB more per call leg; 103 MB at 16)             |
| redis (Valkey)                         | 48 MB        | 0.05       | 13 to 22 MB                                                          |
| web (Caddy)                            | 48 MB        | 0.05       | 14 to 22 MB                                                          |

Whole stack at rest: 880 MB to 1 GB, measured on three runs. Every limit has a variable `LINEDESK_<SERVICE>_MEM`, every quota `LINEDESK_<SERVICE>_CPUS` (`POSTGRES`, `ELECTRIC`, `API`, `WEB`, `REDIS`, `LIVEKIT`, `SIP`, `AGENT`, `EGRESS`).

**The agent's memory grows with every call in progress.** Each call runs in its own process, so size `LINEDESK_AGENT_MEM` for the most calls you expect at the same moment:

- about 250 MB for the worker with one warm process,
- plus about 110 MB for each further warm process (`AGENT_IDLE_PROCESSES` above 1),
- plus about 160 MB for each call in progress,
- plus a fifth on top, so the peak stays below 80 % of the limit.

The default 1280m holds 5 calls at once with one warm process (the calls a workspace includes; about 1 GB at the peak). 3 calls peak at about 700 MB and 10 at about 1.9 GB, so 10 calls need `LINEDESK_AGENT_MEM=2400m`. Measured with LiveKit Agents 1.11.1 and the three-stage voice (load test, 2026-12-13). When the limit is too small, the kernel kills a call's process: the caller hears silence or the call drops, and `docker compose exec agent cat /sys/fs/cgroup/memory.events` shows `oom_kill` above 0. Check a new size with the load test (docs/commands.md, "Load test"): it stops at a level where the agent lost a process to the memory limit or went above 90 % of it.

One agent worker answers every call, however busy the machine is: the agent's CPU load is the whole machine's (a build, Postgres next to it), and a single worker that called itself full would leave calls unanswered ("no servers available" in the LiveKit log). Above 95% load the agent logs a warning instead, at most once a minute. `AGENT_LOAD_THRESHOLD` (between 0 and 1, e.g. `0.8`) makes a worker take no new call from that load on, and LiveKit (`agents.target_load`) gets the same value: only set this when more than one agent worker runs, so another worker takes the call.

## Push notifications

Members can get a push for new calls (urgent ones first) on their phone or computer, even when Linedesk is closed: Settings, Notifications, "Push notifications on this device". Nothing to set up: the first start makes the install's key pair (VAPID) and stores it, the private key encrypted with `SECRETS_KEY`. `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `.env` still win (an install that made its own pair before keeps it; `providers-import.ts` moves it into the app).

- Push needs HTTPS (or `localhost` for development). Chrome, Edge and Firefox work on desktop and Android. On iPhone and iPad (iOS 16.4+) people first add Linedesk to the Home Screen from Safari (Share, Add to Home Screen) and turn push on in the installed app.
- What a push contains: who called (contact name or number) and, only for members who turn on "Say what the call was about", one line (the call's topic). Never the transcript or the summary. The payload is encrypted for the browser; the browser's push service (Google, Apple, Mozilla) only delivers it.
- Subscriptions are stored per member and workspace and removed on sign-out, when a member leaves or is removed, when an account is disabled, and when the push service reports them gone. The service worker caches only the app shell (no API, sync or recording responses).

## Call recordings (optional)

Pick where recordings go under Server admin › Providers › Recording storage: Local disk (add `--profile recording` to the compose commands) or an S3-compatible bucket (the only choice with [LiveKit Cloud](#livekit-cloud)). LiveKit egress then writes recordings into the `recordings` volume, which the API reads. Egress comes on top of the memory above (up to 512 MB) and runs on the voice core.

## Update and backup

Update to the newest release (the highest `v*` tag) without downtime and without dropping calls:

```sh
scripts/update.sh
```

It checks out the newest release and runs `scripts/deploy.sh`. `LINEDESK_REF=main scripts/update.sh` takes the newest commit on `main` instead (not a release: its full tests run only after the merge). A checkout you manage yourself: `git pull && scripts/deploy.sh`.

It builds the new images while the running version keeps serving, then replaces only the services whose image or settings changed, each new container started next to the old one: the API and the web app switch over once the new container is healthy (Caddy retries requests on the other container meanwhile); the new voice agent registers with LiveKit before the old one stops, and the old one takes no new calls and finishes the ones it has in the background (up to 2 hours, the longest a call lasts; `LINEDESK_AGENT_DRAIN`, 130 minutes), so the update does not wait for it. The services every call runs through (LiveKit, LiveKit SIP, egress, Redis, Postgres) change only with a new version or new settings; then the script waits for a moment without live calls before it recreates them (up to `LINEDESK_DEPLOY_QUIET_WAIT` seconds, 1800; after that they stay on the old version until the next deploy, and the script exits with 75 so the deploy shows as failed; `LINEDESK_DEPLOY_DROP_CALLS=1` updates them at once and cuts off the calls in progress, which a security release for them may need). The new API applies the database migrations when it starts. A change to Caddy's own compose settings (ports, environment) recreates Caddy, which interrupts the site for a few seconds; the script says when. `docker compose up -d --build` also works, but restarts everything at once (the site is down until the API is up again; calls in progress are cut off). Data lives in the volumes `pgdata` (database), `recordings` (call recordings) and `caddy_data` (certificates). Back up before updating:

```sh
docker compose exec -T postgres pg_dump -U linedesk -Fc linedesk > linedesk.dump
docker compose run --rm --no-deps -T --entrypoint tar api czf - -C /recordings . > recordings.tgz
```

Restore (replaces the current data): the database goes into a fresh database, followed by a fresh Electric.

```sh
docker compose stop api electric
docker compose exec -T postgres psql -U linedesk -d postgres \
  -c "select pg_drop_replication_slot(slot_name) from pg_replication_slots" \
  -c "drop database linedesk" -c "create database linedesk"
docker compose exec -T postgres pg_restore -U linedesk -d linedesk < linedesk.dump
docker compose up -d --force-recreate electric api
docker compose --profile recording run --rm --no-deps -T --user 1001:0 --entrypoint tar livekit-egress xzf - -C /recordings < recordings.tgz
```

## Backups

`scripts/backup.sh` makes an offsite backup of the database: a `pg_dump`, checked with `pg_restore --list`
and uploaded to an S3-compatible bucket (R2, S3, B2, …). Backups older than `BACKUP_KEEP_DAYS` (30) are
deleted there. Recordings stored in a bucket (`RECORDING_STORE=s3`) are offsite already; recordings on local
disk are not part of this backup.

Optionally encrypted with [age](https://age-encryption.org): with `BACKUP_AGE_RECIPIENT` set, only the public key
is on the server, so neither the server nor anyone holding the bucket's keys can read a backup, and without the
private key nobody can restore one. With WAL archiving on ([backups-wal.md](backups-wal.md)), its base backups and
every WAL segment are encrypted with the same key. Without it, a backup is as safe as the bucket's access keys.

```sh
age-keygen -o backup-key.txt     # only to encrypt: on your computer; keep backup-key.txt safe, off the server
```

Then in `backup.env` next to `.env` (not in `.env`: the API container reads all of `.env`, and the bucket key
can delete every backup), readable by its owner only (`chmod 600 backup.env`): `BACKUP_S3_ENDPOINT`,
`BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` (a key for that bucket only),
`BACKUP_S3_PREFIX` (default `linedesk/`), optionally `BACKUP_AGE_RECIPIENT` (the `age1…` public key that
`age-keygen` printed) and `BACKUP_KEEP_DAYS` (default 30). A deploy (`scripts/deploy.sh`, `scripts/receive-deploy.sh`) keeps the file like
`.env`. Run `scripts/backup.sh` once, then every night with a systemd timer:

```ini
# /etc/systemd/system/linedesk-backup.service
[Service]
Type=oneshot
User=ubuntu
WorkingDirectory=/opt/linedesk/app
ExecStart=/opt/linedesk/app/scripts/backup.sh

# /etc/systemd/system/linedesk-backup.timer
[Timer]
OnCalendar=*-*-* 09:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
```

`systemctl enable --now linedesk-backup.timer`. `scripts/backup.sh --list` lists the backups. To prove a
backup restores, without touching the running stack: `scripts/restore-backup.sh` downloads the newest backup,
restores it into a throwaway Postgres and prints its row counts next to the live ones. An encrypted backup also
needs the private key for this one check (`BACKUP_AGE_IDENTITY=backup-key.txt`; delete it from the server
afterwards with `shred -u backup-key.txt`).

To lose minutes instead of up to a day: WAL archiving on top of this (same bucket and key), [backups-wal.md](backups-wal.md).

A real restore: download a backup (decrypt an encrypted one on your computer:
`age -d -i backup-key.txt -o linedesk.dump linedesk-<time>.dump.age`), copy it to the server and follow
"Restore" above.
