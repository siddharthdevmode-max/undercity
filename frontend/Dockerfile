# ============================================================
# UNDERCITY — FRONTEND DOCKERFILE
# Multi-stage: development + production
# ============================================================

# ── Base ─────────────────────────────────────────────────────
FROM node:22-alpine AS base
RUN apk add --no-cache \
      tini \
      curl \
      wget
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --legacy-peer-deps
EXPOSE 5173
ENTRYPOINT ["/sbin/tini", "--"]

# ── Development ───────────────────────────────────────────────
FROM base AS development
ENV NODE_ENV=development
COPY . .
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ── Production build ──────────────────────────────────────────
FROM base AS builder
ENV NODE_ENV=production
COPY . .
ARG VITE_API_URL
ARG VITE_WS_URL
ARG VITE_TURNSTILE_SITE_KEY
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
RUN npm run build

# ── Production runtime (nginx) ────────────────────────────────
FROM nginx:alpine AS production
RUN apk add --no-cache curl wget
COPY --from=builder /app/dist /usr/share/nginx/html
COPY public/_redirects /usr/share/nginx/html/_redirects
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
