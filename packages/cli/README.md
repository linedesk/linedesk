# Linedesk CLI

Run Linedesk actions and reads from the terminal with a personal API key (`ldp_…`). Actions go through `POST /v1/actions/<name>` and reads use the `/v1/` `GET` routes available to personal keys (see [docs/api.md](../../docs/api.md#personal-api-keys-the-cli-and-mcp-everything-the-app-does)).

## Requirements

- **Node.js 22.18+** (`packages/cli` has zero runtime dependencies and runs [bin/linedesk.ts](bin/linedesk.ts) directly via Node type stripping).
- Run from a checkout with `pnpm linedesk <command>` (add `-s` when piping JSON or `--raw` output so `pnpm` does not print its script header), or directly with `node packages/cli/bin/linedesk.ts <command>`.

## Sign in and out

Create a personal API key (`ldp_…`) in the web app under **User settings › Personal API keys** (Account settings), then sign in:

```sh
pnpm linedesk login --url https://app.example.com
```

For local development (`pnpm dev`):

```sh
pnpm linedesk login --url http://localhost:3100
```

- `login` prompts for your key without echoing it (or reads the first line of stdin when piped, or uses `LINEDESK_API_KEY` if set), checks it with `GET /v1/me`, and stores `{ url, key }` in `~/.config/linedesk/config.json` (`0600` inside a `0700` directory; honours `XDG_CONFIG_HOME`).
- Plain `http://` is allowed only for `localhost`, `127.0.0.1`, and `[::1]`; any other host must use `https://`.
- `pnpm linedesk whoami` prints your actor ID, role, permissions, and workspace details (`GET /v1/me`).
- `pnpm linedesk logout` deletes the stored config file.

### Environment variables

In scripts or CI, use `LINEDESK_URL` and `LINEDESK_API_KEY` instead of `login`:

```sh
export LINEDESK_URL=https://app.example.com
export LINEDESK_API_KEY=ldp_example
pnpm linedesk whoami
```

Non-empty `LINEDESK_URL` and `LINEDESK_API_KEY` override the values in `config.json` while keeping any stored `workspace` (unless `--workspace` is passed). `LINEDESK_URL` enforces the same `https://` rule.

## Workspaces

List the workspaces your key belongs to and pick one for a command with `--workspace <id>` (sent as `x-workspace-id`; otherwise your first workspace is used):

```sh
pnpm linedesk workspaces
pnpm linedesk call.markDone --callId call_123 --workspace ws_123
```

## Discover actions and help

```sh
pnpm linedesk actions               # list actions you may run here
pnpm linedesk actions call          # filter by text in name or description
pnpm linedesk help call.markDone    # show an action's description and fields
pnpm linedesk call.markDone --help  # same, without running anything
pnpm linedesk --help                # CLI usage (works without signing in)
```

`actions` marks read-only actions `(read)` and destructive or irreversible actions `(destructive)`.

## Run an action

Run an action directly (or with `run <action>`) and pass fields as `--field value` or `--field=value`:

```sh
pnpm linedesk call.markDone --callId call_123
pnpm linedesk contact.create --phone +15035550100 --name "Brightwater Plumbing & Heating"
```

- Values that read as JSON (`123`, `true`, `false`, `null`, arrays, objects) are parsed automatically, except fields typed strictly as strings in the schema, which stay strings (so values like phone numbers keep their text form).
- A standalone `--flag` with no value sets `true`. Use `--` before any word that starts with `--`.

### Dotted fields and `--json`

Use dots for nested fields, or pass a JSON object with `--json` (`--field` flags merge on top and override matching keys):

```sh
pnpm linedesk feedback.send --kind feature --text "Export calls as CSV." --context.version 1.0
pnpm linedesk contact.update --json '{"contactId":"ct_123","company":"Brightwater Plumbing"}' --name "Mike Brennan" --email mike@example.com
```

The CLI flags `--workspace`, `--json`, `--yes`, `--help`, `--url`, and `--raw` control the CLI itself and are excluded from the action input, except when an action declares a text field named `url`. For example, `knowledge.import --url` supplies the business website, while `login --url` selects the server.

## Destructive actions

Actions marked `(destructive)` ask `<action> cannot be undone. Run it? [y/N]` on an interactive terminal and refuse to run when stdin is not a terminal. Pass `--yes` to skip confirmation:

```sh
pnpm linedesk call.delete --callId call_123 --yes
```

## Read routes (`get` and `--raw`)

Read synced table rows through the `records.list` action (read sync at `/v1/shape` returns `403` for API keys), or call any personal-key `/v1/` `GET` route with `get` (the path must start with `/v1/`):

```sh
pnpm linedesk records.list --table calls --limit 20
pnpm linedesk get /v1/assistant/status
pnpm linedesk get /v1/admin/overview
```

Use `--raw` to write response bytes straight to stdout on HTTP 2xx instead of parsing JSON, for example when saving a call recording (`-s` keeps `pnpm`'s script header out of the file):

```sh
pnpm -s linedesk get /v1/calls/call_123/recording --raw > call_123.ogg
```
