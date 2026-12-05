---
title: Architecture
description: How Linedesk is built: the action registry, the local-first web app, the API, the voice agent, telephony adapters and Postgres.
topic: dev-contribute
order: 2
updated: 2026-12-05
---

Linedesk is a TypeScript monorepo (pnpm and Turborepo). A caller reaches a LiveKit room, the voice agent answers, and every call becomes a row in Postgres that the web app shows at once. This page is the short version; the full one is [docs/architecture.md](https://github.com/linedesk/linedesk/blob/main/docs/architecture.md).

## Overview

```
Caller ──phone──▶ Linedesk number (Telnyx, Twilio or your own phone system)
                        │ SIP
                        ▼
                 LiveKit SIP ──▶ LiveKit room (one per call)
                                   caller + voice agent (LiveKit Agents)
                                        │ tools = registry actions
                                        ▼
Web app ──commands──▶ API (Hono): action registry ──▶ Postgres ◀── jobs (pg-boss)
local store + outbox ◀──reads── Electric                │
                                                        └── recordings (disk or S3)
            REST + OpenAPI · MCP server · webhooks
```

## The action registry

Every change is an action, defined once with `defineAction()` in `packages/actions`: a name, a Zod input schema, a permission, and optionally a `patch` (the optimistic change the browser applies at once). The server side lives in `apps/api` (a declarative patch becomes a workspace-scoped update; other actions get a handler in `apps/api/src/handlers.ts`).

From that one definition Linedesk gets:

- the web app's mutation and its ⌘K entry,
- `POST /v1/actions/<name>` and the OpenAPI file (actions marked `public: true`),
- an MCP tool with the same schema,
- a voice-agent tool, where the agent may use the action,
- a WebMCP tool in the browser.

No REST route, MCP tool, UI mutation or agent tool may bypass the registry. Every action runs with the same permission checks and lands in the command log.

## The web app: local-first

The web app (`apps/web`, a Vite React SPA) never waits on the network for a user action:

- **Writes:** an action is applied to the local store at once, kept in an IndexedDB outbox and sent in order to the API. If the server refuses, the change is rolled back with a message.
- **Reads:** Postgres rows reach the local store through a `ReadSyncAdapter`. The default is Electric, behind the API (`GET /v1/shape/<table>`), which filters every table by workspace.
- **Offline:** reads and queued writes survive a reload; a service worker serves the app.

The mobile apps (Capacitor) and the desktop app (Electron) are thin shells around the same web app.

## The API

`apps/api` is a Hono server. It serves sign-in (Better Auth, at `/api/auth/*`), the actions, read sync, the MCP server at `/mcp`, webhooks and background jobs (pg-boss). Postgres is the source of truth; the schema and migrations are in `packages/db` (Drizzle).

## The voice agent

`apps/agent` is a LiveKit Agents worker in TypeScript. For each call it joins the LiveKit room and answers with:

- a cascaded pipeline (speech recognition, a language model, a voice), each stage chosen in Server admin › Providers, or
- one realtime speech-to-speech model, as an option.

Its tools (book an appointment, take a message, transfer) are registry actions. It talks to the API only through `apps/agent/src/api-client.ts`.

## Providers behind interfaces

Vendor SDKs live only in their adapter:

- **Telephony** (`packages/telephony`): Telnyx (default), Twilio and a `dev` provider. A business's own phone system connects by SIP trunk.
- **Calendar:** Google, Microsoft, CalDAV (iCloud and others), Cal.com and Calendly.
- **Speech, language model and voice:** chosen per install; keys are stored encrypted with `SECRETS_KEY`.
- **Sync:** Electric by default, behind `ReadSyncAdapter`.

## Repository layout

| Folder | What |
| --- | --- |
| `apps/api` | API server, handlers, MCP, webhooks, jobs |
| `apps/web` | Web app |
| `apps/agent` | Voice agent and the call simulator |
| `apps/mobile`, `apps/desktop` | Phone and desktop shells |
| `packages/actions` | The action registry |
| `packages/db` | Drizzle schema and migrations |
| `packages/sync` | Local store, outbox, read sync |
| `packages/telephony` | Telephony adapters |
| `packages/i18n` | Translations |

## Good to know

- A workspace is a Better Auth organization. Every synced table has a `workspace_id`.
- `docker compose up` gives a working install at every commit; a new service needs a compose entry.
- More: [docs/api.md](https://github.com/linedesk/linedesk/blob/main/docs/api.md), [docs/webhooks.md](https://github.com/linedesk/linedesk/blob/main/docs/webhooks.md), [docs/apps.md](https://github.com/linedesk/linedesk/blob/main/docs/apps.md).

## Related

- [Local development](local-development.md)
- [Contributing](contributing.md)
- [REST API](api.md)
- [Voice servers](voice-servers.md)
