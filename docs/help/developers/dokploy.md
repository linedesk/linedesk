---
title: Dokploy
description: Deploy Linedesk on your own Dokploy server as a Compose service from the public Git repository, and open the call ports Dokploy does not.
topic: dev-install
order: 7
updated: 2026-12-05
---

If you already run [Dokploy](https://dokploy.com) on a server, you can deploy Linedesk there as a Compose service. Dokploy builds the stack from the repository and routes your domain to it through its Traefik proxy. The call ports do not go through Traefik: Linedesk publishes them on the host, and you open them in your firewall.

The server must meet the [requirements](requirements.md), with a public IPv4 address, on top of what Dokploy itself uses.

## What Dokploy does and what you do

| Dokploy | You |
| --- | --- |
| Clones the repository, builds and starts the stack | Set the secrets and settings in **Environment** |
| Routes your domain to Linedesk's Caddy and gets the certificate | Open the call ports (7881, 7882, 5060, 10000-10100) in the server's firewall |
| Redeploys on demand or on a push webhook | Point your domain's DNS A record at the server |

Dokploy writes the **Environment** settings to a `.env` file next to the compose file. Linedesk's compose file reads that `.env`, so nothing else is needed to pass them in.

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

1. In a project, create a service and pick **Compose**, with the type **Docker Compose** (not Stack: Stack cannot build images).
2. As the provider, pick **Git**. Repository URL `https://github.com/linedesk/linedesk`, branch `main`, **Compose Path** `./docker-compose.yml`. Save.
3. Open **Domains** and click **Add Domain**: your host (`desk.example.com`), service **proxy**, container port **80**, HTTPS on with Let's Encrypt.
4. Point the domain's DNS A record at the server.
5. Open **Environment**, paste the secrets from above and these settings, and save:

   ```sh
   PUBLIC_URL=https://desk.example.com
   LINEDESK_HTTP_BIND=127.0.0.1:8480
   LINEDESK_TRUSTED_PROXY_RANGES=10.0.0.0/8 172.16.0.0/12
   LIVEKIT_NODE_IP=<server public IPv4>
   LIVEKIT_BIND_IP=0.0.0.0
   LIVEKIT_SIP_USE_EXTERNAL_IP=true
   LIVEKIT_SIP_ENDPOINT=<server public IPv4>
   ```

6. Go back to **General** and click **Deploy**. Follow the build under **Deployments**. The first build takes several minutes.
7. Open **Logs**, pick the **api** container, and find the lines after `enter this setup code`.
8. Open your domain and enter the setup code. Continue with [First admin and next steps](first-admin.md).

Use **Preview Compose** to see the file with the labels and network Dokploy adds before you deploy.

## Why these settings

- `PUBLIC_URL` must be exactly the address people open. Sign-in works only there.
- `LINEDESK_HTTP_BIND=127.0.0.1:8480`: Linedesk's Caddy publishes port 80 on the host by default, which Traefik already holds. On a local address it does not clash, and Traefik reaches it over the Docker network.
- `LINEDESK_TRUSTED_PROXY_RANGES`: Caddy keeps the visitor's address that Traefik forwards, so rate limits see each visitor. These are Docker's private ranges.
- `LIVEKIT_*`: call audio and SIP go straight to the server's public IP, not through a proxy. `LIVEKIT_BIND_IP=0.0.0.0` publishes their ports on every interface.

## Open the call ports

The proxy carries only HTTP. In your provider's firewall (or the server's), open 7881/tcp, 7882/udp, 5060/tcp and 10000-10100/udp. Why and which: [Requirements](requirements.md#ports); more: [Firewall and alerts](firewall.md).

## Good to know

- `main` is the newest commit, not a release. Its full tests run after each merge.
- A redeploy restarts the whole stack at once: the site is down until the API is up again, and calls in progress are cut off. Redeploy at a quiet time. The zero-downtime `scripts/deploy.sh` is for the [Docker Compose](docker-compose.md) install.
- The voice services share one pinned CPU core, the second one by default. On a server with one core, add `LINEDESK_VOICE_CPUSET=0`.
- Store [call recordings](recordings-storage.md) in an S3-compatible bucket. Recordings on local disk need the compose profile `recording`.
- Dokploy's menu names change between versions. If a name differs, see the [Dokploy docs on Docker Compose](https://docs.dokploy.com/docs/core/docker-compose).

## Related

- [Requirements](requirements.md)
- [First admin and next steps](first-admin.md)
- [Coolify](coolify.md)
- [Reverse proxy and Cloudflare](proxy-and-cloudflare.md)
