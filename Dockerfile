# Four images from one file: `api` (Hono server, migrates on start), `web` (Caddy + the built SPA),
# `proxy` (Caddy, the entry point in front of both) and `agent` (LiveKit voice agent, optional). A fifth, `app`, is
# api + web + proxy in one container for hosts with one web process per app (Heroku; docs/self-hosting.md).
#   docker build --target api -t linedesk-api .
#   docker build --target web -t linedesk-web .
#   docker build --target proxy -t linedesk-proxy .
#   docker build --target agent -t linedesk-agent .
#   docker build --target app -t linedesk-app .
# The API is the last stage, so a platform that builds this file without a target (Railway, Render,
# Dokku, ...) gets the API, never the empty dev-mode runtime. Keep it last.

FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

# Only the package manifests, the lockfile and our patches of dependencies (patches/, applied by
# pnpm install), so the install layers below are reused until a dependency changes (and new
# workspace packages need no Dockerfile edit).
FROM base AS manifests
COPY . .
RUN find . -type f ! -name package.json ! -name pnpm-lock.yaml ! -name pnpm-workspace.yaml ! -path './patches/*' -delete

# --- api: production dependencies only ---
FROM base AS api-build
COPY --from=manifests /app .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@linedesk/api..." \
    # better-auth lists vitest and drizzle-kit as optional peers; pnpm installs them (with vite,
    # rolldown, esbuild) because the workspace has them. Nothing imports them at runtime.
    && cd node_modules/.pnpm && rm -rf vitest@* @vitest+* vite@* rolldown@* @rolldown+* \
       drizzle-kit@* esbuild@* @esbuild+* @esbuild-kit+* lightningcss* \
       react-dom@* @types+* typescript@* @typescript+* \
    && find . -name "*.map" -delete \
    # pnpm's own records (the whole lockfile, the install time): nothing reads them at runtime. Without them the
    # same packages give the same node_modules layer, also after a lockfile change for another app, so a deploy
    # does not pull and unpack it again (LIN-570).
    && cd /app && rm -f node_modules/.modules.yaml node_modules/.pnpm/lock.yaml node_modules/.pnpm-workspace-state-v1.json
COPY . .
# Tests and their config are not part of the image.
RUN rm -rf apps/api/test apps/api/vitest.config.ts && find apps/api packages -name "*.test.ts" -delete

# --- api bundle: the server and the migration runner in a few files, so the API starts fast (LIN-526) ---
FROM base AS api-bundle
COPY --from=manifests /app .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@linedesk/api..."
COPY . .
RUN node apps/api/scripts/bundle.ts

# --- web: build the SPA, serve it with Caddy ---
FROM base AS web-build
COPY --from=manifests /app .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@linedesk/web..."
COPY . .
# Source maps for Sentry (docs/ci.md, "Sentry source maps"): only the staging and production builds pass the secret
# `sentry_auth_token` and these arguments. The token is mounted for this step alone, never stored in a layer; the maps
# are uploaded and deleted here, so the web image never serves them, also when the upload failed.
ARG SENTRY_ORG
ARG SENTRY_PROJECT
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" pnpm --filter @linedesk/web build \
    && find apps/web/dist -name "*.map" -delete
RUN node scripts/web-bundle-size.mjs apps/web/dist

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
COPY docker/web.Caddyfile /etc/caddy/Caddyfile
COPY docker/web-files.caddy /etc/caddy/web-files.caddy
COPY --from=web-build /app/apps/web/dist /srv
# The caddy binary carries cap_net_bind_service, so it binds 80 without root.
RUN adduser -D -H -u 1000 caddy && chown -R caddy:caddy /data /config
USER caddy
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --start-interval=1s \
  CMD wget -q --spider http://127.0.0.1/ || exit 1

# --- proxy: the entry point. Only the Caddyfile, so the image (and the running container) stays the
# same across updates unless docker/Caddyfile changes. ---
FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS proxy
COPY docker/Caddyfile /etc/caddy/Caddyfile
RUN adduser -D -H -u 1000 caddy && chown -R caddy:caddy /data /config
USER caddy

# --- agent: the voice agent worker. Debian, not Alpine: its audio and WebRTC libraries ship glibc binaries. ---
FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS agent-build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app
COPY --from=manifests /app .
RUN --mount=type=cache,id=pnpm-glibc,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@linedesk/agent..." \
    # Not needed at runtime: the speech model runtime's macOS and Windows binaries,
    # the TypeScript compiler (an optional peer) and Alpine builds of the image library.
    && cd node_modules/.pnpm && rm -rf onnxruntime-node@*/node_modules/onnxruntime-node/bin/*/darwin \
       onnxruntime-node@*/node_modules/onnxruntime-node/bin/*/win32 \
       typescript@* @typescript+* @img+sharp-*linuxmusl* \
    # pnpm's own records, as in api-build: the same packages give the same layer (160 MB compressed; LIN-570).
    && cd /app && rm -f node_modules/.modules.yaml node_modules/.pnpm/lock.yaml node_modules/.pnpm-workspace-state-v1.json
COPY . .

# --- agent bundle: the worker, the job process and the LiveKit Agents SDK in a few files, so the worker and every
# process it keeps warm for a call start in ~2 s of CPU instead of ~7 s (LIN-569). Same base and lockfile as
# agent-build, so the packages it leaves in node_modules have the same paths there. ---
FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS agent-bundle
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app
COPY --from=manifests /app .
RUN --mount=type=cache,id=pnpm-glibc,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@linedesk/agent..."
COPY . .
RUN node apps/agent/scripts/bundle.ts

FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS agent
ENV NODE_ENV=production
WORKDIR /app
# node_modules first, right on the pinned base: a server unpacks a layer again when any layer below it changed, even
# with the layer's download at hand. The apt layer changes with every build without cache, so it goes above (LIN-570).
COPY --from=agent-build --chown=node:node /app/node_modules ./node_modules
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/cache/linedesk/greetings && chown node:node /var/cache/linedesk/greetings
COPY --from=agent-build --chown=node:node /app/apps/agent ./apps/agent
COPY --from=agent-build --chown=node:node /app/packages ./packages
# Node runs the bundle; the sources stay for the command-line scripts (`node src/call-test.ts`). --check fails the
# build if a file the bundle loads from node_modules or the sources is missing.
COPY --chown=node:node scripts/node-bundle.mts ./scripts/
COPY --from=agent-bundle --chown=node:node /app/apps/agent/dist ./apps/agent/dist
RUN node apps/agent/scripts/bundle.ts --check
USER node
WORKDIR /app/apps/agent
# The job processes the worker starts inherit both flags. --experimental-async-context-frame: AsyncLocalStorage without
# async_hooks (Node 24's default), which otherwise run a hook on every Promise of a call, about a tenth of the agent's
# JavaScript CPU per call (LIN-413).
CMD ["node", "--enable-source-maps", "--experimental-async-context-frame", "dist/worker.mjs", "start"]

# --- live: the runtime for dev mode (docker-compose.dev.yml). No code inside: api, web and agent run
# from the source checkout mounted at /app and their node_modules live in a volume (docker/dev-run.mjs),
# so a code change needs no new image. Debian like the agent, so one node_modules fits all three. ---
FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS dev
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

# --- api runtime: the `api` target below (the default, see the top) and the base of the all-in-one `app` ---
# Node runs the bundle from `api-bundle` (built from the TypeScript sources); the sources stay in the image for the
# command-line scripts (`node apps/api/src/setup-code.ts`) and the files the bundle reads next to them.
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS api-runtime
ENV NODE_ENV=production PORT=3100
WORKDIR /app
COPY --from=api-build --chown=node:node /app/node_modules ./node_modules
COPY --from=api-build --chown=node:node /app/apps/api ./apps/api
COPY --from=api-build --chown=node:node /app/packages ./packages
# The bundle reads locales, voice previews and migrations from the sources above; --check fails the build if one is missing.
COPY --from=api-bundle --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node scripts/node-bundle.mts ./scripts/
RUN node apps/api/scripts/bundle.ts --check
ENV LINEDESK_API_BUNDLE=1
COPY --chown=node:node docker/api-entrypoint.sh ./
USER node
EXPOSE 3100
# Every second while it starts, so a deploy goes on as soon as it is up; then every 5 s.
HEALTHCHECK --interval=5s --timeout=3s --retries=20 --start-period=60s --start-interval=1s \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
ENTRYPOINT ["/bin/sh", "/app/api-entrypoint.sh"]

# --- app: the all-in-one image for hosts where services cannot talk privately and only one web process per app gets
# traffic (Heroku's Common Runtime and other one-service hosts; docs/self-hosting.md, "All-in-one image"). The API
# (migrations on start, as in `api`) on the container's loopback and Caddy with the entry point's own Caddyfile (its
# security headers and rules) on $PORT, serving the web app's files itself. docker/app-entrypoint.sh starts both and
# stops the container when either fails, so the platform starts it again. ---
FROM api-runtime AS app
COPY --from=proxy /usr/bin/caddy /usr/bin/caddy
COPY --from=proxy /etc/mime.types /etc/mime.types
USER root
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY docker/web-files.caddy /etc/caddy/web-files.caddy
COPY docker/app-web.caddy /etc/caddy/sites/app-web.caddy
COPY --from=web-build /app/apps/web/dist /srv
# Readable for any user: the files keep the modes of the checkout they were built from.
RUN chmod -R a+rX /etc/caddy /srv
USER node
# Root-owned, so the node user cannot change what starts the container.
COPY --chmod=0755 docker/app-entrypoint.sh ./
# Caddy keeps its state under /tmp: a platform may run the container as another user than `node`.
ENV PORT=8080 XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --retries=20 --start-period=60s --start-interval=1s \
  CMD wget -qO- http://127.0.0.1:${LINEDESK_APP_API_PORT:-3101}/healthz || exit 1
ENTRYPOINT ["/bin/sh", "/app/app-entrypoint.sh"]

# --- api: the default target (see the top). Keep it last. ---
FROM api-runtime AS api
