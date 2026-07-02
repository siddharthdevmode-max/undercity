# ============================================================
# UNDERCITY — BACKEND DOCKERFILE
# Multi-stage: development + production
# ============================================================

# ── Base ─────────────────────────────────────────────────────
FROM node:22-alpine AS base
RUN apk add --no-cache \
      tini \
      postgresql-client \
      curl \
      wget
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --legacy-peer-deps
EXPOSE 5000
ENTRYPOINT ["/sbin/tini", "--"]

# ── Development ───────────────────────────────────────────────
FROM base AS development
ENV NODE_ENV=development
COPY . .
CMD ["npm", "run", "dev"]

# ── Production build ──────────────────────────────────────────
FROM base AS builder
ENV NODE_ENV=production
COPY . .
RUN npm run build

# ── Production runtime ────────────────────────────────────────
FROM node:22-alpine AS production
RUN apk add --no-cache \
      tini \
      postgresql-client \
      curl \
      wget
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --legacy-peer-deps
COPY --from=builder /app/dist ./dist
COPY migrations ./migrations
EXPOSE 5000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/run.js"]
