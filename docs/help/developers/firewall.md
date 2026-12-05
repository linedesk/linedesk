---
title: Firewall and alerts
description: The ports a Linedesk server needs, how to take SIP only from your carrier, why ufw does not close Docker ports, and email alerts.
topic: dev-run
order: 3
updated: 2026-12-05
---

Which ports a server needs: see [Requirements](requirements.md#ports). This article covers how to close the rest, restrict SIP, and get alerts.

## Ports to open

Open the ports from [Requirements](requirements.md#ports), plus SSH. With [encrypted calls](encrypted-calls.md), the server with LiveKit SIP also needs 5061 (tcp) and 80 (tcp) for its certificate.

DigitalOcean and Vultr have no firewall in front of a new server. AWS Lightsail does: add the rules under **Networking › IPv4 Firewall**. A cloud firewall anywhere else needs the same rules.

Call audio and SIP cannot go through an HTTP proxy, so they are published directly, also behind a reverse proxy or Cloudflare.

## Server setup with one command

For a server that takes real calls, `ops/server/setup.sh` adds what `docker compose` does not: email alerts, disk and memory checks, the nightly backup with its checks, security updates with a reboot at a quiet moment, and firewalls in front of Docker's ports. Run it in the install folder:

```sh
sudo ops/server/setup.sh --alert-to you@example.com
```

| Option | What it adds |
| --- | --- |
| `--alert-to <address>` | Where alerts go. Several addresses: separate them with commas. |
| `--ufw` | Only SSH reaches the host's own services. |
| `--harden-ssh` | SSH with keys only, no root login. It refuses unless a sudo user with an SSH key exists. |
| `--cloudflare` | Ports 80 and 443 only from Cloudflare, for an install behind Cloudflare's proxy. |
| `--push-url https://ntfy.sh/<topic>` | A phone push with each alert, through [ntfy](https://ntfy.sh). Pick a long random topic name. |
| `--dry-run` | Shows every file it would change and touches nothing. |

It always installs the SIP firewall: port 5060 only from the carriers' signaling addresses. Run it again after each update; it changes only what differs.

Test an alert email:

```sh
sudo /usr/local/sbin/linedesk-alert-text Test "Alerts work."
```

> **Note:** Alerts need `SMTP_URL` and `EMAIL_FROM` in `.env`, also when email is connected under [Server admin › Providers](app:admin/providers/email). The alert script cannot read the encrypted settings in the app.

Full list of checks: [ops/server/README.md](https://github.com/linedesk/linedesk/blob/main/ops/server/README.md).

## ufw does not close Docker's ports

Ports that Docker publishes on `0.0.0.0` bypass ufw: Docker writes its own iptables rules, so `ufw deny` does not close them. To limit them:

- Keep `LIVEKIT_BIND_IP` and `LINEDESK_HTTP_BIND` as narrow as you need.
- Filter in your provider's firewall, or in iptables' `DOCKER-USER` chain (below).
- With IPv6 on the host, Docker publishes 80 and 443 on IPv6 through `docker-proxy`. Those connections pass the host's `INPUT` chain (ufw), not `DOCKER-USER`.

## SIP only from your carrier (by hand)

LiveKit already refuses SIP from addresses that are not your carrier's: such a request gets 404 and never reaches the assistant. To keep SIP scanners away from LiveKit as well, close 5060 to everyone else. `ops/server/setup.sh` does this for you. By hand:

1. Write the list of addresses to allow, one per line:

   ```sh
   docker compose run --rm agent node src/setup-sip.ts --print-allowed-addresses > sip-allow.txt
   ```

2. In a cloud firewall (for example an AWS security group or a DigitalOcean Cloud Firewall), allow 5060 tcp only from these addresses. Or, with iptables on the host, use the `DOCKER-USER` chain. Each `-I` goes on top, so the drop comes first:

   ```sh
   iptables -I DOCKER-USER -p tcp -m conntrack --ctorigdstport 5060 --ctdir ORIGINAL -j DROP
   while read -r addr; do
     iptables -I DOCKER-USER -p tcp -s "$addr" -m conntrack --ctorigdstport 5060 --ctdir ORIGINAL -j RETURN
   done < sip-allow.txt
   ```

3. Keep the RTP ports (10000-10100 udp) open to all: carriers send audio from other ranges.

These iptables rules are not kept across reboots. Use `iptables-persistent` or your own systemd unit, and update them when the list changes.

Which addresses LiveKit takes calls from is set with `LIVEKIT_SIP_ALLOWED_ADDRESSES` (default `telnyx twilio`). Add your own IPs or ranges for a phone system of your own, for example `telnyx 203.0.113.7`. Run `setup-sip` again after a change.

## Alerts without ops/server

- A background check tests the provider keys every 6 hours. See [Troubleshooting](troubleshooting.md#a-provider-shows-red).
- [Server admin › Overview](app:admin/overview) shows **Ready for calls** with the state of each part.

## Good to know

- Keep Docker's default iptables firewall backend. With the nftables backend there is no `DOCKER-USER` chain, and the SIP firewall has no effect.
- Behind Cloudflare's proxy, let 80 and 443 in only from [Cloudflare's ranges](https://www.cloudflare.com/ips/), on IPv4 and IPv6, or anyone who finds the server's address skips Cloudflare. See [Proxy and Cloudflare](proxy-and-cloudflare.md).
- More detail: [self-hosting.md, Ports](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md#ports) and [hosting.md, Firewall](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#firewall).

## Related

- [Backups](backups.md)
- [Phone carrier](phone-carrier.md)
- [Encrypted calls](encrypted-calls.md)
- [Troubleshooting](troubleshooting.md)
