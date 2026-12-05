---
title: Vultr, Lightsail, Linode and other providers
description: Where the user data field is on Vultr, AWS Lightsail and Linode (Akamai), and how to install Linedesk on any other VPS.
topic: dev-install
order: 5
updated: 2026-12-05
---

Most VPS providers run a script on the server's first boot (user data, cloud-init). Paste the install script there and Linedesk installs itself. On a server you already have, run the [install command](install.md) over SSH instead.

## The script

```sh
#!/bin/sh
curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sh
```

Pick Ubuntu 22.04 or newer (or Debian 12 or newer), at least 2 vCPUs and 2 GB of memory (4 GB recommended), and a public IPv4 address. See [Requirements](requirements.md).

## Where to paste it

| Provider | Field | Firewall in front of a new server |
| --- | --- | --- |
| Vultr | **Additional features › Cloud-Init User-Data** | No |
| AWS Lightsail | **Add launch script**, under the blueprint (pick **Linux/Unix**, **OS Only**, **Ubuntu**) | Yes: open the ports |
| Linode (Akamai) | **Create Linode › Add User Data** | No |

On Linode, user data works only with the images and regions that support it; the Create Linode form shows **Add User Data** when it does.

## Get the address and setup code

About 15 minutes after the server starts:

```sh
ssh root@<server IP> cat /root/linedesk-setup.txt
```

On AWS Lightsail, the user is `ubuntu`, not `root`:

```sh
ssh ubuntu@<server IP> sudo cat /root/linedesk-setup.txt
```

Open the address and enter the code. Continue with [First admin and next steps](first-admin.md).

## Firewall on AWS Lightsail

Lightsail has a firewall in front of every instance. Open the instance, then **Networking › IPv4 Firewall**, and add a rule for each of the [ports](requirements.md#ports). SSH (22) is open by default. Give the instance a static IP (**Networking › Create static IP**), so its address does not change when it stops.

A cloud firewall on Vultr or Linode needs the same rules plus SSH. See [Firewall and alerts](firewall.md).

## Any other VPS

1. Create a server with Ubuntu or Debian and a public IPv4 address.
2. Sign in over SSH.
3. Run:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sudo sh
   ```

4. Open the [ports](requirements.md#ports) in the provider's firewall, if it has one.

On another Linux system, or a server that already runs other sites, use [Docker Compose](docker-compose.md).

## Good to know

- The server needs one public IPv4 address that it knows as its own or that the install can find out (it asks `api.ipify.org`). If it cannot, set `LINEDESK_PUBLIC_IP=<address>` and run the install again.
- Some providers block outgoing SMTP ports. If email does not send, see [Email](email.md).
- With your own domain: point its DNS A record at the server, then run the install again with the domain. See [Domain and HTTPS](domain-and-https.md).

## Related

- [Install with one command](install.md)
- [DigitalOcean](digitalocean.md)
- [Hetzner](hetzner.md)
- [Firewall and alerts](firewall.md)
