---
title: Settings reference
description: The important .env settings of a self-hosted server, grouped by install, web, voice and resources, and why provider keys belong in the app.
topic: dev-configure
order: 8
updated: 2026-12-05
---

A self-hosted server reads its settings from `/opt/linedesk/.env`. `scripts/setup.sh` makes it with a random value for every secret. These are the ones you are most likely to change. The full list with comments is [.env.example](https://github.com/linedesk/linedesk/blob/main/.env.example).

## Provider keys belong in the app

Phone carrier, speech, language model, voice, email, sign-in and recording storage are connected in the app, under [Server admin › Providers](app:admin/providers). Keys are stored there encrypted with `SECRETS_KEY`, and each has a test. `.env` holds only what the server needs before the database.

For scripted installs, every provider field also has a variable (named in [packages/actions/src/admin.ts](https://github.com/linedesk/linedesk/blob/main/packages/actions/src/admin.ts)). It applies while nothing is stored in the app; a value saved in the app wins. To move such variables into the app:

```sh
docker compose exec api node apps/api/src/providers-import.ts
```

## Apply a change

After you edit `.env`, run `scripts/deploy.sh` in `/opt/linedesk`. It replaces only the services whose settings changed, without dropping calls.

## Install and secrets

| Variable | What it does |
| --- | --- |
| `BETTER_AUTH_SECRET` | Signs sessions. At least 32 characters; the API refuses a shorter one. |
| `POSTGRES_PASSWORD` | Database password. Set before the first start. Changing it later does not change the password of an existing database. |
| `SECRETS_KEY` | Encrypts the keys saved under Server admin › Providers. Keep it: without the same key they cannot be read. |
| `AGENT_API_TOKEN` | Token the voice agent uses to call the API, at least 32 characters. Works only inside the install's network. |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Shared by LiveKit, the SIP bridge and the agent. The development values are refused. With LiveKit Cloud, Server admin › Providers › Call audio can hold them instead (with the URL and SIP endpoint); a value stored there wins. |
| `INSTANCE_ADMIN_EMAILS` | Optional: server admins by email, comma-separated, instead of the setup code. |

## Web

| Variable | What it does |
| --- | --- |
| `PUBLIC_URL` | The address people open, exactly. Sign-in and passkeys work only on it. See [Domain and HTTPS](domain-and-https.md). |
| `COMPOSE_FILE` | Which compose files run, for example `docker-compose.yml:docker-compose.https.yml` for HTTPS by Linedesk's own Caddy. |
| `LINEDESK_HTTP_BIND` | Where Caddy listens. Default: port 80. Behind your own proxy: a local address such as `127.0.0.1:8480`. |
| `LINEDESK_TRUSTED_PROXY_RANGES` | Behind your own proxy: where it connects from, so rate limits count per visitor. |
| `LINEDESK_ORIGIN_CERT_DIR` | Behind Cloudflare: the directory with `origin.pem` and `origin.key`. See [Reverse proxy and Cloudflare](proxy-and-cloudflare.md). |
| `SUPPORT_EMAIL`, `TERMS_URL`, `PRIVACY_URL` | Shown under sign-in and in the profile menu when set. |
| `FEEDBACK_EMAIL` | Where Help › Report a bug sends reports. Empty: the Linedesk team. `off`: kept only in the database. |

## Voice and calls

| Variable | What it does |
| --- | --- |
| `LIVEKIT_NODE_IP` | The server's public IP: where callers and browsers send audio. |
| `LIVEKIT_BIND_IP` | `0.0.0.0` on a server. Without it, the call ports listen only on 127.0.0.1. |
| `LIVEKIT_SIP_ENDPOINT` | Host (and port, if not 5060) the carrier sends calls to. Behind Cloudflare: a DNS-only name. |
| `LIVEKIT_SIP_ALLOWED_ADDRESSES` | Where LiveKit SIP takes calls from. Default: `telnyx twilio`. Add your own IPs, for example a phone system's. Run `setup-sip` again after a change. |
| `LIVEKIT_SIP_TLS` | `on` or `require`: SIP over TLS with encrypted audio. See [Encrypted calls](encrypted-calls.md). |
| `TELEPHONY_PROVIDER` | Empty: the carrier connected in the app. `dev`: no carrier (development). |
| `OUTBOUND_COUNTRIES` | More countries for warm transfers through the server's carrier account. See [International calls](international-calls.md). |
| `OUTBOUND_MINUTES_PER_WORKSPACE_DAY`, `OUTBOUND_MINUTES_INSTALL_DAY`, `TRANSFER_MAX_MINUTES` | Limits for transferred calls (defaults 120, 2000, 30). `0` turns transfers off. |
| `AGENT_LOAD_THRESHOLD` | Only with more than one agent worker: the CPU load at which a worker takes no new call. |

## Sign-in

| Variable | What it does |
| --- | --- |
| `AUTH_PASSWORD_ENABLED` | `false` turns password sign-in off. |
| `AUTH_PASSKEY_ENABLED` | `false` turns passkeys off. Server admin then cannot be opened while the passkey check is on. |
| `ADMIN_SECOND_FACTOR` | `off`: Server admin without the passkey check (installs without https). The API warns at every start. |
| `EMAIL_TO_LOG` | `true` prints emails and sign-in codes to the API log. Development only. |

## Memory and CPU

| Variable | What it does |
| --- | --- |
| `LINEDESK_<SERVICE>_MEM`, `LINEDESK_<SERVICE>_CPUS` | Memory limit and CPU quota per service (`POSTGRES`, `ELECTRIC`, `API`, `WEB`, `REDIS`, `LIVEKIT`, `SIP`, `AGENT`, `EGRESS`). Raise `LINEDESK_AGENT_MEM` for more calls at once. |
| `LINEDESK_VOICE_CPUSET` | The core LiveKit, SIP, the agent and egress share. Default `1`; `0` on a machine with one core. |
| `COMPOSE_PROFILES` | `recording` starts LiveKit egress for call recordings. See [Recording storage](recordings-storage.md). |

## Ports

See [Requirements](requirements.md#ports) for the ports and [Firewall](firewall.md) for how to close the rest.

## Good to know

- The API container reads all of `.env`. The voice agent gets only the variables listed under `agent` in `docker-compose.yml`, so the secrets and carrier keys never reach the process that handles calls.
- `scripts/setup.sh` is safe to run again: it keeps every value that is set. `scripts/setup.sh --check` prints what is still missing for a first answered call.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#settings).

## Related

- [Install](install.md)
- [Domain and HTTPS](domain-and-https.md)
- [Firewall](firewall.md)
- [Update](update.md)
