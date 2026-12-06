#!/usr/bin/env bash
# Receives a production release: the forced command of the production deploy key, so this script is all that
# key can run. The key is a secret of the GitHub environment `production` (only jobs on the branch production get
# it), but a key can leak, so nothing the caller sends is trusted; the server checks the release itself
# (docs/ci.md, "Production deploys"):
#   ssh -i deploy-key user@server "<tag> <run id>"   stdin: user=<github actor>, token=<the job's GITHUB_TOKEN>
# 1. The command must be a release tag (v1.2.3, v1.2.3-rc.1) and the id of the workflow run that built it.
# 2. The server fetches production, main (the trunk) and the tags of the public repository (reading needs no token)
#    into its own copy (release.git next to app/) and takes the commit the tag points to; that commit must be on
#    production, and its files must be exactly those of a commit on main (production only takes merges of main, so
#    what reaches production was on the trunk and ran on staging first; whatever the branch rules on GitHub allow,
#    this check is the gate).
# 3. The run must be .github/workflows/deploy-production.yml, started by a push to production or by Run workflow on
#    production, at a commit on production that passes the same check as step 2 (so the workflow file that ran is
#    one from main); for a push, at the release commit itself. So the images were built by the reviewed workflow, not
#    by one changed on a branch. Its artifact release-images names the tag, the commit and each image's digest; tag
#    and commit must be the ones from step 2.
#    Tests do not gate a release here: tests.yml runs beside the deploys (only the autopilot's release gate waits for it).
# 4. The images are pulled by digest (a registry tag can be overwritten, a digest cannot), the code comes from the
#    server's own copy at that commit (nothing from stdin), then scripts/deploy.sh --no-build updates as before.
# The token only reads (contents, actions, packages) and is used against fixed GitHub addresses, so a token from
# anywhere gets the same answers; it is not written to disk except a private temp dir removed at the end.
# 5. A person's OK (the production guard): before anything is pulled, the release needs a passkey OK from a maintainer
#    for exactly this tag and commit. On the app server the guard asks for it (mail with a link to its approval page,
#    tailnet only), waits up to 30 minutes and prints the signed OK as one line `LINEDESK-APPROVAL <proof>`; the
#    deploy job passes that line on to the voice servers on stdin (approval=<proof>), whose guard checks the same
#    signature. So neither the GitHub token nor a broken-into machine that can push or run workflows releases alone.
#    The guard's own messages (the approval link, who approved) go only to deploy.log, never back to the caller: the
#    deploy job's log is public.
#    A 24-hour OK (the maintainer ticked "and the releases of the next 24 hours" on the guard's page) counts only
#    forward: the guard names the commits its open 24-hour OKs approved (grant-bases), and this release must contain
#    one, and its files must come from a main commit that contains the one the approved files came from (git
#    merge-base --is-ancestor, checked here); a rollback needs a tap. Then the guard's root mails the release at
#    once, holds it 12 minutes after the mail is out (End now stops it: refused) and signs it under that OK;
#    the voice servers check both signatures.
#    No guard installed (/usr/local/lib/linedesk-guard/guard and /etc/linedesk-guard/config.json): refused.
# Tags are not signed today; once they are, add `git verify-tag` after step 2.
# Anything else is refused (exit 2) and logged in deploy.log. Exit codes of scripts/deploy.sh pass through (75, 76).
#
# Install (once, as the user that runs the stack, in the docker group), with BASE the parent of app/:
#   install -m 755 scripts/receive-release.sh "$BASE/receive-release.sh"
#   authorized_keys: restrict,command="$BASE/receive-release.sh" ssh-ed25519 AAAA... deploy
# Install a copy outside app/: app/ is replaced by every deploy. Needs git, curl, jq and python3.
set -euo pipefail
umask 077
export LC_ALL=C # the patterns below must not depend on a locale the SSH client sends (AcceptEnv LANG LC_*)

REPO=linedesk/linedesk
PROD_BRANCH=production
DEV_BRANCH=main
WORKFLOW=.github/workflows/deploy-production.yml
SERVICES=(api web proxy agent)
REGISTRY=ghcr.io/linedesk
REMOTE=https://github.com/$REPO.git
API=https://api.github.com/repos/$REPO
MIN_FREE_MB=2048 # room for the new image layers
GUARD=${LINEDESK_GUARD:-/usr/local/lib/linedesk-guard/guard}
GUARD_CONFIG=${LINEDESK_GUARD_CONFIG:-/etc/linedesk-guard/config.json}

TAG_PATTERN='^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
SHA_PATTERN='^[0-9a-f]{40}$'

log() { echo "[release $(date -Is)] $*" | tee -a "${LOG:-/dev/null}" >&2; }
refuse() { log "refused: $*"; exit 2; }

# "<tag> <run id>" -> sets TAG and RUN_ID, or refuses.
parse_request() {
  local tag run
  tag=${1%% *} run=${1#* }
  [[ "$tag" =~ $TAG_PATTERN ]] && [[ "$run" =~ ^[0-9]{1,20}$ ]] && [ "$1" = "$tag $run" ] ||
    refuse "not '<release tag> <run id>': $(printf '%q' "${1:0:200}")"
  TAG=$tag RUN_ID=$run
}

# Prints the commit the tag points to, if it is on production (refs/remotes/origin/production) of the repository $1
# and holds exactly the files of a commit on main; else refuses.
release_commit() {
  local git_dir=$1 tag=$2 commit
  commit=$(git --git-dir="$git_dir" rev-parse --verify --quiet "refs/tags/$tag^{commit}") ||
    refuse "no tag $tag in $REPO"
  git --git-dir="$git_dir" merge-base --is-ancestor "$commit" "refs/remotes/origin/$PROD_BRANCH" ||
    refuse "$tag ($commit) is not on $PROD_BRANCH"
  from_dev "$git_dir" "$commit" ||
    refuse "$tag ($commit) is not a merge of $DEV_BRANCH: its files are not those of any commit on $DEV_BRANCH"
  echo "$commit"
}

# Succeeds when the commit $2 has the same tree (every file, byte for byte) as a commit on main (reachable from
# it). A fast-forward, a merge commit or a squash of main into production all pass; anything that adds a change
# of its own does not. grep reads all of git log's output (no -q): an early exit would end git log with SIGPIPE, which
# pipefail turns into a failure.
from_dev() {
  local git_dir=$1 commit=$2 tree
  tree=$(git --git-dir="$git_dir" rev-parse --verify --quiet "$commit^{tree}") || return 1
  git --git-dir="$git_dir" log --format=%T "refs/remotes/origin/$DEV_BRANCH" | grep -xF "$tree" >/dev/null
}

# The run (its JSON from the Actions API in $2) must be the production workflow, started by a push to production or
# Run workflow on production, at a commit on production that passes from_dev; for a push, at the release commit $3.
check_run() {
  local git_dir=$1 run_json=$2 commit=$3 path head event branch status repo
  path=$(jq -r '.path // ""' <<<"$run_json")
  status=$(jq -r '.status // ""' <<<"$run_json")
  repo=$(jq -r '.head_repository.full_name // ""' <<<"$run_json")
  head=$(jq -r '.head_sha // ""' <<<"$run_json")
  event=$(jq -r '.event // ""' <<<"$run_json")
  branch=$(jq -r '.head_branch // ""' <<<"$run_json")
  [ "$path" = "$WORKFLOW" ] || refuse "run $RUN_ID is $(printf '%q' "${path:0:100}"), not $WORKFLOW"
  [ "$event" = push ] || [ "$event" = workflow_dispatch ] ||
    refuse "run $RUN_ID was started by $(printf '%q' "${event:0:40}"), not a push or Run workflow"
  [ "$branch" = "$PROD_BRANCH" ] || refuse "run $RUN_ID ran on $(printf '%q' "${branch:0:100}"), not $PROD_BRANCH"
  # The repository is public, so any token can read an old run: only the running job may ask (no replay of a release).
  [ "$status" = in_progress ] || refuse "run $RUN_ID is $(printf '%q' "${status:0:40}"), not in progress"
  [ "$repo" = "$REPO" ] || refuse "run $RUN_ID ran in $(printf '%q' "${repo:0:100}"), not $REPO"
  [[ "$head" =~ $SHA_PATTERN ]] &&
    git --git-dir="$git_dir" merge-base --is-ancestor "$head" "refs/remotes/origin/$PROD_BRANCH" ||
    refuse "run $RUN_ID ran the workflow at $(printf '%q' "${head:0:40}"), which is not on $PROD_BRANCH"
  from_dev "$git_dir" "$head" || refuse "run $RUN_ID ran the workflow at $head, which is not a merge of $DEV_BRANCH"
  [ "$event" != push ] || [ "$head" = "$commit" ] ||
    refuse "run $RUN_ID was started by a push of $head, not of the release commit $commit"
}

# Reads release-images.txt ($1): it must name tag $2 and commit $3; prints "<service> <digest>" for each service.
image_digests() {
  local file=$1 tag=$2 commit=$3 service digest
  [ "$(sed -n 's/^tag=//p' "$file")" = "$tag" ] || refuse "the run's images are not for $tag"
  [ "$(sed -n 's/^commit=//p' "$file")" = "$commit" ] || refuse "the run's images are not of $commit"
  for service in "${SERVICES[@]}"; do
    digest=$(sed -n "s/^$service=//p" "$file")
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || refuse "no digest for $service in the run's images"
    echo "$service $digest"
  done
}

# GitHub API GET with the caller's token, sent from a file so it is not on the command line.
api() {
  curl -fsSL --proto =https --max-time 120 --max-filesize 50000000 -H @"$WORK/auth" \
    -H 'Accept: application/vnd.github+json' -H 'X-GitHub-Api-Version: 2022-11-28' "$@"
}

# Brings release.git up to date with production, main and the tags (moved or deleted tags follow GitHub). The
# repository is public: fetched without a token, so the caller's token never reaches git.
fetch_repo() {
  [ -d "$GIT_DIR_RELEASE" ] || git init --quiet --bare "$GIT_DIR_RELEASE"
  GIT_TERMINAL_PROMPT=0 git --git-dir="$GIT_DIR_RELEASE" -c credential.helper= \
    fetch --quiet --force --prune --no-tags "$REMOTE" \
    "+refs/heads/$PROD_BRANCH:refs/remotes/origin/$PROD_BRANCH" "+refs/heads/$DEV_BRANCH:refs/remotes/origin/$DEV_BRANCH" \
    '+refs/tags/*:refs/tags/*'
}

# The run's artifact release-images, unpacked to $WORK/release-images.txt.
download_images_list() {
  local id
  id=$(api "$API/actions/runs/$RUN_ID/artifacts?name=release-images" |
    jq -r '[.artifacts[] | select(.expired | not)][0].id // ""') || id=''
  [[ "$id" =~ ^[0-9]+$ ]] || refuse "run $RUN_ID has no artifact release-images"
  api -o "$WORK/images.zip" "$API/actions/artifacts/$id/zip"
  python3 -I -c 'import sys, zipfile
data = zipfile.ZipFile(sys.argv[1]).read("release-images.txt")
assert len(data) < 10000
open(sys.argv[2], "wb").write(data)' "$WORK/images.zip" "$WORK/release-images.txt"
}

# Pulls every image by digest, all at once, then names them linedesk-<service> for compose (only once all pulls
# worked; any failed pull ends the release here, before anything changed).
pull_images() {
  local free service digest pids=() services=() i failed=''
  free=$(df -Pm "$(docker info -f '{{.DockerRootDir}}')" | awk 'NR == 2 { print $4 }')
  [ "$free" -ge "$MIN_FREE_MB" ] ||
    { log "only ${free} MB free on Docker's disk (need $MIN_FREE_MB): not updating"; exit 3; }
  export DOCKER_CONFIG=$WORK/docker
  mkdir -p "$DOCKER_CONFIG"
  docker login --username "$USER_NAME" --password-stdin ghcr.io <<<"$TOKEN" >/dev/null
  while read -r service digest; do
    log "pulling linedesk-$service@$digest"
    docker pull -q "$REGISTRY/linedesk-$service@$digest" </dev/null >/dev/null &
    pids+=($!) services+=("$service")
  done <"$WORK/digests"
  for i in "${!pids[@]}"; do
    wait "${pids[$i]}" || failed+=" ${services[$i]}"
  done
  [ -z "$failed" ] || { log "pulling failed for:$failed; not updating"; exit 1; }
  while read -r service digest; do
    docker tag "$REGISTRY/linedesk-$service@$digest" "linedesk-$service"
    docker rmi "$REGISTRY/linedesk-$service@$digest" >/dev/null || true # the image stays as linedesk-$service
  done <"$WORK/digests"
  unset DOCKER_CONFIG
}

# The code of $1 from the server's own copy, next to app/, with the server's .env and backup.env; then swapped in.
install_release() {
  local commit=$1
  rm -rf "$BASE/next" && mkdir "$BASE/next"
  git --git-dir="$GIT_DIR_RELEASE" archive "$commit" | tar -x --no-same-owner -C "$BASE/next"
  # A commit could carry these names as links: removed first, so nothing is written through a link.
  rm -f "$BASE/next/REVISION" "$BASE/next/.env" "$BASE/next/backup.env"
  echo "${commit:0:12}" >"$BASE/next/REVISION"
  find "$BASE/next" ! -type l -exec chmod u+rwX,go+rX {} +
  cp -p "$BASE/app/.env" "$BASE/next/.env"
  [ ! -f "$BASE/app/backup.env" ] || cp -p "$BASE/app/backup.env" "$BASE/next/backup.env"
  rm -rf "$BASE/prev" && mv "$BASE/app" "$BASE/prev" && mv "$BASE/next" "$BASE/app"
}

# The caller's stdin: user=<name>, token=<token> and, for a voice server, approval=<the app server's signed OK>;
# nothing else is read from it.
read_credentials() {
  local input
  input=$(head -c 65536)
  USER_NAME=$(sed -n 's/^user=//p' <<<"$input" | head -1)
  TOKEN=$(sed -n 's/^token=//p' <<<"$input" | head -1)
  APPROVAL=$(sed -n 's/^approval=//p' <<<"$input" | head -1)
  [[ "$USER_NAME" =~ ^[A-Za-z0-9-]{1,39}(\[bot\])?$ ]] && [[ "$TOKEN" =~ ^[A-Za-z0-9_.-]{20,1000}$ ]] ||
    refuse "stdin must hold user= and token="
  [[ "$APPROVAL" =~ ^[A-Za-z0-9_-]*$ ]] && [ "${#APPROVAL}" -le 60000 ] || refuse "approval= is not base64url"
}

# What the approval page shows: the release and the commits since the running version (from the server's own copy).
release_summary() {
  local commit=$1 running
  running=$(cat "$BASE/app/REVISION" 2>/dev/null || true)
  echo "Release $TAG = $commit, images from run $RUN_ID (started by $USER_NAME)."
  if [[ "$running" =~ ^[0-9a-f]{7,40}$ ]] && git --git-dir="$GIT_DIR_RELEASE" cat-file -e "$running^{commit}" 2>/dev/null; then
    # -n, not | head: head would end git log early, and pipefail would refuse the release after the OK.
    echo "Running now: $running. $(git --git-dir="$GIT_DIR_RELEASE" rev-list --count --no-merges "$running..$commit") commits since (newest first, at most 150 listed):"
    echo "https://github.com/$REPO/compare/$running...$commit"
    git --git-dir="$GIT_DIR_RELEASE" log -n 150 --no-merges --format='%h %s (%an)' "$running..$commit"
  else
    echo "Running now: ${running:-unknown}."
  fi
}

# Prints the commit on main with the same files as commit $2: the newest such commit ($1 = newest) or the oldest
# ($1 = oldest); nothing when there is none. awk reads all of git log's output (see from_dev).
dev_commit() {
  local which=$1 tree
  tree=$(git --git-dir="$GIT_DIR_RELEASE" rev-parse --verify --quiet "$2^{tree}") || return 0
  git --git-dir="$GIT_DIR_RELEASE" log --format='%H %T' "refs/remotes/origin/$DEV_BRANCH" |
    awk -v t="$tree" -v w="$which" '$2 == t { if (w == "oldest" || c == "") c = $1 } END { if (c != "") print c }'
}

# Prints the commit of an open 24-hour OK that the release commit $1 builds on (only forward), or nothing. The guard
# reads the open OKs as root; each line must be a full commit id, else it is skipped. Forward twice: on production
# the release commit contains the approved one, and on main the files of the release come from a commit that
# contains the one the approved files came from. So a new commit on top of the approved one that brings back older
# files from main (a rollback in disguise) needs a tap.
grant_base() {
  local commit=$1 base rel_dev base_dev
  rel_dev=$(dev_commit newest "$commit")
  [ -n "$rel_dev" ] || return 0
  while read -r base; do
    [[ "$base" =~ $SHA_PATTERN ]] || continue
    git --git-dir="$GIT_DIR_RELEASE" merge-base --is-ancestor "$base" "$commit" 2>/dev/null || continue
    base_dev=$(dev_commit oldest "$base")
    [ -n "$base_dev" ] || continue
    if git --git-dir="$GIT_DIR_RELEASE" merge-base --is-ancestor "$base_dev" "$rel_dev" 2>/dev/null; then
      echo "$base"
      return
    fi
  done < <("$GUARD" grant-bases 2>>"$LOG" || true)
}

# Step 5: a person's OK for this tag and commit, or refuse. The app server asks and waits; a voice server (its guard
# config has "mode": "verify") checks the OK the deploy job brought from the app server.
require_approval() {
  local commit=$1 mode line
  [ -x "$GUARD" ] && [ -r "$GUARD_CONFIG" ] || refuse "no release guard on this server ($GUARD, $GUARD_CONFIG)"
  mode=$(jq -r '.mode // "server"' "$GUARD_CONFIG")
  if [ "$mode" = verify ]; then
    [ -n "$APPROVAL" ] || refuse "no approval= on stdin (the app server's OK)"
    "$GUARD" verify-release "$TAG" "$commit" <<<"$APPROVAL" 2>>"$LOG" ||
      refuse "the OK for $TAG is not valid"
    log "$TAG has a passkey OK (checked here)"
    return
  fi
  local base args=()
  base=$(grant_base "$commit")
  if [ -n "$base" ]; then
    # Only into deploy.log: whether a 24-hour OK is open is the guard's business, not the public job log's.
    echo "[release $(date -Is)] $TAG contains $base of an open 24-hour OK: mailed and held before it counts" >>"$LOG"
    args=(--grant-base "$base")
  fi
  log "$TAG needs a passkey OK (it waits up to 30 minutes; mail to the maintainers)"
  line=$({ release_summary "$commit" || true; } | "$GUARD" release-approval ${args[@]+"${args[@]}"} "$TAG" "$commit" 2>>"$LOG") ||
    refuse "no passkey OK for $TAG"
  [[ "$line" =~ ^LINEDESK-APPROVAL\ [A-Za-z0-9_-]+$ ]] || refuse "the guard gave no OK for $TAG"
  echo "$line" # for the deploy job: it passes it on to the voice servers
}

main() {
  BASE=$(cd "$(dirname "$0")" && pwd)
  LOG=$BASE/deploy.log
  GIT_DIR_RELEASE=$BASE/release.git
  parse_request "${SSH_ORIGINAL_COMMAND:-$*}"
  read_credentials

  exec 9>"$BASE/deploy.lock"
  flock -w 1800 9 || { log "another deploy is still running"; exit 3; }
  WORK=$(mktemp -d)
  trap 'rm -rf "$WORK"' EXIT
  printf 'Authorization: Bearer %s\n' "$TOKEN" >"$WORK/auth"

  log "release $TAG from run $RUN_ID"
  fetch_repo || { log "fetching $REMOTE failed"; exit 3; }
  local commit
  commit=$(release_commit "$GIT_DIR_RELEASE" "$TAG")
  local run_json
  run_json=$(api "$API/actions/runs/$RUN_ID") || refuse "no run $RUN_ID in $REPO"
  check_run "$GIT_DIR_RELEASE" "$run_json" "$commit"
  download_images_list
  image_digests "$WORK/release-images.txt" "$TAG" "$commit" >"$WORK/digests"
  log "$TAG is $commit on $PROD_BRANCH (from $DEV_BRANCH), images from run $RUN_ID"
  require_approval "$commit"
  pull_images
  install_release "$commit"

  cd "$BASE/app"
  local status=0
  scripts/deploy.sh --no-build 2>&1 | tee -a "$LOG" || status=${PIPESTATUS[0]}
  log "deployed $TAG (${commit:0:12}) (exit $status)"
  exit "$status"
}

# Sourced by scripts/receive-release.test.sh for the checks; run, it receives a release.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
