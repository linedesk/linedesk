# CI

What runs on a pull request and on the trunk (`main`), and how to reproduce it locally. Every job runs on GitHub-hosted
runners (`ubuntu-24.04`) unless the repository variable `CI_RUNNER` names other runners; a pull request from a fork
always runs GitHub-hosted, never on our runners or Depot. The deploys of the hosted service (Linedesk Cloud) run here too
("Deploys").

| Workflow | Trigger | Jobs |
| --- | --- | --- |
| `ci.yml` | every pull request, every push to `main`, by hand (Actions → CI → Run workflow) | `check`: install, typecheck, lint, `pnpm i18n:check` (missing translations allowed), the scrub tests, `pnpm db:check-journal` (the migrations journal's `idx` and `when` strictly increase) and the Zapier app's checks. `images`: builds the api, web and proxy images (self-hosting must work at every commit). `secrets`: gitleaks over the history of the tested commit. `shellcheck`: ShellCheck (`-x -S warning`) over `scripts/*.sh`, `docker/*.sh`, `ops/server/setup.sh` and the shell scripts in `ops/server/bin/`. |
| `tests.yml` | every push to `main`, pull requests from `autopilot/` branches (automated updates, which merge only when it passed), by hand (Actions → Tests → Run workflow) | `test`: the full test suite with Postgres, in four parallel parts. `agent ui`: the web app driven like a browser agent drives it. `report`: a red run on the default branch comments on the merged pull request (or the commit). |
| `release-checks.yml` | pull requests into `production` | `release-source`: the head must be `main` of this repository. `release-translations`: `pnpm i18n:check --complete` (docs/translations.md; a release labelled `hotfix` skips it). |
| `deploy-staging.yml` | every push to `main` (deploys once `ci.yml` of the commit passed), by hand | builds the images, then the staging server checks and deploys the commit ("Deploys"). |
| `deploy-production.yml` | a push to `production` (merging the release pull request), by hand with an existing tag | images (staging's of the same files when there are any), the release tag, then the production server checks and deploys it ("Production deploys"). |
| `zapier.yml` | after a production deploy, by hand with a tag | pushes the Zapier app when the release changed it ("Zapier"). |
| `mobile.yml`, `desktop.yml`, `ios-native.yml` | pull requests and pushes to `main` that change the apps | build and test the apps; on `main`, `mobile.yml` also uploads the store builds. |

## Branches

| Branch | What it is | How it moves |
| --- | --- | --- |
| `main` | the trunk; staging runs it | pull requests, squash-merged (the maintainers' merge queue merges them); every green commit deploys staging |
| `production` | what Linedesk Cloud runs | only a pull request `main` → `production`, merged with a merge commit; merging it deploys production |

Work on a short-lived branch and open a pull request against `main` (CONTRIBUTING.md, "Pull requests"). Before a
release, the release translation pass (docs/translations.md) brings every language up to date. The production server
deploys a commit only when it is on `production` and its files are exactly those of a commit on `main`
(`scripts/receive-release.sh`), so a release was on the trunk and ran on staging first.

## Tests

Pull requests wait only for `ci.yml` (typecheck, lint, the language check, the scrub tests, shellcheck, the images, secrets; about
a minute). The full suite runs on every push to `main`; a red run comments on the merged pull request (or on the
commit), and the maintainers fix it in a new pull request. Run the tests that touch your change locally before you open the PR:
`pnpm test`, or `pnpm --filter @linedesk/api exec vitest run <file>` (the API tests need `pnpm db:up`).

Postgres for the tests runs with `max_locks_per_transaction=1024`: the API tests' global setup creates and migrates
about 26 databases at the same time, which fails with "out of shared memory" (53200) at the default of 64. `pnpm db:up`
starts the dev Postgres that way (`docker-compose.ports.yml`). To run the API shards like CI against your own
container: `docker run -d --name <unique> -p 127.0.0.1:<free port>:5432 -e POSTGRES_USER=linedesk -e
POSTGRES_PASSWORD=linedesk -e POSTGRES_DB=linedesk_test <image of docker-compose.yml> postgres -c
max_locks_per_transaction=1024`, then `CI=true TEST_DATABASE_URL=postgres://linedesk:linedesk@127.0.0.1:<port>/linedesk_test
pnpm --filter @linedesk/api exec vitest run --shard=1/3`.

The `agent ui` job starts the dev stack with the demo data and runs `apps/web/e2e` in Chromium (Playwright): it opens
calls and contacts, runs row actions and reads their result, only by roles, names and addresses, the way a browser
agent or a screen reader finds them (docs/design-principles.md, rule 20), and checks the page's WebMCP tools. Locally:
docs/commands.md, "Agent-style browser test".

## Web bundle size

The web image build reports the entry JavaScript, all CSS and combined JavaScript/CSS sizes in bytes.
The `images` job extracts `/srv` from the already-built image and repeats the report in the job summary,
including when Docker reuses a cached build layer. It fails if the combined raw or gzip budget is exceeded.
The combined count includes lazy chunks and copied public JS/CSS (including the service worker), but not
HTML, source maps, fonts or images. Gzip sizes are summed per file, not gzip of a concatenated bundle.

Build locally with `docker build --target web -t linedesk-web .` (add `--progress=plain` to see build output).
To repeat the CI check locally without rebuilding, extract `/srv` using `docker create`, `docker cp` and
`docker rm`, then run `node scripts/web-bundle-size.mjs <extracted-directory> --check`.
The reporting helper measured 8,823,348 raw and 2,419,508 gzip bytes from a web image built with the report added
at base `9880d203`. The initial budget rounds up by roughly 5%, also allowing for the gzip estimate in
[CI job 157487712788](https://github.com/linedesk/linedesk/actions/runs/51011206713/job/157487712788) plus copied public assets.
If a change genuinely needs more space, update the
single budget line in `scripts/web-bundle-size.mjs` and explain the increase and fresh measurement in the PR.
Run `node --test scripts/web-bundle-size.test.mjs` for the measurement and threshold tests.

## Deploys

Staging and production run the images the workflows build (`docker buildx bake -f docker-bake.hcl` on GitHub's runners,
pushed to GHCR). The servers trust nothing the workflow sends: each deploy key's only command is a receiver that fetches this
repository itself, checks the commit, the workflow run and the image digests, and pulls the images by digest
(`scripts/receive-staging.sh`, `scripts/receive-release.sh`; their tests run in `ci.yml`).

The secrets live in GitHub environments, never in the files, and only the branch named below can use each one:

| Environment | Branch | Used by | Secrets (S) and variables (V) |
| --- | --- | --- | --- |
| `staging` | `main` | `deploy-staging.yml` (`images`, `deploy`) | S: `STAGING_DEPLOY_KEY`, `STAGING_HOST`, `STAGING_KNOWN_HOSTS`, `STAGING_VOICE_HOSTS`, `STAGING_VOICE_KNOWN_HOSTS`, `STAGING_URL`, `SENTRY_WEB_SOURCEMAPS_TOKEN`; V: `STAGING_RECEIVER` |
| `production` | `production` | `deploy-production.yml` (`images`, `deploy`) | S: `PRODUCTION_DEPLOY_KEY`, `PRODUCTION_HOST`, `PRODUCTION_KNOWN_HOSTS`, `PRODUCTION_VOICE_HOSTS`, `PRODUCTION_VOICE_KNOWN_HOSTS`, `SENTRY_WEB_SOURCEMAPS_TOKEN` |
| `zapier` | `main` | `zapier.yml` | S: `ZAPIER_DEPLOY_KEY`; V: `ZAPIER_APP_ID` |

Repository variables: `CI_RUNNER` (our runners for pushes and pull requests from this repository's branches),
`STAGING_MODE` (`dev`: no images). The app workflows keep their signing keys as repository secrets (pull requests
from forks never get them).

The logs of this repository are public: host lists and the staging address are secrets (masked), each voice server is
named by its number only, and the servers' own output (deploy.sh, container logs) stays in their `deploy.log`; only the
receivers' checks show in the job log.

### Production deploys

Merging the pull request `main` → `production` deploys production. The workflow picks the next patch tag (`v0.3.0` →
`v0.3.1`; a new minor or major: tag the `production` commit by hand and Run workflow with that tag), reuses staging's
images of the same files or builds them, creates the tag and sends `"<tag> <run id>"` to the server with the job's
read-only token. The server checks that the tag is on `production` with the files of a `main` commit, that the run is
`deploy-production.yml` on `production`, and waits for a maintainer's passkey OK before it pulls anything. Rollback:
Run workflow (from `production`) with an earlier tag. Exit 75: everything was updated except the call services, which
waited for a moment without calls; exit 2: refused.

### Sentry source maps

The `web` image builds of the two deploy workflows upload the web app's source maps to Sentry when
`SENTRY_WEB_SOURCEMAPS_TOKEN` is set (a BuildKit secret for that one step; the image never contains a `.map` file).
Pull request builds and self-hosted builds never get it.

### Build cache

Each deploy workflow builds with its own layer cache in GHCR (`linedesk-buildcache:<staging|production>-<service>-<ISO
week>`). A new week starts a new cache, so a poisoned layer lives at most a week; the staging cleanup deletes the
caches of earlier weeks. Run workflow of
`deploy-production.yml` with **rebuild** builds a release without staging's images.

### Zapier

`zapier.yml` pushes `integrations/zapier` after a production deploy whose release changed it, as version
`1.<minor>.<patch>` of the tag, promotes it and migrates the older versions' users. The tag must be on `production`.

## Secret scanning

The `secrets` job runs [gitleaks](https://github.com/gitleaks/gitleaks) over the whole history of the tested
commit on every pull request and push to `main` (`--log-opts=HEAD`: for a pull request that is `main` plus the
branch's own commits, never other branches). It uses gitleaks' default rules plus the exception
in `.gitleaks.toml`. The binary is pinned by version and SHA-256 in `ci.yml`; to update, change both values from the
release's `checksums.txt`.

- Fake keys in tests: put `0123456789` in the value (`'bucket-secret-0123456789'`); that is the only exception.
- Run it locally before pushing: `brew install gitleaks`, then `gitleaks git --redact --log-opts=HEAD .`
- A finding on the PR: if it is a real key, revoke it at the provider first, then remove it from the branch's
  history (squash merge alone does not remove it from the PR's commits). If it is a false positive, change the
  test value.

## Shell checks

The `shellcheck` job checks `scripts/*.sh`, `docker/*.sh`, `ops/server/setup.sh` and the shell scripts in
`ops/server/bin/` (selected by shebang, skipping non-shell tools such as `ops/server/bin/linedesk-alert-queue`) with
`shellcheck -x -P SCRIPTDIR:. -S warning`. Like `gitleaks`, the binary is pinned by version and SHA-256 in `ci.yml`
from the [ShellCheck releases](https://github.com/koalaman/shellcheck/releases).

- Run it locally before pushing (requires `shellcheck`, e.g. `apt install shellcheck` or `brew install shellcheck`):

```sh
shellcheck -x -S warning scripts/*.sh docker/*.sh ops/server/setup.sh
```

To include the shell scripts in `ops/server/bin/` while skipping non-shell tools (`linedesk-alert-queue`), match CI's
shebang filter:

```sh
shopt -s nullglob
files=(scripts/*.sh docker/*.sh ops/server/setup.sh)
for f in ops/server/bin/*; do
  [ -f "$f" ] && head -n 1 "$f" | grep -Eq '^#![[:space:]]*(/bin/(ba)?sh|/usr/bin/env[[:space:]]+(ba)?sh)([[:space:]]|$)' && files+=("$f")
done
shellcheck -x -P SCRIPTDIR:. -S warning "${files[@]}"
```

## Hardening

- `.github/CODEOWNERS`: changes to `.github/` (workflows, CODEOWNERS) and `.gitleaks.toml` request a review from a
  maintainer.
- Every `actions/checkout` sets `persist-credentials: false`, so the job token is not left in `.git/config`. No
  job pushes or fetches after the checkout; a job that needs to must pass a token explicitly.
- No workflow uses `pull_request_target`, and pull request jobs get no secrets, so a pull request from a fork runs
  with read-only access, on GitHub's runners only. A CI run of a pull request never starts a deploy
  (`deploy-staging.yml` takes only CI runs of pushes to `main` of this repository), and the deploy, Zapier and cache
  jobs run only in `linedesk/linedesk`.
