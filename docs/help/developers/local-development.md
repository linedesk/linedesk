---
title: Local development
description: Run Linedesk from a checkout on your own machine, with demo data, and simulate a call without any provider keys.
topic: dev-contribute
order: 1
updated: 2026-12-21
---

Run the API, the web app and the database from a checkout to change the code and try it at once. To run the finished product instead, see [Try it locally](try-locally.md).

## Requirements

- Node 22.18 or newer. It runs the TypeScript files directly.
- pnpm 10.
- Docker, for Postgres and Electric. On a Mac, [Colima](https://github.com/abiosoft/colima) works well.

## Set up

1. Clone the repository and install the packages:

   ```sh
   git clone https://github.com/linedesk/linedesk.git
   cd linedesk
   pnpm install
   ```

2. Make `.env` with random secrets:

   ```sh
   scripts/setup.sh
   ```

   A plain copy of `.env.example` leaves `SECRETS_KEY` empty, and then no provider key can be saved.

3. Start Postgres (port 5433) and Electric (port 3001), create the tables and add the demo data:

   ```sh
   pnpm db:up
   pnpm db:migrate
   pnpm db:seed
   ```

   `pnpm db:seed` prints the demo sign-in: Brightwater Plumbing & Heating, with assistant Maya and owner Mike Brennan.

4. Start the API (port 3100) and the web app (port 5173):

   ```sh
   pnpm dev
   ```

5. Open `http://localhost:5173` and sign in with the demo sign-in.

You see the inbox with demo calls.

## Email codes

Email sign-in codes go nowhere until email is connected under Server admin › Providers. For local development, uncomment `EMAIL_TO_LOG=true` in `.env`: the codes then show in the API log.

There is no open sign-up. Accounts come from the seed, an invitation or a server admin.

## Your own test data

Fill your own account's workspace with test data (assistant, hours, a dev number, appointment types, team and calls):

```sh
pnpm db:seed -- --user you@example.com
```

`pnpm dev:snapshot` saves the database to `~/.linedesk/dev-snapshot.dump`. A new local database then starts from it.

## Simulate a call

No phone and no provider keys needed:

```sh
pnpm --filter @linedesk/agent simulate
```

It calls the install's only Linedesk number. With more than one number, add `--to <number>`. Scenarios: `leak`, `booking`, `message`, `hangup`, for example `pnpm --filter @linedesk/agent simulate booking`. The call shows in the inbox like a phone call, but never counts as a real one.

Run the example JSON script from the repository root.

```sh
pnpm --filter @linedesk/agent simulate --file ./example-call.json
```

To talk to the assistant yourself, use **Start test call** in the assistant's settings. It needs the voice services (`pnpm voice:up`) and the agent worker (`pnpm --filter @linedesk/agent worker`), with speech, language model and voice set up under Server admin › Providers.

## Check your change

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm format <files>
```

- `pnpm typecheck` and `pnpm lint` (Biome) run in CI on every pull request.
- `pnpm test` is not run on pull requests. Run it, or only the files you touched, before you open one. The API tests need Postgres (`pnpm db:up`).
- `pnpm format` only on the files you changed, never on the whole repository.
- `pnpm i18n:check` finds missing keys and hardcoded English text.

## Change the database

1. Edit `packages/db/src/schema.ts`.
2. Run `pnpm db:generate` to write the migration.
3. Run `pnpm db:migrate`.

A migration must keep the previous release working (expand, then contract).

## Good to know

- Several checkouts at once: `scripts/dev-env.sh <name> <api-port> <web-port> >> .env` gives each one its own Postgres and Electric.
- `LINEDESK_DEV_AUTO_SIGN_IN=mike@brightwater.example:brightwater-demo` in `.env` signs the dev server in on every page load.
- To reach your local stack on a public HTTPS address (Google sign-in, passkeys, a test call from a phone), see [docs/local.md](https://github.com/linedesk/linedesk/blob/main/docs/local.md).
- Every command: [docs/commands.md](https://github.com/linedesk/linedesk/blob/main/docs/commands.md).
- Stop the containers when you are done: `sh scripts/compose-dev.sh stop` in the checkout (and `colima stop` on a Mac).

## Related

- [Architecture](architecture.md)
- [Contributing](contributing.md)
- [Try it locally](try-locally.md)
