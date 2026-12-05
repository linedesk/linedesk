# Railway template

The definition of the Linedesk template on [Railway](https://railway.com). Railway keeps templates in its dashboard, not
in the repository, so this file is the source: create or update the template from it (Railway › Templates › New
template), and change this file in the same pull request as anything the template depends on (images, variables,
ports). How a user deploys it: [docs/help/developers/railway.md](../help/developers/railway.md).

Six services from the images of one release (all four Linedesk images on the same tag; each release moves it, and a
redeploy keeps the pinned version), in one project, talking over Railway's private network
(`<service>.railway.internal`; projects made after October 2025 resolve those names to IPv4 and IPv6). Call audio and
phone calls run on LiveKit Cloud: Railway has no public UDP ports.

| Service    | Source                                    | Public               | Volume                     |
| ---------- | ----------------------------------------- | -------------------- | -------------------------- |
| `Postgres` | `postgres:17`                             | no                   | `/var/lib/postgresql/data` |
| `electric` | `electricsql/electric:1.8.1`              | no                   | no                         |
| `api`      | `ghcr.io/linedesk/linedesk/api:v0.2.15`   | no                   | no                         |
| `web`      | `ghcr.io/linedesk/linedesk/web:v0.2.15`   | no                   | no                         |
| `proxy`    | `ghcr.io/linedesk/linedesk/proxy:v0.2.15` | yes, HTTP on port 80 | no                         |
| `agent`    | `ghcr.io/linedesk/linedesk/agent:v0.2.15` | no                   | no                         |

Postgres runs from the image, not Railway's Postgres template, because Electric needs logical replication
(`wal_level=logical`). The service names matter: the variables below refer to them.

## Variables

`${{secret(n, "alphabet")}}` makes a random value when the template is deployed. A variable with no value is asked for
on the deploy page.

### Postgres

| Variable            | Value                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------- |
| `POSTGRES_USER`     | `linedesk`                                                                            |
| `POSTGRES_DB`       | `linedesk`                                                                            |
| `POSTGRES_PASSWORD` | `${{secret(32, "abcdef0123456789")}}`                                                 |
| `PGDATA`            | `/var/lib/postgresql/data/pgdata` (a subfolder: the volume's root holds `lost+found`) |

Start command: `docker-entrypoint.sh postgres -c wal_level=logical -c shared_buffers=64MB` (the same arguments as
`docker-compose.yml`).

### electric

| Variable                   | Value                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`             | `postgres://linedesk:${{Postgres.POSTGRES_PASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/linedesk?sslmode=disable` |
| `ELECTRIC_SECRET`          | `${{secret(48, "abcdef0123456789")}}`                                                                                    |
| `ELECTRIC_USAGE_REPORTING` | `false`                                                                                                                  |
| `ELECTRIC_LISTEN_ON_IPV6`  | `true`                                                                                                                   |

### api

| Variable                                               | Value                                                                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                         | `postgres://linedesk:${{Postgres.POSTGRES_PASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/linedesk`  |
| `ELECTRIC_URL`                                         | `http://${{electric.RAILWAY_PRIVATE_DOMAIN}}:3000`                                                        |
| `ELECTRIC_SECRET`                                      | `${{electric.ELECTRIC_SECRET}}`                                                                           |
| `PORT`                                                 | `3100`                                                                                                    |
| `WEB_ORIGIN`, `BETTER_AUTH_URL`                        | `https://${{proxy.RAILWAY_PUBLIC_DOMAIN}}`                                                                |
| `TRUSTED_PROXIES`                                      | `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fd00::/8` (the proxy reaches the API over IPv4 or IPv6)          |
| `BETTER_AUTH_SECRET`                                   | `${{secret(48)}}`                                                                                         |
| `SECRETS_KEY`                                          | `${{secret(43, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/")}}=` (32 bytes, base64) |
| `AGENT_API_TOKEN`                                      | `${{secret(64, "abcdef0123456789")}}`                                                                     |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | asked: the LiveKit Cloud project's URL and key                                                            |
| `LIVEKIT_SIP_ENDPOINT`                                 | asked: the project's SIP URI without `sip:`                                                               |

Healthcheck path `/healthz`. Restart policy **Always**: the API ends itself to apply a sign-in or email change and
expects to be started again.

### web

No variables. It serves the web app on port 80.

### proxy

| Variable               | Value                                           |
| ---------------------- | ----------------------------------------------- |
| `API_HOST`             | `${{api.RAILWAY_PRIVATE_DOMAIN}}`               |
| `WEB_HOST`             | `${{web.RAILWAY_PRIVATE_DOMAIN}}`               |
| `PORT`                 | `80`                                            |
| `LINEDESK_CSP_CONNECT` | `wss://*.livekit.cloud https://*.livekit.cloud` |

Public networking: generate a Railway domain on port 80. Caddy serves plain HTTP there; Railway's edge ends TLS.
`LINEDESK_TRUSTED_PROXY_RANGES` stays empty: Railway documents no fixed range for its edge, and other services of the
project share the private network. The internal listener (3100, for the agent) is reachable only on the private network.
Known limit: without a trusted edge, Caddy sees Railway's edge as the client, so all visitors share one rate-limit
bucket.

### agent

| Variable                                               | Value                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `AGENT_API_TOKEN`                                      | `${{api.AGENT_API_TOKEN}}`                                                             |
| `LINEDESK_API_URL`                                     | `http://${{proxy.RAILWAY_PRIVATE_DOMAIN}}:3100`                                        |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | `${{api.LIVEKIT_URL}}`, `${{api.LIVEKIT_API_KEY}}`, `${{api.LIVEKIT_API_SECRET}}`      |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`                  | `900`: a deploy waits up to 15 minutes for running calls before it stops the old agent |

Restart policy **Always** (the agent restarts itself to pick up new LiveKit settings). Memory: at least 1 GB.

## Deploy button

Once the template is published, its page gives the button:

```md
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/<template code>)
```

Add it to [docs/help/developers/railway.md](../help/developers/railway.md) then; until there is a template, that
article describes the same setup by hand.
