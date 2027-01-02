#!/usr/bin/env bash
# Tests for scripts/compose-limits.sh: the compose files as they are pass, and a service without mem_limit, or without
# cpus and cpuset, fails it. The limit is taken away by an extra compose file (`!reset null`), never in the real files.
#   bash scripts/compose-limits.test.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

# Where docker compose is missing (a runner from CI_RUNNER without Docker): skip with a notice, or fail.
on_missing_docker=skip # skip | fail

if ! docker compose version >/dev/null 2>&1; then
  echo "compose-limits: docker compose not found"
  [ "$on_missing_docker" = skip ] && { echo "skip compose-limits (on_missing_docker=skip)"; exit 0; }
  exit 1
fi

failures=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; failures=$((failures + 1)); }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# check <name> <want exit> <want in output, or empty> [extra compose file]
check() {
  local name=$1 want=$2 text=$3 status
  shift 3
  bash scripts/compose-limits.sh "$@" >"$tmp/out" 2>&1
  status=$?
  if [ "$status" = "$want" ] && { [ -z "$text" ] || grep -qF "$text" "$tmp/out"; }; then pass "$name"; else
    fail "$name (wanted exit $want${text:+ and \"$text\"}, got exit $status): $(cat "$tmp/out")"
  fi
}

check "the compose files as they are pass" 0 ""

# agent is in every file set, so every set must fail.
printf 'services:\n  agent:\n    mem_limit: !reset null\n' >"$tmp/no-mem.yml"
check "a service without mem_limit fails" 1 "agent (no mem_limit)" "$tmp/no-mem.yml"

printf 'services:\n  agent:\n    cpuset: !reset null\n    cpus: !reset null\n' >"$tmp/no-cpu.yml"
check "a service without cpus or cpuset fails" 1 "agent (no cpus or cpuset)" "$tmp/no-cpu.yml"

exit $((failures > 0))
