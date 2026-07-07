# UNDERCITY — Localhost Services & Tools

### Complete inventory of every service running in local development

---

## CORE APPLICATION SERVICES

### 1. Backend API

Container: undercity_backend
Port: 5000
URL: http://localhost:5000
Tech: Node.js 22 + Express + TypeScript
Purpose: All game API endpoints (41 routes, 39 services)
Health: http://localhost:5000/api/v1/health
Metrics: http://localhost:5000/api/health/metrics
API Docs: http://localhost:5000/api/docs
Restart: docker compose -f infra/docker-compose.local.yml restart backend
Logs: docker logs undercity_backend --tail=50

text

### 2. Frontend

Container: undercity_frontend
Port: 5173
URL: http://localhost:5173
Tech: React 19 + TypeScript + Vite
Purpose: The player-facing game UI (47 pages)
Health: http://localhost:5173 (any 200 response)
Restart: docker compose -f infra/docker-compose.local.yml restart frontend
Logs: docker logs undercity_frontend --tail=50

text

---

## DATA LAYER SERVICES

### 3. PostgreSQL (Primary Database)

Container: undercity_postgres
Port: 5432
Image: postgres:15.18-alpine
Purpose: All persistent game data (76 tables, 56 migrations)
DB name: undercity
Username: postgres
Password: undercity_dev_pass (local only)
Health: pg_isready check
Data: Named volume 'pgdata' (persists between restarts)

Key tables:
users Player accounts + stats
gyms + subs 50 gyms, lifetime memberships
crimes 25 crimes across 5 tiers
bank_transactions Immutable money ledger
vault_deposits Locked bank savings
pvp_attacks Combat history
referrals + milestones Referral reward tracking
calendar_events General + personal events
analytics.\* Isolated analytics schema (4 tables)
(76 total tables)

Backup: backend/scripts/backupDatabase.ts
Migration: node-pg-migrate (55 migrations applied)
Reset: bash scripts/dev-stop.sh --reset

text

### 4. Redis

Container: undercity_redis
Port: 6379
Image: redis:7.4-alpine
Purpose: Sessions, cache, rate limits, queues, pub/sub
Config: appendonly yes, maxmemory 256mb, noeviction policy
Data: Named volume 'redisdata' (persists between restarts)

Key namespaces:
ban:hard:{uid} Hard ban cache (3s TTL)
ban:soft:{uid} Soft ban cache (30s TTL)
roles:{uid} Role cache (15s-60s TTL)
auth:ip-log:{uid}:{ip} IP logging cooldown
auth:seen:{uid} Last-seen update cooldown
gametick:count Current tick number
stats:live:v2 Live stats cache (30s TTL)
bull:\* BullMQ job queues

text

### 5. MinIO (Object Storage)

Container: undercity_minio
Port API: 9000
Port UI: 9001
Image: minio/minio:RELEASE.2024-01-16
Purpose: Avatar storage, exports, backups (S3-compatible)
Console: http://localhost:9001
Username: undercity_admin
Password: undercity_minio_pass
Buckets:
undercity-avatars Player profile images
undercity-exports GDPR data exports
undercity-backups Database backup files
Data: Named volume 'minio_data'
Note: In production, replaced by Cloudflare R2 or AWS S3

text

### 6. Meilisearch (Search Engine)

Container: undercity_meilisearch
Port: 7700
Image: getmeili/meilisearch:v1.6
Purpose: Player search, item search, market search
Health: http://localhost:7700/health
API Key: undercity_meili_master_key_dev (local only)
Indexes:
players Player username search
items Item name/description search
market Market listing search
Data: Named volume 'meilisearch_data'
Note: In production, same service with different API key

text

---

## REVERSE PROXY

### 7. Nginx

Container: undercity*nginx
Port: 8080
Image: nginx:1.27-alpine
Purpose: Routes /api/* to backend, /socket.io/\_ to backend WebSocket
URL: http://localhost:8080
Config: infra/nginx/nginx.conf
Features:

/api/ → backend:5000
/socket.io/ → backend:5000 (WebSocket upgrade)
/api/v1/health → no-log pass-through
Security headers (X-Frame-Options, X-Content-Type-Options)
Gzip compression
Note: In production, also handles TLS termination
text

---

## MONITORING & OBSERVABILITY

### 8. Prometheus (Metrics Collection)

Container: undercity_prometheus
Port: 9090
Image: undercity-prometheus:local (custom Dockerfile)
Purpose: Scrapes and stores metrics from backend
URL: http://localhost:9090
Config: infra/prometheus/prometheus.yml (baked into image)
Scrape targets:
undercity-backend http://backend:5000/api/health/metrics (15s)
prometheus http://localhost:9090/metrics (15s)
Retention: 7 days local
Note: Dockerfile used (not bind mount) to fix WSL2 bug

text

### 9. Grafana (Metrics Visualization)

Container: undercity_grafana
Port: 3002
Image: grafana/grafana:11.6.1
Purpose: Visual dashboards for all metrics
URL: http://localhost:3002
Username: admin
Password: undercity_admin
Datasource: Prometheus (auto-provisioned)
Dashboards (auto-provisioned):
Undercity Localhost Overview

- Backend/DB/Redis up indicators
- DB/Redis latency timeseries
- Memory usage chart
- DB pool stats (main + tick)
  Undercity HTTP Observability
- Requests/sec
- P50/P95 latency by path
- 5xx error rate
- Request count by status
  Data: Named volume 'grafana_data'
  Config: infra/grafana/provisioning/ (auto-loads on startup)

text

---

## DEVELOPER TOOLS

### 10. pgAdmin (Database GUI)

Container: undercity_pgadmin
Port: 5050
Image: dpage/pgadmin4:8.14
Purpose: Visual Postgres query + table browser
URL: http://localhost:5050
Email: admin@undercity.gg
Password: undercity_admin
Note: Connect to: undercity_postgres:5432

text

### 11. Redis Commander (Redis GUI)

Container: undercity_redis_gui
Port: 8081
Image: rediscommander/redis-commander:latest
Purpose: Browse and inspect Redis keys + values
URL: http://localhost:8081
Username: admin
Password: undercity_admin
Connected: undercity_redis:6379

text

### 12. BullBoard (Job Queue Dashboard)

Container: undercity_bullboard
Port: 8083
Image: custom (infra/bullboard/Dockerfile)
Purpose: Visualize BullMQ job queues (email, events, etc.)
URL: http://localhost:8083
Username: admin
Password: undercity_admin
Queues shown:
email-queue Outbound email jobs
game-events Game tick event jobs
(others as added)
Health: http://localhost:8083/health

text

### 13. MailHog (Email Testing)

Container: undercity_mailhog
Port SMTP: 1025
Port UI: 8025
Image: mailhog/mailhog:v1.0.1
Purpose: Catches all outbound emails in dev (nothing sent for real)
URL: http://localhost:8025
Username: (none required)
Note: All emails from backend land here in development
Welcome emails, verification emails, ban notices, etc.
In production: replaced by Resend

text

---

## SERVICE SUMMARY TABLE

Service | Port | URL | Credentials
─────────────────────┼───────┼────────────────────────────┼─────────────────────────────
Backend API | 5000 | http://localhost:5000 | Firebase token (JWT)
Frontend | 5173 | http://localhost:5173 | (none / Firebase login)
Nginx Proxy | 8080 | http://localhost:8080 | (routes to backend)
PostgreSQL | 5432 | (internal) | postgres / undercity_dev_pass
Redis | 6379 | (internal) | (no password locally)
MinIO API | 9000 | http://localhost:9000 | undercity_admin / undercity_minio_pass
MinIO Console | 9001 | http://localhost:9001 | undercity_admin / undercity_minio_pass
Meilisearch | 7700 | http://localhost:7700 | undercity_meili_master_key_dev
Prometheus | 9090 | http://localhost:9090 | (none)
Grafana | 3002 | http://localhost:3002 | admin / undercity_admin
pgAdmin | 5050 | http://localhost:5050 | admin@undercity.gg / undercity_admin
Redis Commander | 8081 | http://localhost:8081 | admin / undercity_admin
BullBoard | 8083 | http://localhost:8083 | admin / undercity_admin
MailHog UI | 8025 | http://localhost:8025 | (none)
MailHog SMTP | 1025 | (SMTP server) | (none)

text

---

## TESTING TOOLS (installed, not containerized)

Unit Testing: Vitest (backend + frontend)
Integration Testing: Vitest + Supertest
E2E Testing: Playwright (frontend/src/e2e/)
Load Testing: k6 (to install: brew install k6 or snap install k6)
Security Scanning: OWASP ZAP (to install: https://www.zaproxy.org/download/)
Accessibility: axe CLI (npm install -g @axe-core/cli)
OR axe DevTools browser extension
Performance: Chrome Lighthouse (built into Chrome DevTools)
API Testing: curl (built-in) + scripts/gauntlet.sh
Code Coverage: @vitest/coverage-v8 (already installed)

text

---

## MONITORING TOOLS (running locally)

Metrics: Prometheus + Grafana (see above)
Error Tracking: Sentry (configured via SENTRY_DSN env var)
In localhost: errors logged to console + Grafana
Uptime: phase0-verify.sh checks all 13 services
Queue Visibility: BullBoard (see above)
DB Inspection: pgAdmin (see above)
Redis Inspection: Redis Commander (see above)
Email Preview: MailHog (see above)
Log Analysis: docker logs {container_name}
OR: infra/grafana for structured log queries

text

---

## FUTURE SERVICES (not yet added to localhost)

These will be added in later localhost phases:

PHASE 3 additions:
Loki (log aggregation) → structured log querying in Grafana
Tempo (distributed trace) → request tracing across services

BETA additions:
Uptime Robot → external uptime monitoring
Better Stack → on-call alerting
Cloudflare R2 → replaces MinIO in production
Resend → replaces MailHog in production
Vault / Doppler → secrets management in production

text

---

## HOW TO START EVERYTHING

```bash
# First time
git clone <repo>
cd undercity-dev
cp .env.example backend/.env        # fill in real values
pnpm setup                          # OR: bash scripts/dev-start.sh

# Daily development
bash scripts/dev-start.sh           # starts all 13 containers

# Stop
bash scripts/dev-stop.sh            # stops, keeps data
bash scripts/dev-stop.sh --reset    # stops + wipes all data

# Verify everything is healthy
bash scripts/phase0-verify.sh       # 60+ infrastructure checks
bash scripts/gauntlet.sh            # 50-point security + chaos test

# Run tests
npm run test                        # all unit tests (both apps)
npm --prefix backend run test:integration  # integration tests
KNOWN LOCALHOST LIMITATIONS
text

1. MinIO parity=0 warning
   → Acceptable for localhost. Single-node storage.
   → In production: MinIO cluster or Cloudflare R2.

2. Redis noeviction policy
   → Will OOM before evicting keys.
   → Intentional for game data (ban cache, sessions must never be silently dropped).
   → Monitor Redis memory in Grafana.

3. WebSocket via Vite proxy (localhost:5173)
   → Socket connects through Vite dev server proxy.
   → In production: direct to backend via Nginx.
   → Reconnection delay slightly higher in dev.

4. Prometheus scrape interval: 15 seconds
   → Metric graphs have up to 15s lag.
   → Acceptable for localhost monitoring.

5. Game tick not running by default
   → Set ENABLE_GAME_TICK=true in backend/.env to enable.
   → Default off because it fires every 60s and fills logs.

6. No real email
   → All emails go to MailHog (http://localhost:8025).
   → Set EMAIL_PROVIDER=resend and RESEND_API_KEY for real emails.

7. Firebase credentials required
   → Need real Firebase project for auth to work.
   → See docs/systems/authentication.md for setup.
Last updated: 2026-07-06
```
