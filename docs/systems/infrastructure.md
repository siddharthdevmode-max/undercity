# Undercity — Infrastructure System

**Status:** LOCALHOST PERFECT ✅
**Last verified:** 2026-07-01

---

## What This System Is

Infrastructure is everything that makes the game run but isn't a game feature itself. It's the foundation on which every game system operates.

Includes:
- HTTP server (Express + TypeScript)
- Database access (PostgreSQL)
- Cache + queues (Redis + BullMQ)
- Real-time messaging (Socket.io)
- Authentication middleware (Firebase Admin)
- Rate limiting
- Error handling
- Logging (Winston)
- Monitoring (Prometheus)
- Reverse proxy (Nginx)
- Container orchestration (Docker Compose)
- Game tick (every-minute background loop)
- Development scripts

---

## Architecture
┌─────────────┐
│ Browser │
└──────┬──────┘
│
┌───▼────────┐
│ Nginx │ ← Reverse proxy, rate limiting, security headers
└───┬────────┘
│
┌───▼──────────┐
│ Backend API │ ← Express + TypeScript, all game logic
└──┬───────┬──┬┘
│ │ │
┌──▼──┐ ┌─▼─┐ ┌─▼─────────┐
│ PG │ │Rds│ │ Firebase │
└─────┘ └─┬─┘ └───────────┘
│
┌───────▼────────┐
│ BullMQ Queues │ ← Background jobs
└────────────────┘
---

## Files (152 total)

See `INFRASTRUCTURE.md` at repo root for complete file list.

Core files:
- `backend/src/app.ts` — Express app + middleware
- `backend/src/server.ts` — Boot sequence
- `backend/src/run.ts` — Env loader
- `backend/src/config/*` — All service connections
- `backend/src/middleware/*` — HTTP middleware
- `backend/src/services/gameTick.ts` — Game loop
- `infra/docker-compose.local.yml` — All 10 services
- `scripts/dev-start.sh` — One-command boot

---

## Services (10 local)

| Service | Port | Purpose |
|:---|:---|:---|
| PostgreSQL | 5432 | Primary database |
| Redis | 6379 | Cache + queues + sessions |
| Backend | 5000 | Node.js API |
| Frontend | 5173 | Vite dev server |
| Nginx | 8080 | Reverse proxy |
| pgAdmin | 5050 | DB browser |
| Redis Commander | 8081 | Redis browser |
| MailHog | 8025 | Email inbox |
| BullBoard | 8083 | Queue monitor |
| Prometheus | 9090 | Metrics |

---

## Key Configuration Files
backend/.env → All env variables
backend/firebase-service-account.json → Firebase Admin credentials
infra/docker-compose.local.yml → Service definitions
infra/nginx/nginx.conf → Nginx config
infra/prometheus/prometheus.yml → Metrics scrape config

All secrets are gitignored.

---

## Game Tick

Runs every 60 seconds. Handles:
- Energy regen (tier-based)
- Nerve regen (tier-based)
- Health regen
- Happiness decay
- Vault deposit maturities
- Overseas bank maturities
- Market listing expiries
- Headhunt expiries
- Pledge processing (Church → The Pillar)
- Marriage anniversary
- Divorce proposal expiry
- Casino token daily reset
- Tier expiry check
- Online user count

Has circuit breaker: 3 failures → 5 minute pause + alert.

---

## API Endpoints (infrastructure-owned)

| Method | Path | Purpose |
|:---|:---|:---|
| GET | `/api/v1/health` | Basic health check |
| GET | `/api/v1/health/detailed` | Full system status |
| GET | `/api/health/metrics` | Prometheus metrics |
| GET | `/api/v1/challenge` | UAC challenge token |
| ANY | `/dev/*` (honeypot) | Bot trap |

---

## Middleware Stack (applied to every request)

1. `trackRequests` — for graceful shutdown
2. `requestTimeout` — 30s max
3. `setupSecurityMiddleware` — helmet, CSP, security headers
4. `requestId` — attach trace ID
5. `ipBlacklist` — Redis-based IP block
6. `globalLimiter` — rate limit per IP
7. `cors` — origin whitelist
8. `morgan` — HTTP logging
9. `express.raw` (webhooks only) — for signature verification
10. `express.json` — body parsing
11. `sanitizeBody/Query/Params` — XSS/injection prevention
12. `apiVersion` header — X-API-Version: 1
13. `maintenanceCheck` — reject if maintenance mode

---

## Business Rules

### Rate limiting
- Global: 100 req/min per IP
- Auth: 10 req/15min per IP
- Auth /me: 60 req/min per user
- Bank: 30 req/min per user
- Church routes: 30 req/min per user

### Brute force lockout
- 10 failed auth attempts in 15 min
- Result: 1 hour lockout per IP

### Session revocation
- Logout → revoke Firebase tokens + clear caches
- Account delete → same + hard ban flag

---

## Data Integrity Rules

- All money uses BIGINT (no float precision loss)
- All mutations use `withTransaction` (atomic commits)
- Nested transactions use `withSavepoint`
- Users soft-deleted (not hard-deleted)
- All bank operations logged to `bank_transactions`
- All credit operations logged to `credit_transactions`
- All admin actions logged to `admin_audit_log`
- All auth actions logged to `auth_access_log`

---

## Security Rules

- Secrets never committed
- Passwords never logged
- Firebase tokens never logged in full (only first 8 chars)
- Rate limiting on every mutation endpoint
- Idempotency keys on all financial mutations
- CORS locked to allowed origins
- Security headers via Helmet
- SQL injection prevention via parameterized queries + sanitize middleware
- XSS prevention via input sanitization

---

## Real-Time Features

Socket.io events (backend → frontend):
- `stats:update` — stat changes
- `notification` — general notifications
- `stats:online` — online count broadcast
- `wedding:*` — ceremony events
- `notifications:count` — unread badge update

All events per-user (`user:{uid}`) or global (`game:global`).

---

## Known Limitations

- Compression middleware installed but not wired (Docker network issue)
- Integration tests have 7 known failures documented in `docs/KNOWN_TEST_LIMITATIONS.md`

---

## Verification (Level 1 Perfect Localhost)

- ✅ All 10 services healthy
- ✅ Backend lint: 0 errors
- ✅ Backend typecheck: 0 errors
- ✅ Backend tests: 1037/1037
- ✅ Frontend lint: 0 errors
- ✅ Frontend build: clean
- ✅ Frontend tests: 180/180
- ✅ 44 migrations applied
- ✅ Game tick running (verified advancing)
- ✅ Real Firebase auth verified (2 real users created via browser)
- ✅ Rate limiting triggers correctly
- ✅ CORS blocks evil origins
- ✅ All security headers present
- ✅ pgAdmin login works
- ✅ Redis Commander login works
- ✅ BullBoard login works
- ✅ Prometheus scrapes backend metrics
- ✅ Nginx proxies correctly
- ✅ MailHog reachable


