---
title: Encrypted calls
description: Encrypt calls between your phone carrier and your server with SIP over TLS and SRTP audio.
topic: dev-run
order: 5
updated: 2026-12-05
---

By default the carrier sends calls to LiveKit SIP over TCP (port 5060) and the call audio as plain RTP. With `LIVEKIT_SIP_TLS=on`, the signalling goes over TLS (port 5061) and the audio is encrypted (SRTP), from the carrier to your server.

## Before you start

- You need a server with LiveKit SIP whose port 80 is free for the certificate. That is voice server 1 of [separate voice servers](voice-servers.md). On a single server, Caddy holds port 80, so this does not work there.
- `LIVEKIT_SIP_ENDPOINT` must be a host name in lower case, without a port, that points at the server with LiveKit SIP (DNS only, no proxy).
- Open 80 (tcp) and 5061 (tcp) on that server, besides 5060. Do not use `ops/server/setup.sh --cloudflare` there: port 80 would then take only Cloudflare.

## Turn it on

1. On the server with LiveKit SIP, add `:docker-compose.sip-tls.yml` to `COMPOSE_FILE` and set `LIVEKIT_SIP_TLS=on` in `.env`.
2. Run `scripts/deploy.sh` and `sudo ops/server/setup.sh` there. A small Caddy (`sip-cert`) gets the certificate from Let's Encrypt within a minute. The deploy changes LiveKit SIP only once the certificate is there.
3. Run `setup-sip` again for every number on that server, so the inbound trunk takes SRTP:

   ```sh
   docker compose run --rm agent node src/setup-sip.ts <all your numbers>
   ```

4. On the app server, set `LIVEKIT_SIP_TLS=on` in `.env` and run `scripts/deploy.sh`.
5. Switch the carrier. The next number you set up switches the carrier's connection, and every number on it follows:
   - Telnyx: the FQDN connection to TLS, SRTP and port 5061.
   - Twilio: the trunk to Secure, and the origination URI to `sip:<host>:5061;transport=tls`.

   To switch at once, make the same change in the carrier's portal.
6. Once every carrier account with numbers on the server is switched (the server's own account and each workspace's own Telnyx or Twilio account), set `LIVEKIT_SIP_TLS=require` on both servers and run `setup-sip` again. From then on plain RTP is refused.

While the setting is `on`, LiveKit SIP still takes plain RTP from a carrier account that is not switched yet.

> **Warning:** Switch at a quiet moment. Calls are refused for the seconds between the carrier's two changes. A number setup that fails halfway can leave the connection half switched (calls refused): set the number up again to repair it.

## Calls Linedesk places

Warm transfers, the phone call test and the forwarding check go out the same way: over TLS (5061) with SRTP once `LIVEKIT_SIP_TLS` is set. After you change `LIVEKIT_SIP_TLS` (on, or back off), run this again (the numbers replace the trunk's whole list, so pass every number):

```sh
docker compose run --rm agent node src/setup-sip.ts --outbound <all your numbers>
```

Run the command with `TELEPHONY_PROVIDER` and the credentials for your server's Telnyx or Twilio account in its environment.

Also run `setup-test-caller` again if you use the phone call test. A workspace's own-account trunk and the forwarding check's trunk are made again on their next call.

## Certificate renewal

With `ops/server/setup.sh`, the daily timer `linedesk-sip-cert` restarts LiveKit SIP at a moment without calls once the certificate is renewed. It sends an alert when the certificate is missing or ends within 14 days.

## Good to know

- LiveKit SIP checks the carrier's certificate chain on outgoing calls, but not its host name (a limit of LiveKit SIP). TLS protects the call from anyone listening on the way, not from someone who can redirect the traffic and holds any valid certificate.
- Call audio between browsers and LiveKit (WebRTC) is always encrypted. This setting is about the leg between the carrier and your server.
- More detail: [hosting.md, Encrypted calls](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#encrypted-calls-sip-over-tls-srtp).

## Related

- [Separate voice servers](voice-servers.md)
- [Firewall and alerts](firewall.md)
- [Phone carrier](phone-carrier.md)
