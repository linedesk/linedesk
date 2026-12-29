#!/usr/bin/env bash
# Receives a staging deploy: the forced command of the staging deploy key (STAGING_DEPLOY_KEY), on the test server and
# its voice server. The key is a secret of the GitHub environment `staging` (only jobs on main get it), but a key can
# leak, so, as in production (scripts/receive-release.sh), nothing the caller sends is trusted; the server checks the
# deploy itself:
#   ssh -i deploy-key root@server "<commit> <run id>"   stdin: user=<github actor>, token=<the job's GITHUB_TOKEN>
# 1. The command must be a full commit id and the id of the workflow run that built its images.
# 2. The server fetches main of the public repository (no token) into its own copy (release.git next to app/); the
#    commit must be on main. The code is taken from that copy, nothing from stdin, so only reviewed code runs here.
# 3. The run must be .github/workflows/deploy-staging.yml on main (a push, a CI re-run start or Run workflow), at a
#    commit on main (so the workflow file that ran is one from main); for a push, at the commit itself.
#    The run must still be in progress (the caller is its own deploy job), so an old run cannot be replayed, and the
#    commit must not be older than the one running here (no rollback by a replay of an earlier commit).
#    Its artifact staging-images names the commit and each image's digest; the commit must be the one from step 1.
# 4. The images are pulled by digest (a tag can be overwritten by any workflow with packages: write), then
#    scripts/deploy.sh --no-build updates as before. No passkey OK here (that is production's step 5).
# Anything else is refused (exit 2) and logged in deploy.log. The checks and the pull, unpack and swap come from
# receive-release.sh (sourced from the same folder), so production and staging check the same way.
# Dev mode (STAGING_MODE=dev, no images) is not supported: it needs the old receive-deploy.sh.
#
# Install (as root on each staging server; deploy-staging.yml connects as root), with BASE=/opt/linedesk:
#   install -m 755 scripts/receive-staging.sh scripts/receive-release.sh "$BASE/"
#   authorized_keys: restrict,command="$BASE/receive-staging.sh" ssh-ed25519 AAAA... deploy
# Then set the variable STAGING_RECEIVER=verified (environment staging), so deploy-staging.yml sends "<commit> <run id>".
# Install both again when either changes; a deploy never updates them. Needs git, curl, jq and python3.
set -euo pipefail
umask 077

# shellcheck source=scripts/receive-release.sh
source "$(dirname "${BASH_SOURCE[0]}")/receive-release.sh"
export LC_ALL=C

STAGING_WORKFLOW=.github/workflows/deploy-staging.yml

# "<commit> <run id>" -> sets COMMIT and RUN_ID, or refuses.
parse_staging_request() {
  local commit run
  commit=${1%% *} run=${1#* }
  [[ "$commit" =~ $SHA_PATTERN ]] && [[ "$run" =~ ^[0-9]{1,20}$ ]] && [ "$1" = "$commit $run" ] ||
    refuse "not '<commit> <run id>': $(printf '%q' "${1:0:200}")"
  COMMIT=$commit RUN_ID=$run
}

# The commit $2 must be in the repository $1 and on main (refs/remotes/origin/main).
check_on_dev() {
  local git_dir=$1 commit=$2
  git --git-dir="$git_dir" cat-file -e "$commit^{commit}" 2>/dev/null || refuse "no commit $commit in $REPO"
  git --git-dir="$git_dir" merge-base --is-ancestor "$commit" "refs/remotes/origin/$DEV_BRANCH" ||
    refuse "$commit is not on $DEV_BRANCH"
}

# The run (its JSON from the Actions API in $1) must be the staging workflow on main, started by a push, a CI
# re-run (workflow_run) or Run workflow, and still in progress. Needs no repository: checked before the lock.
check_staging_run_meta() {
  local run_json=$1 path event branch status repo
  path=$(jq -r '.path // ""' <<<"$run_json")
  event=$(jq -r '.event // ""' <<<"$run_json")
  branch=$(jq -r '.head_branch // ""' <<<"$run_json")
  status=$(jq -r '.status // ""' <<<"$run_json")
  repo=$(jq -r '.head_repository.full_name // ""' <<<"$run_json")
  [ "$path" = "$STAGING_WORKFLOW" ] || refuse "run $RUN_ID is $(printf '%q' "${path:0:100}"), not $STAGING_WORKFLOW"
  case $event in push | workflow_run | workflow_dispatch) ;; *)
    refuse "run $RUN_ID was started by $(printf '%q' "${event:0:40}"), not a push, CI re-run or Run workflow" ;;
  esac
  [ "$branch" = "$DEV_BRANCH" ] || refuse "run $RUN_ID ran on $(printf '%q' "${branch:0:100}"), not $DEV_BRANCH"
  [ "$status" = in_progress ] || refuse "run $RUN_ID is $(printf '%q' "${status:0:40}"), not in progress"
  [ "$repo" = "$REPO" ] || refuse "run $RUN_ID ran in $(printf '%q' "${repo:0:100}"), not $REPO"
}

# check_staging_run_meta, and the run's commit must be on main (so the workflow file that ran is one from main); for a
# push, the deployed commit $3.
check_staging_run() {
  local git_dir=$1 run_json=$2 commit=$3 head event
  check_staging_run_meta "$run_json"
  head=$(jq -r '.head_sha // ""' <<<"$run_json")
  event=$(jq -r '.event // ""' <<<"$run_json")
  [[ "$head" =~ $SHA_PATTERN ]] &&
    git --git-dir="$git_dir" merge-base --is-ancestor "$head" "refs/remotes/origin/$DEV_BRANCH" ||
    refuse "run $RUN_ID ran the workflow at $(printf '%q' "${head:0:40}"), which is not on $DEV_BRANCH"
  [ "$event" != push ] || [ "$head" = "$commit" ] ||
    refuse "run $RUN_ID was started by a push of $head, not of the deployed commit $commit"
}

# The commit $2 must not be older than the one running ($3, from app/REVISION): an earlier main commit is a
# rollback (migrations only go forward). The same commit again is fine; an unknown running version does not stop it.
check_not_older() {
  local git_dir=$1 commit=$2 running=$3 full
  [[ "$running" =~ ^[0-9a-f]{7,40}$ ]] || return 0
  full=$(git --git-dir="$git_dir" rev-parse --verify --quiet "$running^{commit}") || return 0
  [ "$full" = "$commit" ] && return 0
  if git --git-dir="$git_dir" merge-base --is-ancestor "$commit" "$full"; then
    refuse "$commit is older than the running $running: not rolling back"
  fi
  return 0
}

# Only main, no tags and no other branch (staging needs nothing else; a pushed tag could be any size). The repository
# is public: fetched without a token.
fetch_dev() {
  [ -d "$GIT_DIR_RELEASE" ] || git init --quiet --bare "$GIT_DIR_RELEASE"
  GIT_TERMINAL_PROMPT=0 git --git-dir="$GIT_DIR_RELEASE" -c credential.helper= \
    fetch --quiet --force --no-tags "$REMOTE" "+refs/heads/$DEV_BRANCH:refs/remotes/origin/$DEV_BRANCH"
}

# Reads staging-images.txt ($1): it must name commit $2; prints "<service> <digest>" for each service.
staging_digests() {
  local file=$1 commit=$2 service digest
  [ "$(sed -n 's/^commit=//p' "$file")" = "$commit" ] || refuse "the run's images are not of $commit"
  for service in "${SERVICES[@]}"; do
    digest=$(sed -n "s/^$service=//p" "$file")
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || refuse "no digest for $service in the run's images"
    echo "$service $digest"
  done
}

# The run's artifact staging-images, unpacked to $WORK/staging-images.txt.
download_staging_images() {
  local id
  id=$(api "$API/actions/runs/$RUN_ID/artifacts?name=staging-images" |
    jq -r '[.artifacts[] | select(.expired | not)][0].id // ""') || id=''
  [[ "$id" =~ ^[0-9]+$ ]] || refuse "run $RUN_ID has no artifact staging-images (dev mode needs receive-deploy.sh)"
  api -o "$WORK/images.zip" "$API/actions/artifacts/$id/zip"
  python3 -I -c 'import sys, zipfile
data = zipfile.ZipFile(sys.argv[1]).read("staging-images.txt")
assert len(data) < 10000
open(sys.argv[2], "wb").write(data)' "$WORK/images.zip" "$WORK/staging-images.txt"
}

staging_main() {
  BASE=$(cd "$(dirname "$0")" && pwd)
  LOG=$BASE/deploy.log
  GIT_DIR_RELEASE=$BASE/release.git
  parse_staging_request "${SSH_ORIGINAL_COMMAND:-$*}"
  read_credentials
  WORK=$(mktemp -d)
  trap 'rm -rf "$WORK"' EXIT
  printf 'Authorization: Bearer %s\n' "$TOKEN" >"$WORK/auth"
  # A run that is not a running deploy-staging.yml on main is refused before it can hold the lock.
  local run_json
  run_json=$(api "$API/actions/runs/$RUN_ID") || refuse "no run $RUN_ID in $REPO"
  check_staging_run_meta "$run_json"

  exec 9>"$BASE/deploy.lock"
  flock -w 1800 9 || { log "another deploy is still running"; exit 3; }
  log "staging deploy of $COMMIT from run $RUN_ID"
  fetch_dev || { log "fetching $REMOTE failed"; exit 3; }
  check_on_dev "$GIT_DIR_RELEASE" "$COMMIT"
  check_staging_run "$GIT_DIR_RELEASE" "$run_json" "$COMMIT"
  check_not_older "$GIT_DIR_RELEASE" "$COMMIT" "$(cat "$BASE/app/REVISION" 2>/dev/null || true)"
  download_staging_images
  staging_digests "$WORK/staging-images.txt" "$COMMIT" >"$WORK/digests"
  log "$COMMIT is on $DEV_BRANCH, images from run $RUN_ID"
  pull_images
  install_release "$COMMIT"

  cd "$BASE/app"
  local status=0
  scripts/deploy.sh --no-build 2>&1 | tee -a "$LOG" || status=${PIPESTATUS[0]}
  log "deployed ${COMMIT:0:12} (exit $status)"
  exit "$status"
}

# Sourced by scripts/receive-staging.test.sh for the checks; run, it receives a deploy.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then staging_main "$@"; fi
