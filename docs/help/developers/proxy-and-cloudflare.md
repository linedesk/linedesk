---
title: Reverse proxy and Cloudflare
description: Run Linedesk behind a reverse proxy you already have, or behind Cloudflare's proxy, and keep phone calls on a direct DNS-only name.
topic: dev-configure
order: 2
updated: 2026-12-05
---

Linedesk's own Caddy is the single web entry point: web app, API and LiveKit signalling. You can put another proxy in front of it: a reverse proxy you already run on the machine, or Cloudflare's proxy (orange cloud). Phone calls never go through either one.

## Behind your own reverse proxy

1. In `.env` in the install folder, let Caddy listen only on a local address, without certificates, and set the address people open:

   ```sh
   LINEDESK_HTTP_BIND=127.0.0.1:8480
   PUBLIC_URL=https://desk.brightwater.example
   ```

   Leave `docker-compose.https.yml` out of `COMPOSE_FILE`: your proxy terminates TLS.
2. Tell Caddy where your proxy connects from, so rate limits and logs see each visitor and not only the proxy. For a proxy on the same host, that is the Docker gateway range:

   ```sh
   LINEDESK_TRUSTED_PROXY_RANGES=172.16.0.0/12
   ```

3. Forward everything to Caddy. With Caddy as the outer proxy, this is all it needs:

   ```
   desk.brightwater.example {
   	reverse_proxy 127.0.0.1:8480 {
   		lb_try_duration 30s
   	}
   }
   ```

   `lb_try_duration` holds requests for the few seconds Linedesk's Caddy restarts during a rare update. Another proxy (nginx, Traefik) must pass WebSockets (LiveKit signalling under `/rtc`) and must not buffer the long-lived sync responses.
4. Apply it with `scripts/deploy.sh`, then open `PUBLIC_URL`. You see the sign-in page.

## Behind Cloudflare's proxy

1. In Cloudflare, add the A record for your name (for example `desk.brightwater.example`) with the proxy on (orange cloud).
2. Add a second A record for calls, for example `sip.brightwater.example`, to the same server IP with the proxy **off** (grey cloud, DNS only).
3. Under **SSL/TLS › Origin Server**, create an Origin CA certificate for the host of `PUBLIC_URL`. Save it on the server in a directory outside the install folder as `origin.pem` and `origin.key`:

   ```sh
   sudo mkdir -p /opt/linedesk-certs
   # paste the certificate into origin.pem and the key into origin.key, then:
   sudo chown 1000 /opt/linedesk-certs/origin.key
   sudo chmod 600 /opt/linedesk-certs/origin.key
   ```

4. Set the SSL mode to **Full (strict)**. Keep WebSockets on (Network). Cache nothing but `/assets/*`.
5. In `.env`:

   ```sh
   PUBLIC_URL=https://desk.brightwater.example
   COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml:docker-compose.cloudflare.yml
   LINEDESK_ORIGIN_CERT_DIR=/opt/linedesk-certs
   LIVEKIT_SIP_ENDPOINT=sip.brightwater.example
   ```

6. Apply it with `scripts/deploy.sh`.
7. Let only Cloudflare reach ports 80 and 443. The simplest way, in the install folder:

   ```sh
   sudo ops/server/setup.sh --cloudflare
   ```

   It allows the web ports only from Cloudflare's IPv4 and IPv6 ranges. Or turn on Authenticated Origin Pulls in Cloudflare (see the reference below).
8. Check from another machine that the server's own address does not answer. This must time out:

   ```sh
   curl -4 --resolve desk.brightwater.example:443:<server IPv4> https://desk.brightwater.example/healthz
   ```

   With IPv6 on the server, check `-6` with the IPv6 address too.

With `docker-compose.cloudflare.yml`, Caddy trusts only Cloudflare's addresses and takes the visitor's address from `CF-Connecting-IP`. With Cloudflare's IP Geolocation on, New workspace starts with the visitor's country (only the two-letter code is kept).

> **Warning:** If anyone can reach ports 80 and 443 directly, they can skip Cloudflare's protection. Docker publishes its ports past `ufw`, so `ufw deny` alone does not close them.

## Why calls need a grey-cloud name

Cloudflare's proxy only carries web traffic. The carrier sends calls by SIP (port 5060) and their audio by RTP over UDP, straight to the server's IP. So `LIVEKIT_SIP_ENDPOINT` must be a DNS-only name (or the IP itself) for the same machine, and the call audio ports stay open directly. See [Firewall](firewall.md).

## Good to know

- An Origin CA certificate lasts up to 15 years and needs no renewal. Caddy's own certificates would stop renewing once only Cloudflare reaches ports 80 and 443.
- Without `LINEDESK_TRUSTED_PROXY_RANGES` behind your own proxy, every visitor looks like the proxy and shares one rate-limit bucket.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#three-ways-to-put-it-on-the-web) and [hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#your-own-domain).

## Related

- [Domain and HTTPS](domain-and-https.md)
- [Firewall](firewall.md)
- [Phone carrier](phone-carrier.md)
- [Settings reference](settings-reference.md)
