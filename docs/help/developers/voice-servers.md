---
title: Separate voice servers
description: Move the calls off the app server onto voice servers when one server cannot carry the calls at the same moment.
topic: dev-run
order: 4
updated: 2026-12-05
---

One server runs everything until the calls at the same moment get close to what its CPU can carry. Then move the voice part to its own servers instead of buying a bigger one. Every workspace stays on the one install.

## When

CPU is the limit, not memory. Each call in progress takes about 0.33 vCPU and 0.3 GB. A 4 vCPU server answers about 9 to 12 calls at once (measured in load tests), fewer when the web app and the database are busy too.

Signs: `ops/server/setup.sh` emails about calls lost for capacity or a busy server. See [Firewall and alerts](firewall.md).

## What runs where

| App server | Voice server 1 | Voice servers 2, 3, … (optional) |
| --- | --- | --- |
| Web app, API, Postgres, Electric, Caddy | LiveKit, the SIP bridge, egress, Valkey, an agent worker | The voice agent only |
| No SIP or call-audio port open | SIP and call-audio ports open | No published port |
| `docker-compose.voice-link.yml` | `docker-compose.yml` + `docker-compose.voice-media.yml` | `docker-compose.voice.yml` |

The carrier sends calls to voice server 1. Every agent worker registers with voice server 1's LiveKit, which hands each new call to a worker below its load threshold. The server with your customers' data opens no port to phone traffic.

Voice server 1 can also run without an agent (add `docker-compose.no-agent.yml`): it then carries only media and SIP, about 8 calls at once on 2 vCPU and 16 on 4 vCPU, and the agents run on the further voice servers.

## Before you start

- **WireGuard is required.** The servers talk only through WireGuard tunnels. The links carry the install-wide agent token and LiveKit tokens in plain HTTP; WireGuard encrypts them. `scripts/deploy.sh` refuses to start a voice link unless `LINEDESK_VOICE_LINK_IP` is a private IPv4 address of a WireGuard interface on that server.
- **Recordings go to S3-compatible storage** ([Server admin › Providers › Recording storage](app:admin/providers/recording)). Egress runs on voice server 1 and cannot write to the app server's disk.
- **Same region and provider** for all servers.
- **Docker 28 or later**, with Docker's default iptables firewall backend (not nftables).
- **Size:** voice server 1 needs about 1 vCPU more than its agent's share. An agent-only voice server with 4 vCPUs and 8 GB takes about 10 calls at once. Dedicated vCPU plans keep replies steady under load.

> **Warning:** A voice server holds install-wide secrets: the agent token works in every workspace, and a LiveKit key can join and listen to any live call. Harden it like the app server (`--harden-ssh`, `--ufw`) and run nothing else on it.

## Steps

1. **WireGuard.** On each server, install WireGuard, make a key, and set up `wg0` with one peer per other server, each with its own `/32` in `AllowedIPs` (for example app server `10.8.0.1`, voice server 1 `10.8.0.2`). Open 51820/udp only for the other servers. Make Docker start after `wg-quick@wg0`.
2. **Recordings to S3**, and move the phone setup over: copy Valkey's data to voice server 1 before its first start, or run `setup-sip` there again for every number.
3. **Voice server 1.** Docker and the same release of the code in the install folder. Its `.env` holds only what LiveKit, SIP, egress and the agent need, never the database or auth secrets: `COMPOSE_FILE=docker-compose.yml:docker-compose.voice-media.yml`, the WireGuard addresses (`LINEDESK_MAIN_HOST`, `LINEDESK_VOICE_LINK_IP`), its public IP (`LIVEKIT_NODE_IP`), the same LiveKit key and agent token as the app server, one LiveKit key per further voice server (`LINEDESK_VOICE_LIVEKIT_KEYS`) and `AGENT_LOAD_THRESHOLD=0.8`. List the other servers' WireGuard addresses in `/etc/linedesk/voice-nodes.txt`. Then run `sudo ops/server/setup.sh --alert-to you@example.com --label voice-1 --ufw --harden-ssh` and `scripts/deploy.sh`.
4. **App server.** Add `:docker-compose.voice-link.yml` to `COMPOSE_FILE`, set `LINEDESK_VOICE_LINK_IP` (its WireGuard address) and `LINEDESK_LIVEKIT_HOST` (voice server 1's), and point `LIVEKIT_SIP_ENDPOINT` at voice server 1 (DNS only, no proxy). List every voice server in `/etc/linedesk/voice-nodes.txt`. Run `sudo ops/server/setup.sh` and `scripts/deploy.sh`. Once calls work on the new setup, stop the old local call services: `docker compose stop agent`, then `docker compose rm -sf livekit-sip livekit-egress redis`. Change the SIP address at your carrier to `LIVEKIT_SIP_ENDPOINT` too.
5. **Further voice servers** (optional). `COMPOSE_FILE=docker-compose.voice.yml`, the two WireGuard addresses, the agent token, this server's own LiveKit key, `AGENT_LOAD_THRESHOLD=0.8`. Run `sudo ops/server/setup.sh --alert-to you@example.com --label voice-2 --ufw --harden-ssh`, then `scripts/deploy.sh`.
6. **Check.** Make a real call to one of your numbers. It reaches voice server 1 (`docker compose logs livekit-sip` there), an agent answers, and the recording shows up.

The full `.env` of each server and the WireGuard config: [hosting.md, Separate voice servers](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#separate-voice-servers).

## Run them

- **Updates:** update the voice servers to the same commit as the app server, right after it. `scripts/deploy.sh` works the same as on one server: no dropped calls.
- **Drain** a voice server before a reboot or an OS update: `docker compose stop agent`. The worker takes no new calls and the command returns once its last call ended. Voice server 1 carries every call's media: reboot it only at a quiet moment.
- **Remove or shut one out:** take its address out of `/etc/linedesk/voice-nodes.txt` on the app server and voice server 1, run `sudo ops/server/setup.sh` on both, and remove its WireGuard peer. Take its key out of `LINEDESK_VOICE_LIVEKIT_KEYS` and deploy voice server 1. If it may be compromised, set a new `AGENT_API_TOKEN` on every server and deploy each.

## Related

- [Requirements](requirements.md)
- [Firewall and alerts](firewall.md)
- [Encrypted calls](encrypted-calls.md)
- [Update](update.md)
