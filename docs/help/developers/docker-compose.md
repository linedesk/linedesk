---
title: Install with Docker Compose
description: Run Linedesk on any machine with Docker: clone the repository, make the settings, start the stack and read the setup code.
topic: dev-install
order: 8
updated: 2026-12-05
---

Install Linedesk by hand on any machine with Docker, for example a server that is not Ubuntu or Debian, or one that already runs other sites behind a reverse proxy. The [one-command install](install.md) does these same steps for you on Ubuntu and Debian.

## What you need

- Docker with Compose v2.24 or newer.
- About 2 GB of free memory.
- At least 2 CPU cores. The voice services run on the second core by default; on a machine with one core, set `LINEDESK_VOICE_CPUSET=0` in `.env`.
- For real phone calls: a public IPv4 address and the [ports](requirements.md#ports) open.

Data stays in Docker named volumes; nothing is written elsewhere.

## Install

1. Clone the repository:

   ```sh
   git clone https://github.com/linedesk/linedesk.git /opt/linedesk && cd /opt/linedesk
   ```

2. Make `.env` with a random value for every secret. Pass the address people will open:

   ```sh
   scripts/setup.sh https://desk.example.com
   ```

   Without an address, it is `http://localhost`.

3. Choose how the stack reaches the web (see the next section) and set those lines in `.env`.
4. For real phone calls, add the server's public IP to `.env`:

   ```sh
   LIVEKIT_NODE_IP=<server public IPv4>
   LIVEKIT_BIND_IP=0.0.0.0
   LIVEKIT_SIP_USE_EXTERNAL_IP=true
   LIVEKIT_SIP_ENDPOINT=<server public IPv4>
   ```

5. Build and start:

   ```sh
   docker compose up -d --build
   ```

6. Read the setup code from the log:

   ```sh
   docker compose logs api | grep -A3 "setup code"
   ```

7. Open the address and enter the setup code. Continue with [First admin and next steps](first-admin.md).

`scripts/setup.sh` is safe to run again: it keeps every value that is set and only fills empty secrets.

## Three ways to put it on the web

| Way | In `.env` |
| --- | --- |
| Plain HTTP (trying it out) | Nothing. Caddy listens on port 80. Another port: `LINEDESK_HTTP_BIND=8080` and `PUBLIC_URL=http://localhost:8080`. |
| HTTPS by Linedesk's own Caddy | `COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml` and `PUBLIC_URL=https://desk.example.com`. Caddy listens on 80 and 443 and gets the certificate itself. DNS must point at the machine. |
| Behind a reverse proxy you already run | `LINEDESK_HTTP_BIND=127.0.0.1:8480` and `PUBLIC_URL=https://desk.example.com`. Your proxy terminates TLS and forwards everything to `127.0.0.1:8480`. |

`PUBLIC_URL` must be exactly the address people open: sign-in works only there. Behind Cloudflare's proxy, or with your own proxy's settings, see [Reverse proxy and Cloudflare](proxy-and-cloudflare.md).

## Check the setup

```sh
scripts/setup.sh --check
```

It lists what a first answered call still needs (email, phone carrier, answering calls, call audio). Exit code 0 means every part works.

## Useful commands

| Command | What it does |
| --- | --- |
| `docker compose ps` | Shows the services and their state |
| `docker compose logs -f api` | Follows the API log |
| `docker compose logs agent` | The voice agent's log |
| `docker compose exec api node apps/api/src/setup-code.ts` | Prints the setup code again (see [Install](install.md#get-the-setup-code-again)) |
| `scripts/update.sh` | Updates to the newest release without downtime |
| `docker compose down` | Stops the stack; the data stays in the volumes |

## Good to know

- Ports that Docker publishes on `0.0.0.0` bypass `ufw`. Open or close the call ports in your provider's firewall. See [Firewall and alerts](firewall.md).
- `docker compose up -d --build` restarts everything at once. For updates, use `scripts/update.sh`, which keeps calls running. See [Update](update.md).
- Call recordings need `COMPOSE_PROFILES=recording` in `.env`. See [Recording storage](recordings-storage.md).
- The full reference: [docs/self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md).

## Related

- [Requirements](requirements.md)
- [First admin and next steps](first-admin.md)
- [Reverse proxy and Cloudflare](proxy-and-cloudflare.md)
- [Settings reference](settings-reference.md)
