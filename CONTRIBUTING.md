# Contributing to Linedesk

Thanks for helping. Linedesk is the open-source AI receptionist for any small or medium-sized business, and the easiest way for agencies and MSPs to give their clients one: an assistant answers calls, sums them up and books appointments, and a keyboard-first inbox shows what needs a person.

> **How pull requests land:** the maintainers work in this repository too. When we accept your pull request, it is squash-merged into `main` here, with your authorship, and reaches Linedesk Cloud with the next release. Details: [What happens after review](#what-happens-after-review).

## Before you start

- Bugs and small fixes: open a pull request directly.
- Anything bigger (a new feature, a new provider, a schema change): open an issue first so we can agree on the approach before you spend time on it.
- Security problems: never in a public issue. See [SECURITY.md](SECURITY.md).
- Questions and help with an install: see [SUPPORT.md](SUPPORT.md). What we plan next: [ROADMAP.md](ROADMAP.md).
- Be kind. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) applies everywhere in the project.
- Maintainers: [Tim Gutberlet](https://github.com/timgutberlet) and [Janik Sauerbier](https://github.com/janik-sauerbier). They review pull requests and decide what goes in; for bigger changes, after the discussion in the issue.

## Set up

Requirements: Node 22.18 or newer (it runs the TypeScript files directly), pnpm 10, Docker.

```sh
pnpm install
scripts/setup.sh  # .env with random secrets, SECRETS_KEY included (a plain copy of .env.example leaves it empty)
pnpm db:up        # Postgres on 5433, Electric on 3001
pnpm db:migrate
pnpm db:seed      # prints the demo sign-in
pnpm dev          # API on 3100, web app on 5173
```

The demo sign-in uses a password. Email codes go nowhere until email is connected (Server admin › Providers): for local development uncomment `EMAIL_TO_LOG=true` in `.env` to print them to the API log. There is no open sign-up: people get an account through an invitation or a server admin.

Test data that every new local stack and worktree starts with: fill your account's workspace once (`pnpm db:seed -- --user you@example.com`), then `pnpm dev:snapshot`. A new database restores the snapshot (`~/.linedesk/dev-snapshot.dump`) by itself; `pnpm dev:restore --force` replaces an existing one. Details in [docs/commands.md](docs/commands.md).

Simulate a call without any provider keys: `pnpm --filter @linedesk/agent simulate` (dials the install's only number; otherwise add `--to <your Linedesk number>` or set `SIM_TO_NUMBER`). Real calls, voice and recordings: see [docs/commands.md](docs/commands.md) and [docs/architecture.md](docs/architecture.md).

## How the code is built

Read these first; pull requests that go against them are sent back:

- [docs/architecture.md](docs/architecture.md): how the system works.
- [docs/design-principles.md](docs/design-principles.md): UI rules.
- [CLAUDE.md](CLAUDE.md) (also `AGENTS.md`): conventions and the main commands (written for every contributor, human or not); all commands in [docs/commands.md](docs/commands.md).

The rules that matter most:

1. **Every write goes through the action registry** (`packages/actions`, `defineAction()`). No REST route, MCP tool, UI mutation or agent tool may bypass it.
2. **Local-first.** The web app applies changes locally and sends them through the outbox; it never waits on the network for a user action.
3. **Providers behind interfaces.** Vendor SDKs live only in their adapter (telephony, speech, language model, calendar, sync).
4. **Postgres is the source of truth.** Schema changes only through Drizzle migrations (`pnpm db:generate`).
5. **Self-hosting works at every commit.** `docker compose up` keeps working; a new service needs a compose entry and its variables in `.env.example`.
6. **No secrets, keys, customer data or internal notes** in code, tests, fixtures or commits. Use the demo business (Brightwater Plumbing & Heating) and `555` phone numbers in examples.

## Translations

English is the source; the other languages are translated before each release (with AI, screen by screen) and improved by people. In a code change, add new text only to `packages/i18n/locales/en/` and use it with `t()`; never edit other languages in the same pull request. To fix a translation, edit `packages/i18n/locales/<locale>/`, record it with `pnpm i18n:lock --by human --locale <locale> --prefix <key>` and open a pull request: your wording is kept from then on. Details, and how to ask for a new language: [docs/translations.md](docs/translations.md).

## Pull requests

- Branch from `main` and open the pull request against `main`; one logical change per pull request.
- `pnpm typecheck` and `pnpm lint` must pass (CI runs both and builds the images). Run `pnpm test` (or the files you touched) locally; CI does not run the full suite on pull requests ([docs/ci.md](docs/ci.md)). The API tests need Postgres (`pnpm db:up`).
- `pnpm format <files>` formats only the files you touched; please don't reformat unrelated code.
- New actions need tests (handler, `apply` and permission); new adapters need contract tests.
- UI changes: add a screenshot to the pull request and check the change in the running app, not only in tests.
- Describe what changed and why, and how you checked it. Product or architecture decisions go in the description under "Decisions".

### Coding agents

Agents are welcome to file issues and open pull requests, under the same rules as everyone. The app's feedback form (Help › Report a bug) has a "Copy for your agent" prompt that points here. If you are an agent:

- Search the open and closed issues and pull requests first. If one covers it, add what is new there instead of opening another.
- Use the matching issue template (bug report, feature request, ...); keep its fields.
- One topic per pull request, linked to its issue. Bigger changes: agree on the approach in the issue first.
- Run `pnpm typecheck`, `pnpm lint` and the tests of the files you touched, and say in the description what you checked and how.
- No private data in issues, pull requests or commits: no real names, phone numbers, email addresses, workspace IDs, transcripts, recordings or keys.

### What happens after review

`main` is the trunk, for the maintainers and for you alike. Once CI is green and a maintainer approved it, your pull request is squash-merged into `main` (the maintainers' merge queue does the merge, one pull request after the other), keeping your authorship. It runs on staging at once and reaches Linedesk Cloud with the next release (a merge of `main` into `production`), and the release notes credit you.

## Licence of contributions

Linedesk is MIT-licensed. By opening a pull request you agree that your contribution is licensed under the same [MIT licence](LICENSE), as GitHub's terms already say ([section D.6](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#6-contributions-under-repository-license)). You keep the copyright to your work, and you only submit code you have the right to submit. We ask for no contributor licence agreement and no sign-off.
