#!/bin/sh
# The all-in-one image (Dockerfile target `app`): Caddy on $PORT, the only port the platform routes to, with the entry
# point's Caddyfile (docker/Caddyfile); the API on the container's loopback (docker/api-entrypoint.sh: checks, migrations,
# server); the web app's files served by the same Caddy on the loopback (docker/app-web.caddy).
# - Caddy starts first, so the port is open at once (Heroku gives a web process 60 s); while the API starts or
#   migrates, Caddy holds requests and retries them for up to 30 s.
# - The API restarts in place when it ends by itself after a settings change (exit 0, apps/api/src/instance-env.ts);
#   after 5 such exits in a row, each within a minute of its start, the container stops.
#   Any other exit of the API, or any exit of Caddy, stops the container, so the platform starts it again.
# - SIGTERM (a deploy, Heroku's daily restart: 30 s until SIGKILL) goes to both; the API finishes open requests
#   within 3 s, Caddy then ends. After 20 s anything left is killed.
set -u

PORT="${PORT:-8080}"
API_PORT="${LINEDESK_APP_API_PORT:-3101}"
WEB_PORT="${LINEDESK_APP_WEB_PORT:-3102}"
INTERNAL_PORT="${LINEDESK_INTERNAL_PORT:-3100}"
for port in "$API_PORT" "$WEB_PORT" "$INTERNAL_PORT"; do
  if [ "$PORT" = "$port" ]; then
    echo "PORT=$PORT is taken inside the container; set LINEDESK_APP_API_PORT, LINEDESK_APP_WEB_PORT or LINEDESK_INTERNAL_PORT to another port." >&2
    exit 1
  fi
done

# Webhooks, website import and calendar servers may reach private addresses only with WEBHOOK_ALLOW_PRIVATE_URLS=true
# (development, closed networks). Here the loopback holds the API and its internal listener, without a token check
# of their own beyond the API's: such a request could reach them. Refused in this image.
if [ "${WEBHOOK_ALLOW_PRIVATE_URLS:-}" = true ]; then
  echo "WEBHOOK_ALLOW_PRIVATE_URLS=true is not allowed in the all-in-one image: webhooks could reach the API on this container's loopback. Remove it, or use docker compose." >&2
  exit 1
fi

# Caddy (docker/Caddyfile): the public site on $PORT (plain HTTP; the platform's router terminates TLS) unless
# SITE_ADDRESS says otherwise, the API and the web files on the loopback, the internal listener (the voice agent's way
# in) on the loopback only, unless LINEDESK_INTERNAL_BIND=all: then on every interface, for an agent in another
# container on the platform's private network (render.yaml). Only where that port is not reachable from the internet.
INTERNAL_BIND="${LINEDESK_INTERNAL_BIND:-loopback}"
case "$INTERNAL_BIND" in
  loopback | all) ;;
  *)
    echo "LINEDESK_INTERNAL_BIND=$INTERNAL_BIND: use loopback (the default) or all." >&2
    exit 1
    ;;
esac
export SITE_ADDRESS="${SITE_ADDRESS:-:$PORT}"
export API_HOST=127.0.0.1 LINEDESK_API_UPSTREAM_PORT="$API_PORT"
export WEB_HOST=127.0.0.1 LINEDESK_WEB_UPSTREAM_PORT="$WEB_PORT"
export LINEDESK_INTERNAL_PORT="$INTERNAL_PORT" LINEDESK_INTERNAL_BIND="$INTERNAL_BIND"
# No admin endpoint: the API shares this loopback, and nothing here reloads Caddy.
export LINEDESK_CADDY_ADMIN=off
# No LiveKit in this container: /rtc goes to LIVEKIT_UPSTREAM when you run one (host:port), else it answers 502.
export LIVEKIT_UPSTREAM="${LIVEKIT_UPSTREAM:-127.0.0.1:7880}"
# The API trusts Caddy's X-Forwarded-For hop (apps/api/src/client-ip.ts); Caddy decides who the client is.
export TRUSTED_PROXIES="${TRUSTED_PROXIES:-127.0.0.1}"
export LINEDESK_INSTALL_TYPE="${LINEDESK_INSTALL_TYPE:-docker}"
# The site's address (sign-in, links in emails): WEB_ORIGIN and BETTER_AUTH_URL; one of them alone sets the other;
# neither: PUBLIC_URL, else the address Render gives a web service (RENDER_EXTERNAL_URL), so a Render Blueprint needs
# no address typed in.
public_url="${WEB_ORIGIN:-${BETTER_AUTH_URL:-${PUBLIC_URL:-${RENDER_EXTERNAL_URL:-}}}}"
if [ -n "$public_url" ]; then
  export WEB_ORIGIN="${WEB_ORIGIN:-$public_url}" BETTER_AUTH_URL="${BETTER_AUTH_URL:-$public_url}"
  export PUBLIC_URL="${PUBLIC_URL:-$WEB_ORIGIN}"
fi

# Caddy and the API share this environment: the API may check the CSP's LIVEKIT_PUBLIC_URL against a LiveKit URL
# stored in the app (provider-test.ts). With docker compose the proxy has its own environment.
export LINEDESK_PROXY_ENV=shared

stopping=
caddy_pid=
api_pid=

stop() {
  stopping=1
  [ -n "$caddy_pid" ] && kill -TERM "$caddy_pid" 2>/dev/null
  [ -n "$api_pid" ] && kill -TERM "$api_pid" 2>/dev/null
}
trap stop TERM INT

api_started=0
quick_restarts=0
start_api() {
  api_started=$(date +%s)
  PORT="$API_PORT" API_LISTEN_HOST=127.0.0.1 /bin/sh /app/api-entrypoint.sh &
  api_pid=$!
}

caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
caddy_pid=$!
start_api

code=0
while [ -z "$stopping" ]; do
  # A short sleep that the trap interrupts at once.
  sleep 1 &
  wait $! 2>/dev/null
  [ -n "$stopping" ] && break
  if ! kill -0 "$caddy_pid" 2>/dev/null; then
    wait "$caddy_pid"
    code=$?
    echo "caddy exited ($code): stopping the container" >&2
    [ "$code" = 0 ] && code=1
    break
  fi
  if ! kill -0 "$api_pid" 2>/dev/null; then
    wait "$api_pid"
    code=$?
    [ -n "$stopping" ] && break
    if [ "$code" = 0 ]; then
      # A restart to apply settings happens rarely. One that comes back within a minute, again and again, is a loop:
      # wait a little longer each time, and after 5 in a row stop the container (the platform then shows the crash).
      if [ $(($(date +%s) - api_started)) -lt 60 ]; then quick_restarts=$((quick_restarts + 1)); else quick_restarts=0; fi
      if [ "$quick_restarts" -ge 5 ]; then
        echo "the API ended 5 times within a minute of starting: stopping the container" >&2
        code=1
        break
      fi
      echo "the API ended to apply new settings: starting it again"
      sleep "$quick_restarts" &
      wait $! 2>/dev/null
      [ -n "$stopping" ] && break
      start_api
      continue
    fi
    echo "the API exited ($code): stopping the container" >&2
    break
  fi
done

stop
# Wait for both, at most 20 s (Heroku sends SIGKILL after 30 s).
waited=0
while { kill -0 "$caddy_pid" 2>/dev/null || kill -0 "$api_pid" 2>/dev/null; } && [ "$waited" -lt 20 ]; do
  sleep 1
  waited=$((waited + 1))
done
kill -KILL "$caddy_pid" "$api_pid" 2>/dev/null
exit "$code"
