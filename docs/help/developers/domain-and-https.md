---
title: Domain and HTTPS
description: Put your server on your own domain with a free certificate, or use the free https name the install gives you without a domain.
topic: dev-configure
order: 1
updated: 2026-12-05
---

Linedesk needs one address that people open, on https. The one-command install gives your server a free https name at once. Later you can move it to your own domain, for example `desk.brightwater.example`.

## Without a domain: the free https name

When you run the install without a domain, it makes a name from the server's public IP on sslip.io. A server with the IP `203.0.113.7` gets `https://203-0-113-7.sslip.io`. Linedesk's own Caddy gets a real certificate for it, so you are on https from the first start.

You can keep this name. Move to your own domain when you want an address your team can remember.

## Use your own domain

1. At your DNS provider, add an A record for the name (for example `desk.brightwater.example`) that points to the server's public IPv4 address.
2. Wait until the name resolves to the server. Check it from your computer:

   ```sh
   dig +short desk.brightwater.example
   ```

3. On the server, run the install command again with the domain:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo sh -s -- desk.brightwater.example
   ```

4. Open `https://desk.brightwater.example`. You see the sign-in page with a valid certificate.

The install keeps all data, secrets and settings. It only changes the address. If the name does not point to the server yet, the install says so; Caddy gets the certificate once the DNS record is correct.

## What the install sets

You can make the same change by hand in `.env` in the install folder (`/opt/linedesk` with the one-command install):

```sh
PUBLIC_URL=https://desk.brightwater.example
COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml
```

Then apply it with `scripts/deploy.sh`.

- `docker-compose.https.yml` makes Linedesk's Caddy listen on ports 80 and 443 and get the certificate for the host of `PUBLIC_URL` itself. Ports 80 and 443 must be open, and DNS must point to the machine.
- On https, Caddy also sends the `Strict-Transport-Security` header.
- `scripts/setup.sh https://desk.brightwater.example` writes `PUBLIC_URL` for you and keeps every other value.

> **Warning:** `PUBLIC_URL` must be exactly the address people open, with `https://` and without a path. Sign-in only works on that address.

## When the address changes

- **Everyone signs in again** once.
- **Passkeys stop working.** A passkey is bound to the host name of `PUBLIC_URL`. After a change, people sign in another way (email code, password or a sign-in provider) and add a new passkey under [User settings › Sign-in & security](app:account/security). Server admins need a passkey to open Server admin: an admin who has no other way in can get a new one on the server:

  ```sh
  docker compose exec api node apps/api/src/user-passkeys.ts --remove --email <email>
  ```

  It removes that person's passkeys and prints a one-time code to add a new one.
- **Sign-in apps need the new redirect URIs.** Google, Microsoft, GitHub, Apple and OIDC apps only send people back to the addresses you added there. Copy the new ones from each provider under [Server admin › Providers › Sign-in](app:admin/providers/sign-in). See [Sign-in providers](sign-in-providers.md).

## Good to know

- Passkeys and push notifications need https (or `localhost` during development).
- Plain HTTP for a first try on your own computer needs nothing: Caddy listens on port 80 and `PUBLIC_URL` is `http://localhost`. See [Try it locally](try-locally.md).
- Behind a reverse proxy you already run, or behind Cloudflare's proxy, Caddy does not get its own certificate. See [Reverse proxy and Cloudflare](proxy-and-cloudflare.md).
- Calls do not use this address. The carrier sends calls to `LIVEKIT_SIP_ENDPOINT`, which the install sets to the server's IP.
- Deep reference: [self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#three-ways-to-put-it-on-the-web) and [hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#your-own-domain).

## Related

- [Install](install.md)
- [Reverse proxy and Cloudflare](proxy-and-cloudflare.md)
- [Sign-in providers](sign-in-providers.md)
- [Firewall](firewall.md)
