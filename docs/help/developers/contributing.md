---
title: Contributing
description: How to report a bug, suggest a feature, open a pull request, fix a translation or report a security problem in Linedesk.
topic: dev-contribute
order: 3
updated: 2026-12-05
---

Linedesk is open source under the MIT license, and contributions are welcome: bug reports, fixes, features, providers, docs and translations. The full guide is [CONTRIBUTING.md](https://github.com/linedesk/linedesk/blob/main/CONTRIBUTING.md).

## Before you start

- **Bugs and small fixes:** open a pull request directly, or open an issue with the **Bug report** template.
- **Anything bigger** (a new feature, a new provider, a schema change): open an issue first, so that we agree on the approach before you spend time on it.
- **Questions and help with an install:** see [SUPPORT.md](https://github.com/linedesk/linedesk/blob/main/SUPPORT.md). Plans: [ROADMAP.md](https://github.com/linedesk/linedesk/blob/main/ROADMAP.md).
- **Security problems:** never in a public issue. See below.

The [Code of Conduct](https://github.com/linedesk/linedesk/blob/main/CODE_OF_CONDUCT.md) applies everywhere in the project.

## Open a pull request

1. Set up the code: see [Local development](local-development.md).
2. Make a branch from `main`.
3. Make one logical change. Add tests: new actions need tests for the handler, `apply` and the permission; new adapters need contract tests.
4. Run the checks:

   ```sh
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm format <files>
   ```

5. Check the change in the running app, not only in tests. For a UI change, add a screenshot to the pull request.
6. Open the pull request against `main`. Describe what changed, why, and how you checked it. Put product or architecture decisions under "Decisions".

CI runs `pnpm typecheck`, `pnpm lint` and the image build on every pull request. It does not run the full test suite, so run it (or the files you touched) yourself. The API tests need Postgres (`pnpm db:up`).

## How your pull request lands

The maintainers develop Linedesk in their own copy of the repository. When they accept your pull request, they apply it to that copy with your authorship and close the pull request with a comment that says so. Your change reaches `main` with the next release, and the release notes credit you.

## Code style

The rules that matter most (pull requests that go against them are sent back):

- **Every write goes through the action registry** (`defineAction()` in `packages/actions`). No REST route, MCP tool, UI mutation or agent tool may bypass it.
- **Local-first:** the web app applies changes locally and never waits on the network for a user action.
- **Providers behind interfaces:** vendor SDKs live only in their adapter.
- **Schema changes** only through Drizzle migrations (`pnpm db:generate`).
- **Self-hosting works at every commit:** `docker compose up` keeps working.
- **No secrets, keys or customer data** in code, tests or commits. In examples, use the demo business (Brightwater Plumbing & Heating in Portland, assistant Maya, owner Mike Brennan) and `555` phone numbers.
- Only erasable TypeScript syntax: no enums, namespaces or constructor parameter properties. Relative imports keep the `.ts` extension.
- Small functions, clear names, input checked with Zod at the boundaries.
- Use the product's words: Assistant (not receptionist), Remind (not snooze).

Read [docs/architecture.md](https://github.com/linedesk/linedesk/blob/main/docs/architecture.md) and [docs/design-principles.md](https://github.com/linedesk/linedesk/blob/main/docs/design-principles.md) first. See also [Architecture](architecture.md).

## Translations

English is the source. The other languages are translated before each release and improved by people.

- **In a code change:** add new text only to `packages/i18n/locales/en/` and use it with `t()`. Never edit other languages in the same pull request. Never write English text directly into the code: `pnpm i18n:check` fails on it in CI.
- **Dates, numbers and amounts** are formatted with `useFormat()`, never written into a message.
- **Fix a translation:** edit `packages/i18n/locales/<locale>/`, record it so that your wording is kept, and open a pull request:

  ```sh
  pnpm i18n:lock --by human --locale <locale> --prefix <key>
  ```

- **New language:** open an issue with the **Language request** template.

Details: [docs/translations.md](https://github.com/linedesk/linedesk/blob/main/docs/translations.md).

## Report a security problem

Report privately, never in a public issue, pull request or discussion:

- With "Report a vulnerability" on the repository's [Security tab](https://github.com/linedesk/linedesk/security/advisories/new), or
- By email to support@linedesk.ai, with "Security" in the subject.

You get a reply within 3 working days. Only the latest release gets security fixes. Test only on an install you run yourself. Details: [SECURITY.md](https://github.com/linedesk/linedesk/blob/main/SECURITY.md).

## License

Linedesk is MIT-licensed. By opening a pull request you agree that your contribution is under the same license. You keep the copyright to your work. There is no contributor license agreement and no sign-off.

## Related

- [Local development](local-development.md)
- [Architecture](architecture.md)
- [REST API](api.md)
