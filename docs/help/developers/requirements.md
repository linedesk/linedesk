---
title: Requirements
description: The server you need to run Linedesk with real phone calls: size, operating system, public IPv4, ports and monthly cost.
topic: dev-install
order: 1
updated: 2026-12-05
---

Linedesk runs as one Docker Compose stack on one Linux server. Real phone calls need a server with a public IPv4 address. You can try everything else on your own computer first, including test calls in the browser.

## The server

| | Minimum | Recommended |
| --- | --- | --- |
| CPU | 2 vCPUs | 2 vCPUs or more |
| Memory | 2 GB | 4 GB (call recordings, several calls at once) |
| Operating system | Ubuntu 22.04 or newer, Debian 12 or newer | |
| Network | A public IPv4 address | |

Linedesk itself uses about 1 GB of memory at rest. Each call in progress takes about 0.33 vCPU and 0.3 GB, so a 4 vCPU server answers about 9 to 12 calls at once. When you need more, move the calls to [voice servers](voice-servers.md).

The [one-command install](install.md) supports Ubuntu and Debian. On any other system with Docker (Compose v2.24 or newer), install [with Docker Compose](docker-compose.md).

## Cost

About $12 to $24 a month for the server. Any VPS provider with a public IP works. Pick the region closest to your callers.

| Provider | What to create | 2 vCPUs, 2 GB | 2 vCPUs, 4 GB (recommended) |
| --- | --- | --- | --- |
| [DigitalOcean](https://www.digitalocean.com/products/droplets) | Droplet, Basic, Regular | $18/mo | $24/mo |
| [AWS Lightsail](https://aws.amazon.com/lightsail/pricing/) | Instance, Linux, Ubuntu | $12/mo | $24/mo |
| [Vultr](https://www.vultr.com/pricing/) | Cloud Compute, Regular Performance | $15/mo | $20/mo |

List prices in November 2026; check the provider's page. On top come the providers you connect (phone carrier, speech, language model, voice, email), at their own list prices.

## A domain is optional

Without a domain, the install gets a free HTTPS name for the server's IP address, such as `203-0-113-7.sslip.io`, with a real certificate. You can switch to your own domain later. See [Domain and HTTPS](domain-and-https.md).

## Ports

Linedesk publishes only these ports on the host. Postgres, Electric, Valkey, the API and LiveKit's HTTP port stay inside the Docker network.

| Port | Protocol | For |
| --- | --- | --- |
| 80 and 443 | TCP | The web app, the API and LiveKit signalling, through Caddy |
| 7881 | TCP | Call audio in the browser (WebRTC) |
| 7882 | UDP | Call audio in the browser (WebRTC) |
| 5060 | TCP | SIP from the phone carrier |
| 10000-10100 | UDP | Phone call audio (RTP) |

Also keep SSH (22, TCP) open for yourself. If your provider puts a firewall in front of the server, allow these ports there. See [Firewall and alerts](firewall.md).

## Why not an app platform

App platforms such as Heroku, Render, Railway and Vercel cannot take phone calls with Linedesk today. The phone carrier sends each call (SIP) and its audio (RTP) to a fixed public IP address, and the audio uses a range of UDP ports. These platforms put services behind an HTTP router and do not give a whole stack public UDP ports on one address. A computer at home and a tunnel (ngrok, Cloudflare Tunnel) cannot take them either.

## Good to know

- Claude and ChatGPT on the web reach the setup only on a public HTTPS address. A coding agent on your computer (Claude Code, Codex) can set up a local install.
- A server that answers real calls holds your callers' data. Read [Your responsibilities](responsibilities.md) before you go live.
- The full reference: [docs/hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md) and [docs/self-hosting.md](https://github.com/linedesk/linedesk/blob/main/docs/self-hosting.md).

## Related

- [Install with one command](install.md)
- [Try Linedesk on your computer](try-locally.md)
- [Firewall and alerts](firewall.md)
- [Separate voice servers](voice-servers.md)
