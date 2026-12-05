# ==============================================================================
# Cosmographia · 宇宙纪实录 — Multi-Stage Production Dockerfile
# Targets: Next.js 16 (standalone) + React 19 + Prisma 7 (@prisma/adapter-pg)
# Base: node:22-bookworm-slim (glibc + OpenSSL 3.0 for Prisma 7 schema engine)
# ==============================================================================

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ------------------------------------------------------------------------------
# Stage 1: Full dependencies for build & Prisma client generation
# ------------------------------------------------------------------------------
FROM base AS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ------------------------------------------------------------------------------
# Stage 2: Minimal Prisma 7 CLI runtime for `prisma migrate deploy`
# Keeps devDependencies (ESLint, Vitest, TypeScript, etc.) out of runner image
# while preserving Prisma 7's full `@prisma/config` + engine dependency tree.
# ------------------------------------------------------------------------------
FROM base AS prisma-cli
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/prisma-cli
RUN npm init -y >/dev/null 2>&1 \
  && npm install --no-audit --no-fund --omit=dev prisma@7.10.1 dotenv@18.0.10

# ------------------------------------------------------------------------------
# Stage 3: Generate Prisma 7 client & build Next.js 16 standalone bundle
# ------------------------------------------------------------------------------
FROM base AS builder
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json next.config.mjs tsconfig.json postcss.config.mjs prisma.config.ts ./
COPY prisma ./prisma
COPY public ./public
COPY src ./src

# Client-inlined public build arguments (optional; empty falls back safely)
ARG NEXT_PUBLIC_SITE_URL=""
ARG NEXT_PUBLIC_R2_BASE_URL=""
ARG NEXT_PUBLIC_ASSETS_PROXY_URL=""
ARG NEXT_PUBLIC_CF_ANALYTICS_TOKEN=""

ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_R2_BASE_URL=${NEXT_PUBLIC_R2_BASE_URL}
ENV NEXT_PUBLIC_ASSETS_PROXY_URL=${NEXT_PUBLIC_ASSETS_PROXY_URL}
ENV NEXT_PUBLIC_CF_ANALYTICS_TOKEN=${NEXT_PUBLIC_CF_ANALYTICS_TOKEN}

# Generate src/generated/prisma (placeholder URL is build-step only, not persisted)
RUN DATABASE_URL="postgresql://placeholder:placeholder@127.0.0.1:5432/cosmographia_db" \
    npx --no-install prisma generate \
  && npm run build

# ------------------------------------------------------------------------------
# Stage 4: Hardened non-root production runner
# ------------------------------------------------------------------------------
FROM base AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Mount isolated Prisma 7 CLI at /node_modules so:
# 1) Next.js standalone resolves runtime packages from /app/node_modules first;
# 2) `prisma.config.ts` resolves `prisma/config` & `dotenv/config` via parent /node_modules.
COPY --from=prisma-cli /opt/prisma-cli/node_modules /node_modules
ENV PATH="/node_modules/.bin:${PATH}"
ENV NODE_PATH="/node_modules"

# Copy Next.js 16 standalone output, static assets, and public/ (including public/draco/)
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Copy Prisma 7 config, schema, and SQL migrations required by `prisma migrate deploy`
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=nextjs:nodejs /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma/migrations ./prisma/migrations

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Apply pending Prisma migrations before launching Next.js standalone server
CMD ["sh", "-c", "npx --no-install prisma migrate deploy && exec node server.js"]
