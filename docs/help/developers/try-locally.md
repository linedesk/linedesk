---
title: Try it locally
description: Run Linedesk on your own computer to try the setup, the inbox and test calls in the browser before you rent a server.
topic: dev-install
order: 9
updated: 2026-12-05
---

You can run the whole Linedesk stack on your own computer with Docker. Use it to try the setup, the inbox and test calls in the browser. Real phone calls need a [server](requirements.md).

## What works and what does not

| On your computer | |
| --- | --- |
| Setup, first admin, Server admin, providers | Works |
| The inbox, contacts, settings, the assistant | Works |
| [Test calls in the browser](../test-call.md), with your microphone | Works (needs speech, AI model and voice connected) |
| Email, once an email provider is connected | Works |
| Real phone calls to a phone number | Does not work: the carrier sends calls and audio over UDP to a public IP address |
| Claude or ChatGPT on the web as setup agent or MCP client | Does not work: they reach only a public HTTPS address. A coding agent on your computer (Claude Code, Codex) works. |
| Sign-in with Google, Microsoft or GitHub, calendar connections, web push on a phone, a test call from your phone | Needs a public HTTPS address (see below) |

## Start it

You need Docker with Compose v2.24 or newer and about 2 GB of free memory. On a Mac, [Colima](https://github.com/abiosoft/colima) works well as the Docker runtime:

```sh
brew install colima docker docker-compose
colima start --cpu 8 --memory 8
```

Then:

```sh
git clone https://github.com/linedesk/linedesk.git && cd linedesk
scripts/setup.sh
docker compose up -d --build
docker compose logs api | grep -A3 "setup code"
```

Open `http://localhost`, enter the setup code and create the first admin. See [First admin and next steps](first-admin.md).

If port 80 is taken on your computer, add these lines to `.env` and run `docker compose up -d` again:

```sh
LINEDESK_HTTP_BIND=8080
PUBLIC_URL=http://localhost:8080
```

## Give it more room

The stack's limits are sized for a small server. On a laptop that also runs other work, saving can hang because the database waits for CPU. Add `docker-compose.local.yml` last in `COMPOSE_FILE` in `.env`, then run `docker compose up -d`:

```sh
COMPOSE_FILE=docker-compose.yml:docker-compose.local.yml
```

It is sized for a Docker VM with 8 or more CPUs and 8 GB. The voice services use cores 1 to 4 there. With fewer cores (`docker info` shows the count), set the cores yourself.

## A public address for your computer

`scripts/local-public.sh` puts the local stack on a public HTTPS address through ngrok, so sign-in with Google, Microsoft or GitHub, calendar connections, passkeys and web push work as on a server. It needs an ngrok account and authtoken.

```sh
scripts/local-public.sh start
scripts/local-public.sh status
scripts/local-public.sh stop
```

While it runs, the stack works only on the ngrok address and asks for basic auth. ngrok carries HTTP only: a test call from a phone works only on the same network, and real phone calls still need a server. Details: [docs/local.md](https://github.com/linedesk/linedesk/blob/main/docs/local.md).

## Stop it

```sh
docker compose down
```

The data stays in Docker volumes for the next start. On a Mac, run `colima stop` too.

## Move to a server

Settings and keys do not move with the install. Set up the server again with the [one-command install](install.md), then stop the copy on your computer with `docker compose down`.

## Good to know

- To change the code, run the apps from a checkout instead. See [Local development](local-development.md).
- Email sign-in codes go nowhere until email is connected. Sign in with the password you set for the first admin.

## Related

- [Requirements](requirements.md)
- [Install with Docker Compose](docker-compose.md)
- [Local development](local-development.md)
- [Making a test call](../test-call.md)
