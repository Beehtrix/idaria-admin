# syntax=docker/dockerfile:1.7
#
# idaria Admin — Next.js standalone build. The core's release pipeline builds
# and publishes this image as ghcr.io/byte5ai/idaria-web-ui.
# Multi-stage: install deps → build standalone → copy a thin runtime image.

# --- deps -------------------------------------------------------------------
FROM node:26.15.0-slim AS deps
WORKDIR /app
# `.npmrc` sets legacy-peer-deps; without it `npm ci` refuses the tree.
COPY package.json package-lock.json .npmrc ./
# A dropped registry connection fails the whole image build; retrying in npm
# is cheaper than re-running the job.
ENV NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=20000 \
    NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=120000
RUN npm ci --no-audit --no-fund

# --- builder ----------------------------------------------------------------
FROM node:26.15.0-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# MIDDLEWARE_URL is a RUNTIME setting: /bot-api/* and /p/* are route handlers
# that read it per request (src/lib/core/middleware-proxy.ts, ADR-0161). Never
# add a build ARG for it.
RUN npm run build

# --- runtime ----------------------------------------------------------------
FROM node:26.15.0-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Build identity, read per request by src/lib/core/app-version.ts and reported
# by /health, so it belongs in the runtime stage.
ARG IDARIA_VERSION=
ENV IDARIA_VERSION=${IDARIA_VERSION}
RUN if [ -z "$IDARIA_VERSION" ]; then \
      printf '%s\n' \
        '==============================================================' \
        'WARNING: IDARIA_VERSION build arg is EMPTY (admin image).' \
        '/health will report version "unknown".' \
        'Fine for a local build; releases pass --build-arg IDARIA_VERSION=sha-<8>.' \
        '==============================================================' >&2; \
    fi
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# Standalone output plus the static assets Next expects next to server.js.
# `messages/` is part of the standalone tree (outputFileTracingIncludes in
# next.config.ts): the catalogues are read from disk per request.
# Owned by `node` so the server can still write its cache under .next/.
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
# The entry point: server.js with the canvas WebSocket relayed to the
# middleware (Next's route handlers cannot upgrade a connection).
COPY --from=builder --chown=node:node /app/scripts/runtime/idaria-server.mjs /app/scripts/runtime/canvas-ws-proxy.mjs ./

USER node

EXPOSE 3000
CMD ["node", "idaria-server.mjs"]
