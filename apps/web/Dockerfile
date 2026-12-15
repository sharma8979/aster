# syntax=docker/dockerfile:1
# Build from the apps/web directory:   docker build -t testmaster-web --target web .
#                                       docker build -t testmaster-worker --target worker .
ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ── dependencies (cached until the lockfile changes)
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ── build
FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# Build-time placeholders only so Next can compile; real values are provided at runtime.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" AUTH_SECRET="build-time-only-placeholder-not-used-at-runtime-0000" npm run build

# ── web: minimal standalone server
FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN useradd --system --uid 1001 app
COPY --from=builder --chown=app /app/.next/standalone ./
COPY --from=builder --chown=app /app/.next/static ./.next/static
COPY --from=builder --chown=app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ── worker: background jobs + migrations (needs the full source and dev tooling: tsx, prisma CLI)
FROM builder AS worker
ENV NODE_ENV=production
RUN useradd --system --uid 1001 app && chown -R app /app
USER app
CMD ["npm", "run", "worker"]