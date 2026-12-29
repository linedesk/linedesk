#!/usr/bin/env bash
# Tests for scripts/receive-staging.sh (the staging deploy receiver), against a throwaway repository: the request
# format, the commit on main, the workflow run, the list of image digests, and a whole deploy with stand-ins for
# GitHub and Docker (the code must come from the server's own copy, never from stdin).
#   bash scripts/receive-staging.test.sh
set -uo pipefail
cd "$(dirname "$0")" || exit 1
scripts=$PWD
# shellcheck source=scripts/receive-staging.sh
source ./receive-staging.sh
set +e # the checks exit on refusal; each runs in a subshell below

failures=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; failures=$((failures + 1)); }
# expect <accepted|refused> <name> <command...>
expect() {
  local want=$1 name=$2 got
  shift 2
  if ("$@") >/dev/null 2>&1; then got=accepted; else got=refused; fi
  [ "$got" = "$want" ] && pass "$name" || fail "$name (wanted $want, got $got)"
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com
git init --quiet -b main "$tmp/work"
g() { git -C "$tmp/work" "$@"; }
commit() { echo "$2" >"$tmp/work/$1" && g add "$1" && g commit --quiet -m "$2"; }
mkdir -p "$tmp/work/scripts"
printf '#!/bin/sh\necho "$(cat REVISION) $(cat a)" >../deployed\n' >"$tmp/work/scripts/deploy.sh"
chmod +x "$tmp/work/scripts/deploy.sh"
touch "$tmp/work/docker-compose.yml"
g add scripts docker-compose.yml
commit a one
older=$(g rev-parse HEAD)
commit a two
on_dev=$(g rev-parse HEAD)
g checkout --quiet -b feature
commit a 'not reviewed'
feature=$(g rev-parse HEAD)
g checkout --quiet main
git clone --quiet --bare "$tmp/work" "$tmp/release.git"
git --git-dir="$tmp/release.git" update-ref refs/remotes/origin/main refs/heads/main
repo=$tmp/release.git

echo "request"
expect accepted "a commit and a run id" parse_staging_request "$on_dev 123456"
expect refused "a short commit" parse_staging_request "${on_dev:0:12} 123456"
expect refused "the old request: only a short commit" parse_staging_request "${on_dev:0:12}"
expect refused "a branch name" parse_staging_request "main 123456"
expect refused "a release tag" parse_staging_request "v1.2.3 123456"
expect refused "no run id" parse_staging_request "$on_dev"
expect refused "something after the run id" parse_staging_request "$on_dev 123456 extra"
expect refused "a second line" parse_staging_request "$on_dev 123456"$'\nrm -rf /'
expect refused "shell syntax" parse_staging_request "$on_dev;id 123456"
expect refused "an empty command" parse_staging_request ""

echo "commit"
expect accepted "the newest commit on main" check_on_dev "$repo" "$on_dev"
expect accepted "an older commit on main" check_on_dev "$repo" "$older"
expect refused "a commit on another branch" check_on_dev "$repo" "$feature"
expect refused "a commit the server does not have" check_on_dev "$repo" 0000000000000000000000000000000000000000

echo "run"
# shellcheck disable=SC2034 # read by check_staging_run
RUN_ID=1
run() { # <workflow> <head sha> [event] [branch] [status]
  printf '{"path":"%s","head_sha":"%s","event":"%s","head_branch":"%s","status":"%s","head_repository":{"full_name":"%s"}}' \
    "$1" "$2" "${3:-push}" "${4:-main}" "${5:-in_progress}" "${6:-linedesk/linedesk}"
}
W=$STAGING_WORKFLOW
expect accepted "a push of the commit to main" check_staging_run "$repo" "$(run "$W" "$on_dev")" "$on_dev"
expect accepted "a CI re-run start on main" check_staging_run "$repo" "$(run "$W" "$older" workflow_run)" "$on_dev"
expect accepted "Run workflow on main" check_staging_run "$repo" "$(run "$W" "$on_dev" workflow_dispatch)" "$on_dev"
expect refused "a push of another commit" check_staging_run "$repo" "$(run "$W" "$older")" "$on_dev"
expect refused "Run workflow on a branch" \
  check_staging_run "$repo" "$(run "$W" "$feature" workflow_dispatch feature)" "$on_dev"
expect refused "the workflow at a commit not on main, named main" \
  check_staging_run "$repo" "$(run "$W" "$feature" workflow_dispatch)" "$on_dev"
expect refused "a run started by a pull request" check_staging_run "$repo" "$(run "$W" "$on_dev" pull_request)" "$on_dev"
expect refused "the production workflow" \
  check_staging_run "$repo" "$(run .github/workflows/deploy-production.yml "$on_dev")" "$on_dev"
expect refused "another workflow" check_staging_run "$repo" "$(run .github/workflows/ci.yml "$on_dev")" "$on_dev"
expect refused "no run at all" check_staging_run "$repo" '{}' "$on_dev"
expect refused "a run in another repository" \
  check_staging_run "$repo" "$(run "$W" "$on_dev" push main in_progress someone/linedesk)" "$on_dev"
expect refused "a finished run (a replay)" \
  check_staging_run "$repo" "$(run "$W" "$on_dev" push main completed)" "$on_dev"
expect refused "a queued run" check_staging_run "$repo" "$(run "$W" "$on_dev" push main queued)" "$on_dev"

echo "no rollback"
expect accepted "a newer commit than the running one" check_not_older "$repo" "$on_dev" "${older:0:12}"
expect accepted "the running commit again" check_not_older "$repo" "$on_dev" "${on_dev:0:12}"
expect refused "an older commit than the running one" check_not_older "$repo" "$older" "${on_dev:0:12}"
expect accepted "nothing running yet" check_not_older "$repo" "$older" ""
expect accepted "a running commit the server does not know" check_not_older "$repo" "$older" "abcdef123456"

echo "images"
digest() { printf 'sha256:%064d' "$1"; }
images() { # <commit> [services...]
  local commit=$1 service i=0
  shift
  printf 'commit=%s\n' "$commit"
  for service in "$@"; do i=$((i + 1)) && echo "$service=$(digest $i)"; done
}
images "$on_dev" api web proxy agent >"$tmp/good"
images "$older" api web proxy agent >"$tmp/other-commit"
images "$on_dev" api web proxy >"$tmp/missing"
{ images "$on_dev" api web proxy && echo "agent=latest"; } >"$tmp/not-a-digest"
expect accepted "the commit with a digest for every service" staging_digests "$tmp/good" "$on_dev"
expect refused "images of another commit" staging_digests "$tmp/other-commit" "$on_dev"
expect refused "a service without a digest" staging_digests "$tmp/missing" "$on_dev"
expect refused "a tag instead of a digest" staging_digests "$tmp/not-a-digest" "$on_dev"

echo "a whole deploy"
# The receiver installed next to app/ like on the server; a wrapper replaces only GitHub (fetch, API) and Docker (pull).
base=$tmp/opt
mkdir -p "$base/app"
echo 'SECRET=1' >"$base/app/.env"
cp "$scripts/receive-staging.sh" "$scripts/receive-release.sh" "$base/"
cp "$tmp/good" "$tmp/staging-images.txt"
cat >"$base/wrapper.sh" <<WRAP
#!/usr/bin/env bash
source "$base/receive-staging.sh"
fetch_dev() { [ -d "\$GIT_DIR_RELEASE" ] || git clone --quiet --bare "$tmp/work" "\$GIT_DIR_RELEASE"
  git --git-dir="\$GIT_DIR_RELEASE" update-ref refs/remotes/origin/main refs/heads/main; }
api() {
  case "\$*" in
    *"-o "*) python3 -I -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1], "w").write(sys.argv[2], "staging-images.txt")' \\
      "\$2" "$tmp/staging-images.txt" ;;
    */artifacts\?name=staging-images) echo '{"artifacts":[{"id":7,"expired":false}]}' ;;
    */actions/runs/*) cat "$tmp/run.json" ;;
  esac
}
pull_images() { cp "\$WORK/digests" "$tmp/pulled"; }
staging_main "\$@"
WRAP
receive() { # <command> <stdin>
  rm -f "$base/deployed" "$tmp/pulled"
  printf '%s' "$2" | SSH_ORIGINAL_COMMAND=$1 bash "$base/wrapper.sh" >"$tmp/out" 2>&1
}
creds=$'user=github-actions[bot]\ntoken=ghs_aaaaaaaaaaaaaaaaaaaaaaaa'
run "$W" "$on_dev" >"$tmp/run.json"
receive "$on_dev 42" "$creds"
[ "$(cat "$base/deployed" 2>/dev/null)" = "${on_dev:0:12} two" ] && pass "deploys the commit from its own copy" ||
  fail "deploys the commit from its own copy: $(cat "$tmp/out")"
[ "$(head -1 "$tmp/pulled" 2>/dev/null)" = "api $(digest 1)" ] && pass "pulls the run's digests" || fail "pulls the run's digests"
[ "$(cat "$base/app/.env")" = 'SECRET=1' ] && pass "keeps the server's .env" || fail "keeps the server's .env"
receive "$on_dev 42" "$creds"$'\n'"$(printf 'x%.0s' {1..10})"
[ -e "$base/deployed" ] && pass "ignores anything else on stdin" || fail "ignores anything else on stdin"
receive "$feature 42" "$creds"
[ ! -e "$base/deployed" ] && [ ! -e "$tmp/pulled" ] && grep -q 'not on main' "$tmp/out" &&
  pass "refuses a commit that is not on main, before pulling" || fail "refuses a branch commit: $(cat "$tmp/out")"
grep -q 'refused' "$base/deploy.log" && pass "logs the refusal" || fail "logs the refusal"
receive "${on_dev:0:12}" "$creds"
[ ! -e "$base/deployed" ] && pass "refuses the old request (archive on stdin)" || fail "refuses the old request"
receive "$on_dev 42" $'user=x\n'
[ ! -e "$base/deployed" ] && pass "refuses without a token" || fail "refuses without a token"
run "$W" "$feature" workflow_dispatch >"$tmp/run.json"
receive "$on_dev 42" "$creds"
[ ! -e "$base/deployed" ] && pass "refuses a run of a changed workflow" || fail "refuses a run of a changed workflow"
run "$W" "$on_dev" >"$tmp/run.json"
cp "$tmp/other-commit" "$tmp/staging-images.txt"
receive "$on_dev 42" "$creds"
[ ! -e "$base/deployed" ] && pass "refuses images of another commit" || fail "refuses images of another commit"
cp "$tmp/good" "$tmp/staging-images.txt"
run "$W" "$on_dev" push main completed >"$tmp/run.json"
receive "$on_dev 42" "$creds"
[ ! -e "$base/deployed" ] && grep -q 'not in progress' "$tmp/out" && pass "refuses a finished run (a replay)" ||
  fail "refuses a finished run: $(cat "$tmp/out")"
run "$W" "$older" workflow_dispatch >"$tmp/run.json"
images "$older" api web proxy agent >"$tmp/staging-images.txt"
receive "$older 43" "$creds"
[ ! -e "$base/deployed" ] && grep -q 'not rolling back' "$tmp/out" && pass "refuses to roll back to an older commit" ||
  fail "refuses to roll back: $(cat "$tmp/out")"

[ "$failures" -eq 0 ] && echo "all passed" || { echo "$failures failed"; exit 1; }
