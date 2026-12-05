---
title: Coolify
description: Deploy Linedesk on your own Coolify server as a Docker Compose resource from the public Git repository, and open the call ports Coolify does not.
topic: dev-install
order: 6
updated: 2026-12-05
---

If you already run [Coolify](https://coolify.io) on a server, you can deploy Linedesk there as a Docker Compose resource. Coolify builds the stack from the repository and routes your domain to it over HTTPS. The call ports do not go through Coolify's proxy: Linedesk publishes them on the host, and you open them in your firewall.

The server must meet the [requirements](requirements.md), with a public IPv4 address, on top of what Coolify itself uses.

## What Coolify does and what you do

| Coolify | You |
| --- | --- |
| Clones the repository, builds and starts the stack | Set the secrets and settings as environment variables |
| Routes your domain to Linedesk's Caddy and gets the certificate | Open the call ports (7881, 7882, 5060, 10000-10100) in the server's firewall |
| Redeploys on demand | Point your domain's DNS A record at the server |

## Make the secrets

Run this on any computer with `openssl` and keep the output for step 5:

```sh
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)"
echo "SECRETS_KEY=$(openssl rand -base64 32)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "ELECTRIC_SECRET=$(openssl rand -hex 24)"
echo "AGENT_API_TOKEN=$(openssl rand -hex 24)"
echo "LIVEKIT_API_KEY=API$(openssl rand -hex 6)"
echo "LIVEKIT_API_SECRET=$(openssl rand -hex 24)"
```

Keep `SECRETS_KEY`: without it, the provider keys you connect later cannot be read.

## Deploy

1. In your project, click **+ New** and pick **Public Repository**.
2. Paste `https://github.com/linedesk/linedesk` and click **Check Repository**.
3. Set **Branch** to `main`, **Build Pack** (Build strategy) to **Docker Compose**, **Base Directory** to `/` and **Docker Compose Location** to `/docker-compose.yml`. Save.
4. Under **Domains**, add your domain to the **proxy** service: `https://desk.example.com`. The proxy listens on port 80 inside the container, so the domain needs no port.
5. Under **Environment Variables**, add the secrets from above and these settings:

   ```sh
   PUBLIC_URL=https://desk.example.com
   LINEDESK_HTTP_BIND=127.0.0.1:8480
   LINEDESK_TRUSTED_PROXY_RANGES=10.0.0.0/8 172.16.0.0/12
   LIVEKIT_NODE_IP=<server public IPv4>
   LIVEKIT_BIND_IP=0.0.0.0
   LIVEKIT_SIP_USE_EXTERNAL_IP=true
   LIVEKIT_SIP_ENDPOINT=<server public IPv4>
   ```

6. Click **Deploy** and watch **Deployment Logs**. The first build takes several minutes.
7. Open **Logs** of the **api** service and find the lines after `enter this setup code`.
8. Open your domain and enter the setup code. Continue with [First admin and next steps](first-admin.md).

## Why these settings

- `PUBLIC_URL` must be exactly the address people open. Sign-in works only there.
- `LINEDESK_HTTP_BIND=127.0.0.1:8480`: Linedesk's Caddy publishes port 80 on the host by default, which Coolify's proxy already holds. On a local address it does not clash, and Coolify reaches it over the Docker network.
- `LINEDESK_TRUSTED_PROXY_RANGES`: Caddy keeps the visitor's address that Coolify's proxy forwards, so rate limits see each visitor. These are Docker's private ranges.
- `LIVEKIT_*`: call audio and SIP go straight to the server's public IP, not through a proxy. `LIVEKIT_BIND_IP=0.0.0.0` publishes their ports on every interface.

## Open the call ports

The proxy carries only HTTP. In your provider's firewall (or the server's), open 7881/tcp, 7882/udp, 5060/tcp and 10000-10100/udp. Why and which: [Requirements](requirements.md#ports); more: [Firewall and alerts](firewall.md).

## Good to know

- `main` is the newest commit, not a release. Its full tests run after each merge.
- A redeploy in Coolify restarts the whole stack at once: the site is down until the API is up again, and calls in progress are cut off. Redeploy at a quiet time. The zero-downtime `scripts/deploy.sh` is for the [Docker Compose](docker-compose.md) install.
- The voice services share one pinned CPU core, the second one by default. On a server with one core, add `LINEDESK_VOICE_CPUSET=0`.
- Store [call recordings](recordings-storage.md) in an S3-compatible bucket. Recordings on local disk need the compose profile `recording`.
- Coolify's menu names change between versions. If a name differs, see the [Coolify docs on Docker Compose](https://coolify.io/docs/knowledge-base/docker/compose).

## Related

- [Requirements](requirements.md)
- [First admin and next steps](first-admin.md)
- [Reverse proxy and Cloudflare](proxy-and-cloudflare.md)
- [Dokploy](dokploy.md)
