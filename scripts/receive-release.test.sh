#!/usr/bin/env bash
# Tests for the checks in scripts/receive-release.sh (the production deploy receiver), against a throwaway
# repository: the request format, the tag on production and from main, the workflow run and the list of image digests.
#   bash scripts/receive-release.test.sh
set -uo pipefail
cd "$(dirname "$0")" || exit 1
# shellcheck source=scripts/receive-release.sh
source ./receive-release.sh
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
# commit <file> <message>: every commit changes a file, so no two commits share a tree.
commit() { echo "$2" >"$tmp/work/$1" && g add "$1" && g commit --quiet -m "$2"; }
commit a one
g tag -a v1.0.0 -m release
commit a two
g checkout --quiet -b production v1.0.0
g merge --quiet --no-ff -m 'Merge main' main
g tag v1.1.0 # a lightweight tag counts too
on_prod=$(g rev-parse HEAD)
g checkout --quiet production
commit b 'pushed to production directly'
g tag -a v1.2.0 -m 'not from main'
own_change=$(g rev-parse HEAD)
g checkout --quiet main
commit a three # not merged into production yet
g tag -a v1.3.0 -m 'only on main'
dev_only=$(g rev-parse HEAD)
g checkout --quiet -b feature
commit c 'a branch'
g tag -a v9.9.9 -m forged
g checkout --quiet main
git clone --quiet --bare "$tmp/work" "$tmp/release.git"
for branch in main production; do
  git --git-dir="$tmp/release.git" update-ref "refs/remotes/origin/$branch" "refs/heads/$branch"
done
repo=$tmp/release.git

echo "request"
expect accepted "a release tag and a run id" parse_request "v1.2.3 123456"
expect accepted "a pre-release tag" parse_request "v1.2.3-rc.1 123456"
expect refused "a branch name" parse_request "production 123456"
expect refused "a commit" parse_request "$on_prod 123456"
expect refused "no run id" parse_request "v1.2.3"
expect refused "a tag that is not semver" parse_request "v1.2 123456"
expect refused "something after the run id" parse_request "v1.2.3 123456 extra"
expect refused "a second line" parse_request $'v1.2.3 123456\nrm -rf /'
expect refused "shell syntax in the tag" parse_request 'v1.2.3;id 123456'
expect refused "an empty command" parse_request ""

echo "tag"
expect accepted "an annotated tag on production and main" release_commit "$repo" v1.0.0
expect accepted "a lightweight tag on a merge of main" release_commit "$repo" v1.1.0
expect refused "a tag on a change pushed to production directly" release_commit "$repo" v1.2.0
expect refused "a tag only on main" release_commit "$repo" v1.3.0
expect refused "a tag on another branch" release_commit "$repo" v9.9.9
expect refused "a tag that does not exist" release_commit "$repo" v2.0.0
[ "$(release_commit "$repo" v1.1.0 2>/dev/null)" = "$on_prod" ] && pass "prints the tag's commit" || fail "prints the tag's commit"

echo "from main"
expect accepted "the files of a commit on main" from_dev "$repo" "$on_prod"
expect accepted "the files of the newest main commit" from_dev "$repo" "$dev_only"
expect refused "a change of its own" from_dev "$repo" "$own_change"
expect refused "the files of a commit on another branch" from_dev "$repo" "$(g rev-parse feature)"
# A history longer than a pipe buffer, matched at its newest commit: grep must still read all of git log's output,
# or git log dies of SIGPIPE and pipefail refuses every release.
long=$tmp/long.git
git init --quiet --bare "$long"
for i in $(seq 1 3000); do
  printf 'commit refs/heads/main\ncommitter t <t@e> %s +0000\ndata 1\nx\n' "$i"
  printf 'M 644 inline f\ndata %s\n%s\n' "${#i}" "$i"
done | git --git-dir="$long" fast-import --quiet
git --git-dir="$long" update-ref refs/remotes/origin/main refs/heads/main
expect accepted "the newest commit of a long history" from_dev "$long" "$(git --git-dir="$long" rev-parse refs/heads/main)"

echo "run"
# shellcheck disable=SC2034 # read by check_run
RUN_ID=1
run() { # <workflow> <head sha> [event] [branch]
  printf '{"path":"%s","head_sha":"%s","event":"%s","head_branch":"%s","status":"%s","head_repository":{"full_name":"%s"}}' \
    "$1" "$2" "${3:-push}" "${4:-production}" "${5:-in_progress}" "${6:-linedesk/linedesk}"
}
v100=$(git --git-dir="$repo" rev-parse 'v1.0.0^{commit}')
expect accepted "a push of the release commit to production" check_run "$repo" "$(run "$WORKFLOW" "$on_prod")" "$on_prod"
expect accepted "Run workflow on production for an earlier tag" \
  check_run "$repo" "$(run "$WORKFLOW" "$on_prod" workflow_dispatch)" "$v100"
expect refused "a finished run (replay)" check_run "$repo" "$(run "$WORKFLOW" "$on_prod" push production completed)" "$on_prod"
expect refused "a run in another repository" \
  check_run "$repo" "$(run "$WORKFLOW" "$on_prod" push production in_progress someone/linedesk)" "$on_prod"
expect refused "a push of another commit than the release" check_run "$repo" "$(run "$WORKFLOW" "$on_prod")" "$v100"
expect refused "the workflow at a change pushed to production directly" \
  check_run "$repo" "$(run "$WORKFLOW" "$own_change" workflow_dispatch)" "$on_prod"
expect refused "the workflow at a commit not on production" check_run "$repo" "$(run "$WORKFLOW" "$dev_only")" "$dev_only"
expect refused "a run on another branch" \
  check_run "$repo" "$(run "$WORKFLOW" "$on_prod" workflow_dispatch feature)" "$on_prod"
expect refused "a run started by a pull request" check_run "$repo" "$(run "$WORKFLOW" "$on_prod" pull_request)" "$on_prod"
expect refused "a run started by a tag push" check_run "$repo" "$(run "$WORKFLOW" "$on_prod" push v1.1.0)" "$on_prod"
expect refused "another workflow" check_run "$repo" "$(run .github/workflows/deploy-staging.yml "$on_prod")" "$on_prod"
expect refused "an unknown commit" \
  check_run "$repo" "$(run "$WORKFLOW" 0000000000000000000000000000000000000000)" 0000000000000000000000000000000000000000
expect refused "no run at all" check_run "$repo" '{}' "$on_prod"

echo "images"
digest() { printf 'sha256:%064d' "$1"; }
images() { # <tag> <commit> [services...]
  local tag=$1 commit=$2 service i=0
  shift 2
  printf 'tag=%s\ncommit=%s\n' "$tag" "$commit"
  for service in "$@"; do i=$((i + 1)) && echo "$service=$(digest $i)"; done
}
images v1.1.0 "$on_prod" api web proxy agent >"$tmp/good"
images v1.0.0 "$on_prod" api web proxy agent >"$tmp/other-tag"
images v1.1.0 "$own_change" api web proxy agent >"$tmp/other-commit"
images v1.1.0 "$on_prod" api web proxy >"$tmp/missing"
{ images v1.1.0 "$on_prod" api web proxy && echo "agent=latest"; } >"$tmp/not-a-digest"
expect accepted "the tag's commit with a digest for every service" image_digests "$tmp/good" v1.1.0 "$on_prod"
expect refused "images of another tag" image_digests "$tmp/other-tag" v1.1.0 "$on_prod"
expect refused "images of another commit" image_digests "$tmp/other-commit" v1.1.0 "$on_prod"
expect refused "a service without a digest" image_digests "$tmp/missing" v1.1.0 "$on_prod"
expect refused "a tag instead of a digest" image_digests "$tmp/not-a-digest" v1.1.0 "$on_prod"
digests=$(image_digests "$tmp/good" v1.1.0 "$on_prod")
[ "${digests%%$'\n'*}" = "api $(digest 1)" ] &&
  pass "prints service and digest" || fail "prints service and digest"

echo "approval (step 5)"
# A stand-in guard: release-approval prints an OK only for v1.1.0, verify-release takes only the proof "good".
# grant-bases prints the lines in $tmp/bases (the commits of open 24-hour OKs); release-approval with --grant-base
# records the base in $tmp/granted and prints an OK for any tag (the 24-hour OK counted).
cat >"$tmp/guard" <<'GUARD'
#!/usr/bin/env bash
dir=$(dirname "$0")
case "$1" in
  grant-bases) echo "guard: asked root" >&2; cat "$dir/bases" 2>/dev/null ;;
  release-approval) cat >/dev/null; echo "guard: approval link https://guard.invalid/r/1" >&2
    if [ "$2" = --grant-base ]; then echo "$3" >"$dir/granted"; echo "LINEDESK-APPROVAL grant_-1"; exit 0; fi
    [ "$2" = v1.1.0 ] && echo "LINEDESK-APPROVAL abc_-123" || exit 2 ;;
  verify-release) [ "$(cat)" = good ] || exit 2 ;;
  *) exit 2 ;;
esac
GUARD
chmod +x "$tmp/guard"
echo '{"mode": "server"}' >"$tmp/server.json"
echo '{"mode": "verify"}' >"$tmp/verify.json"
LOG=/dev/null BASE=$tmp GIT_DIR_RELEASE=$repo RUN_ID=1 USER_NAME=test
approve() { # <guard> <config> <tag> <approval>
  GUARD=$1 GUARD_CONFIG=$2 TAG=$3 APPROVAL=$4 require_approval "$on_prod"
}
expect accepted "the app server: an OK from the guard" approve "$tmp/guard" "$tmp/server.json" v1.1.0 ""
expect refused "the app server: no OK" approve "$tmp/guard" "$tmp/server.json" v1.0.0 ""
expect refused "no guard installed" approve "$tmp/none" "$tmp/server.json" v1.1.0 ""
expect refused "no guard config" approve "$tmp/guard" "$tmp/none.json" v1.1.0 ""
expect accepted "a voice server: a valid OK on stdin" approve "$tmp/guard" "$tmp/verify.json" v1.1.0 good
expect refused "a voice server: a wrong OK" approve "$tmp/guard" "$tmp/verify.json" v1.1.0 bad
expect refused "a voice server: no OK" approve "$tmp/guard" "$tmp/verify.json" v1.1.0 ""
[ "$(approve "$tmp/guard" "$tmp/server.json" v1.1.0 "" 2>/dev/null)" = "LINEDESK-APPROVAL abc_-123" ] &&
  pass "prints the OK for the deploy job" || fail "prints the OK for the deploy job"
# The deploy job's log is public: the guard's messages (its approval link) go to deploy.log only.
LOG=$tmp/guard.log
approve "$tmp/guard" "$tmp/server.json" v1.1.0 "" >"$tmp/approve.out" 2>&1
! grep -q 'approval link' "$tmp/approve.out" && grep -q 'approval link' "$tmp/guard.log" &&
  pass "keeps the guard's messages out of the caller's output" || fail "keeps the guard's messages out of the caller's output"
LOG=/dev/null

echo "24-hour OK (only forward)"
v1_0_0=$(git --git-dir="$repo" rev-parse 'v1.0.0^{commit}')
granted() { # <bases...>: runs require_approval for the release $on_prod; prints the base the guard was given
  rm -f "$tmp/granted"
  printf '%s\n' "$@" >"$tmp/bases"
  approve "$tmp/guard" "$tmp/server.json" v1.0.0 "" >/dev/null 2>&1
  cat "$tmp/granted" 2>/dev/null
}
[ "$(granted "$v1_0_0")" = "$v1_0_0" ] &&
  pass "a release that contains the approved commit: the OK may count" || fail "forward release"
[ "$(granted "$on_prod")" = "$on_prod" ] &&
  pass "the approved commit itself (a re-run): the OK may count" || fail "re-run of the approved commit"
[ -z "$(granted "$dev_only")" ] &&
  pass "a rollback (the release is older than the approved commit): a tap is needed" || fail "rollback"
[ -z "$(granted "$own_change")" ] &&
  pass "a release from another line: a tap is needed" || fail "another line"
[ -z "$(granted "$(printf '%040d' 7)")" ] &&
  pass "an approved commit not in the copy: a tap is needed" || fail "unknown commit"
[ -z "$(granted 'HEAD' '--bad' "v1.0.0")" ] &&
  pass "lines that are not commit ids are skipped" || fail "not commit ids"
[ "$(granted "$dev_only" "$v1_0_0")" = "$v1_0_0" ] &&
  pass "one of several open OKs that the release contains" || fail "several OKs"
[ -z "$(granted)" ] && pass "no open 24-hour OK: a tap is needed" || fail "no OK"
# A rollback in disguise: a new commit on top of the approved one (so it contains it) with older files from main.
v1_tree=$(git --git-dir="$repo" rev-parse 'v1.0.0^{tree}')
disguised=$(git --git-dir="$repo" commit-tree "$v1_tree" -p "$on_prod" -m 'old files on top')
granted_for() { # <release commit> <bases...>
  local release=$1
  shift
  rm -f "$tmp/granted"
  printf '%s\n' "$@" >"$tmp/bases"
  GUARD=$tmp/guard GUARD_CONFIG=$tmp/server.json TAG=v1.0.0 APPROVAL='' require_approval "$release" >/dev/null 2>&1
  cat "$tmp/granted" 2>/dev/null
}
[ -z "$(granted_for "$disguised" "$on_prod")" ] &&
  pass "older files from main on top of the approved commit: a tap is needed" || fail "rollback in disguise"
[ "$(granted_for "$on_prod" "$v1_0_0")" = "$v1_0_0" ] &&
  pass "newer files from main on top of the approved commit: the OK may count" || fail "forward files"
rm -f "$tmp/bases"
expect refused "no open 24-hour OK and no tap: refused" approve "$tmp/guard" "$tmp/server.json" v1.0.0 ""
LOG=$tmp/grant.log
: >"$tmp/grant.log"
printf '%s\n' "$v1_0_0" >"$tmp/bases"
approve "$tmp/guard" "$tmp/server.json" v1.0.0 "" >"$tmp/approve.out" 2>&1
! grep -qE 'asked root|24-hour|approval link' "$tmp/approve.out" && grep -q 'asked root' "$tmp/grant.log" &&
  grep -q "contains $v1_0_0 of an open 24-hour OK" "$tmp/grant.log" &&
  pass "keeps the 24-hour OK's messages out of the caller's output" || fail "24-hour OK messages in the caller's output"
LOG=/dev/null
rm -f "$tmp/bases"

creds() { printf '%s' "$1" | read_credentials; }
expect accepted "stdin with an approval" creds $'user=x\ntoken=aaaaaaaaaaaaaaaaaaaaaaaa\napproval=abc_-1'
expect refused "an approval that is not base64url" creds $'user=x\ntoken=aaaaaaaaaaaaaaaaaaaaaaaa\napproval=a;b'

[ "$failures" -eq 0 ] && echo "all passed" || { echo "$failures failed"; exit 1; }
