---
title: Install with one command
description: Install Linedesk on a new Ubuntu or Debian server with one command, and get its address and the one-time setup code.
topic: dev-install
order: 2
updated: 2026-12-05
---

The install takes about 10 minutes on a small server. It ends with the address and a one-time setup code.

## Install

1. Get a server that meets the [requirements](requirements.md).
2. Sign in to it over SSH.
3. Run:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo sh
   ```

   With your own domain (point its DNS A record at the server first):

   ```sh
   curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo sh -s -- desk.example.com
   ```

4. Wait for the summary at the end. It is also saved in `/root/linedesk-setup.txt`:

   ```text
   Linedesk on this server
     Open:        https://203-0-113-7.sslip.io
     Setup code:  <code>   (works once, for 7 days; ...)
   ```

5. Open the address and enter the setup code. Continue with [First admin and next steps](first-admin.md).

The script is short. Read [scripts/install.sh](https://github.com/linedesk/linedesk/blob/main/scripts/install.sh) before you pipe it into a shell.

You can also run the same command as user data (cloud-init) while you create the server, so there is nothing to type later. See [DigitalOcean](digitalocean.md), [Hetzner](hetzner.md) and [other providers](other-providers.md).

## What it does

1. Installs Docker and git when they are missing. On a server with less than 4 GB of memory and no swap, it adds a 2 GB swap file, so the build does not run out of memory.
2. Downloads the newest release (the highest `v*` tag) into `/opt/linedesk`.
3. Makes `.env` with a random value for every secret (`scripts/setup.sh`), the address, the server's public IP for call audio and SIP, and HTTPS by Linedesk's own Caddy.
4. Builds and starts the stack (`docker compose up -d --build`).
5. Prints the address and the setup code.

Without a domain, the address is a free name for the server's IP (`<ip-with-dashes>.sslip.io`) with a real certificate.

## Where the files are

| Path | What |
| --- | --- |
| `/opt/linedesk` | The code, `.env` and the compose files. Run `docker compose` commands here. |
| `/opt/linedesk/.env` | Settings and secrets (readable by root only) |
| `/root/linedesk-setup.txt` | The address and the setup code from the install |
| Docker volumes | Data: `pgdata` (database), `recordings`, `caddy_data` (certificates) |

## Run it again

The install is safe to run again. It keeps the code, every secret and all data. It only changes the address when you pass a domain; everyone then signs in once more. It does not update Linedesk: use [Update](update.md) for that.

## Get the setup code again

The code works once, for 7 days, and stays the same across restarts. To print it again, or to replace it with a new one (for example, if someone else saw it):

```sh
cd /opt/linedesk
docker compose exec api node apps/api/src/setup-code.ts
docker compose exec api node apps/api/src/setup-code.ts --new
```

Once the first admin exists, there is no setup code.

## Settings for the script

Set these in front of `sh`, for example:

```sh
curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo LINEDESK_REF=main sh
```

| Variable | What it does |
| --- | --- |
| `LINEDESK_DIR` | Install folder (default `/opt/linedesk`) |
| `LINEDESK_REF` | A tag or branch instead of the newest release, for example `main` |
| `LINEDESK_REPO` | Another git URL, for example your fork |
| `LINEDESK_PUBLIC_IP` | The server's public IPv4, when the script cannot find it |

## Good to know

- The script supports Ubuntu and Debian only (it needs `apt-get`) and must run as root.
- It stops when it cannot find the server's public IPv4 address. Set `LINEDESK_PUBLIC_IP` and run it again.
- If your provider has a firewall in front of the server (AWS Lightsail has one by default), open the [ports](requirements.md#ports).
- For a server that takes real calls, add alerts, backups and firewall rules with one more command. See [Firewall and alerts](firewall.md).

## Related

- [First admin and next steps](first-admin.md)
- [Requirements](requirements.md)
- [Domain and HTTPS](domain-and-https.md)
- [Update](update.md)
