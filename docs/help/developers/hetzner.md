---
title: Hetzner
description: Create a Hetzner Cloud server that installs Linedesk on first boot, with a firewall for the call ports, in the Console or with the hcloud CLI.
topic: dev-install
order: 4
updated: 2026-12-05
---

The server installs Linedesk on its first boot. Hetzner has locations in Germany, Finland, the US (Ashburn, Hillsboro) and Singapore; pick the one closest to your callers.

## The cloud-init script

Hetzner's **Cloud config** field takes a shell script that starts with `#!`:

```sh
#!/bin/sh
curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sh
```

Or the same as cloud-config:

```yaml
#cloud-config
runcmd:
  - curl -fsSL https://raw.githubusercontent.com/linedesk/linedesk/HEAD/scripts/install.sh | sh
```

Use one of the two, not both.

## In the Hetzner Console

1. Open your project and click **Add Server**.
2. **Location**: the one closest to your callers.
3. **Image**: **Ubuntu** (22.04 or newer).
4. **Type**: a plan with at least 2 vCPUs and 4 GB of memory (2 GB is the minimum). Plan names and prices differ by location; check them on the page.
5. **Networking**: keep **Public IPv4** on. Calls need it; an IPv6-only server cannot take them.
6. **SSH key**: add yours. You cannot add one in the Console after the server is created.
7. **Firewalls**: pick the firewall from the next section, or add it later.
8. **Cloud config**: paste the script from above.
9. Click **Create & Buy now**.

About 15 minutes after the server starts, get the address and the setup code:

```sh
ssh root@<server IP> cat /root/linedesk-setup.txt
```

Open the address and enter the code. Continue with [First admin and next steps](first-admin.md).

## Firewall

A Hetzner Cloud Firewall blocks all inbound traffic that no rule allows. Create one under **Firewalls** with inbound rules (source: any IPv4 and IPv6) for SSH (22/tcp) and the [ports](requirements.md#ports). The hcloud CLI section below has the rules as JSON. To take SIP only from your carrier, see [Firewall and alerts](firewall.md).

## With the hcloud CLI

Save the shell script above as `linedesk-init.sh`, and the same firewall rules as `linedesk-rules.json`:

```json
[
  { "direction": "in", "protocol": "tcp", "port": "22", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "tcp", "port": "80", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "tcp", "port": "443", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "tcp", "port": "7881", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "udp", "port": "7882", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "tcp", "port": "5060", "source_ips": ["0.0.0.0/0", "::/0"] },
  { "direction": "in", "protocol": "udp", "port": "10000-10100", "source_ips": ["0.0.0.0/0", "::/0"] }
]
```

Then:

```sh
hcloud server-type list
hcloud firewall create --name linedesk --rules-file linedesk-rules.json
hcloud server create --name linedesk --image ubuntu-24.04 --type <server type> --location <location> \
  --ssh-key <your key name> --firewall linedesk --user-data-from-file linedesk-init.sh
```

`<location>` is for example `ash` (Ashburn), `hil` (Hillsboro), `nbg1`, `fsn1` or `hel1`. The command prints the server's IPv4 address.

## Good to know

- Hetzner blocks outgoing port 465 by default, and port 25 on new accounts. Send email over port 587 or with Resend (HTTPS). See [Email](email.md).
- With your own domain: point its DNS A record at the server, then run the install again with the domain. See [Domain and HTTPS](domain-and-https.md).
- Hetzner's S3-compatible Object Storage works for [call recordings](recordings-storage.md) and [backups](backups.md).

## Related

- [Install with one command](install.md)
- [First admin and next steps](first-admin.md)
- [Firewall and alerts](firewall.md)
- [Other providers](other-providers.md)
