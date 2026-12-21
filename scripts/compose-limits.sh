#!/usr/bin/env bash
# Rule 6 (CLAUDE.md): every long-running service has a memory limit (mem_limit) and a CPU limit (cpus, or a pinned
# cpuset as the voice services use). Reads the merged configuration (`docker compose config`) of the default stack
# and of each supported overlay combination, and lists every service without them. Exit 1 when there is one.
#   bash scripts/compose-limits.sh [extra compose file ...]     (extra files are added to every file set)
# Needs docker compose (no running Docker daemon) and node. Run by scripts/compose-limits.test.sh in CI.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

# voice-link is left out while docker-compose.voice-link.yml repeats the security_opt that docker-compose.yml already
# sets on livekit: `docker compose config` refuses that file set ("security_opt items at 0 and 1 are equal").
skip_voice_link=yes # yes | no

# One-shot services that exit right away need no limits.
exempt=(
  recordings-init # chown of the recordings volume for egress, then exits
  sip-cert-init   # chown of the SIP certificate volume, then exits
)

# Values for the variables some overlays require (`${VAR:?...}`); everything else comes from .env.example.
placeholders=(
  PUBLIC_URL=https://linedesk.example.com
  LINEDESK_ORIGIN_CERT_DIR=/nonexistent/origin-cert
  LINEDESK_CADDY_SITES_DIR=/nonexistent/caddy-sites
  LIVEKIT_SIP_ENDPOINT=sip.example.com
  AGENT_LOAD_THRESHOLD=0.8
  LINEDESK_MAIN_HOST=10.8.0.1
  LINEDESK_VOICE_LINK_IP=10.8.0.1
  LINEDESK_LIVEKIT_HOST=10.8.0.2
  LINEDESK_VOICE_CPUSET=0-3
  LINEDESK_AGENT_MEM=1g
)

# Each file set as in COMPOSE_FILE (docs/self-hosting.md, docs/hosting.md, docs/local.md, docs/dev-mode.md).
sets=(
  docker-compose.yml
  "docker-compose.yml docker-compose.https.yml"
  "docker-compose.yml docker-compose.https.yml docker-compose.cloudflare.yml"
  "docker-compose.yml docker-compose.https.yml docker-compose.sites.yml"
  "docker-compose.yml docker-compose.livekit-cloud.yml"
  "docker-compose.yml docker-compose.no-electric.yml"
  "docker-compose.yml docker-compose.voice-media.yml"
  "docker-compose.yml docker-compose.voice-media.yml docker-compose.no-agent.yml"
  "docker-compose.yml docker-compose.sip-tls.yml"
  "docker-compose.yml docker-compose.wal.yml"
  "docker-compose.yml docker-compose.dev.yml"
  "docker-compose.yml docker-compose.local.yml"
  "docker-compose.yml docker-compose.ports.yml"
  "docker-compose.yml docker-compose.snapshot.yml"
  docker-compose.voice.yml
)
[ "$skip_voice_link" = yes ] || sets+=("docker-compose.yml docker-compose.voice-link.yml")

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failures=0
for set in "${sets[@]}"; do
  read -ra files <<<"$set"
  args=()
  for f in "${files[@]}" "$@"; do args+=(-f "$f"); done
  # --profile '*': services behind a profile (egress, recordings-init) count too.
  if ! env "${placeholders[@]}" docker compose --env-file .env.example "${args[@]}" --profile '*' config --format json \
    >"$tmp/config.json" 2>"$tmp/err"; then
    echo "FAIL $set: docker compose config failed: $(cat "$tmp/err")"
    failures=$((failures + 1))
    continue
  fi
  missing=$(EXEMPT="${exempt[*]}" node -e '
    const exempt = new Set(process.env.EXEMPT.split(" "))
    const { services } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
    const missing = []
    for (const [name, s] of Object.entries(services)) {
      if (exempt.has(name)) continue
      const lacks = [!s.mem_limit && "mem_limit", !s.cpus && !s.cpuset && "cpus or cpuset"].filter(Boolean)
      if (lacks.length) missing.push(`${name} (no ${lacks.join(", no ")})`)
    }
    console.log(missing.join("; "))' "$tmp/config.json")
  if [ -n "$missing" ]; then
    echo "FAIL $set: $missing"
    failures=$((failures + 1))
  else
    echo "ok   $set"
  fi
done
exit $((failures > 0))
