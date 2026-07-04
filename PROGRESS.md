# UNDERCITY — Development Progress

> *"You had your chance. We built it better."*

---

## Phase 0 — Localhost Foundation ✅ COMPLETE
**Dates:** 2026-07-03 → 2026-07-04

### What was built
- **13 services** running in Docker Compose (Postgres, Redis, MinIO, Meilisearch, Prometheus, Grafana, Nginx, MailHog, BullBoard, pgAdmin, Redis Commander, Backend, Frontend)
- **Turbo monorepo** pipeline (lint, typecheck, test, build — all cached)
- **Internal EventBus** — in-process pub/sub for domain events (10/10 tests)
- **Analytics schema** — isolated from game DB, never queries operational tables (8/8 tests)
- **Module boundary linter** — ESLint enforced, cross-module deep imports blocked
- **10 domain modules** scaffolded with barrel exports and READMEs (identity, characters, economy, combat, social, world, systems, moderation, notifications, analytics)
- **Shared types package** — @undercity/shared-types for frontend ↔ backend contract
- **Grafana dashboards** — auto-provisioned (Localhost Overview + HTTP Observability)
- **Prometheus** — scraping backend metrics (db, redis, memory, pools, HTTP histograms)
- **.env.example** — master template with 57+ vars
- **phase0-verify.sh** — 60+ automated infrastructure checks
- **gauntlet.sh** — 50-point security/stress/chaos test suite

### Gauntlet results
- 49 passed / 0 failed / 1 warning
- 1046 backend tests passing
- 180 frontend tests passing
- 50/50 concurrent requests survived
- Redis chaos test (kill + recovery) passed
- SQL injection, XSS, path traversal — all blocked
- CORS locked down
- All protected routes return 401
- No secrets in git (gitleaks enforced)

---

## Phase 1 — Authentication ✅ COMPLETE
**Dates:** 2026-07-04

### What was built
- **Invalid JSON → 400** (was 500 — fixed in errorHandler.ts)
- **Stack traces blocked** from all client responses (dev + prod)
- **Admin force-logout endpoint** — revoke any user's sessions without banning
- **Founder protection** — env-list bypass, "cannot ban yourself" enforced

### What was audited and confirmed already solid
- Firebase token verification ✅
- Email verification enforcement ✅
- Session revocation via revokeRefreshTokens() ✅
- Hard/soft/shadow ban system with 3s cache TTL ✅
- IP logging + new IP alerts ✅
- Ban cache invalidation on logout ✅
- Rate limiting on all auth endpoints ✅
- Audit logging on registration + deletion + bans ✅
- GDPR self-deletion ✅
- Referral system ✅
- MFA support ✅

### Deferred to later phases
- Granular moderator permissions (Phase 6 — when moderators exist)
- Redis auto-reconnect speed improvement (noted, not blocking)

---

## Phase 2 — Character & Account Systems 🔜 NEXT

### Planned
- Character module extraction from flat services
- Canonical player state model
- Stat growth / progression rules
- Hospital / jail / energy / nerve consistency
- Onboarding flow polish

---

## Phase 3 — Economy & Inventory 📋 PLANNED

### Planned
- Item definitions vs item instances separation
- Ledger-backed currency movements everywhere
- Market / trade race-condition hardening
- Currency sinks and inflation controls
- Property / asset ownership consistency

---

## Phase 4 — Social & Realtime 📋 PLANNED

### Planned
- Gang system completion
- Messaging / chat cleanup
- Forum integration
- Notifications event consumers
- Presence system
- WebSocket event contract stabilization

---

## Phase 5 — Crime / Combat Loop 📋 PLANNED

### Planned
- Crime engine modularization
- PvP attack loop completion
- Headhunts integration
- Risk / reward / loss balancing
- Combat logs pipeline
- Anti-abuse integration with trust engine

---

## Phase 6 — Moderation & Admin Tools 📋 PLANNED

### Planned
- Granular moderator permissions (can_ban, can_mute, can_view_audit, etc.)
- Full audit log browser UI
- Report queue with triage workflow
- Undo tools backed by audit log
- Admin force-logout UI

---

## Phase 7 — Production Readiness 📋 PLANNED

### Planned
- Backup / restore drills
- Load testing at real concurrency targets
- Security audit / pen-test
- Deployment pipeline (blue-green / rolling)
- Alert tuning and SLO definition
- Staged rollout plan

---

## Architecture Decisions

| Decision | Choice | Why |
|----------|--------|-----|
| Backend framework | Express + TypeScript | Already built, works, huge ecosystem |
| Database | PostgreSQL 15 | ACID for economy, JSONB for flex data |
| Cache / sessions | Redis 7 | Sessions, rate limits, pub/sub, queues |
| Auth | Firebase + server-side ban check | Identity verification + instant revocation |
| Object storage | MinIO (local) → S3/R2 (prod) | Same API across environments |
| Search | Meilisearch | Fast, simple, self-hosted |
| Monitoring | Prometheus + Grafana | Industry standard, self-hosted |
| Error tracking | Sentry | Exception grouping with full context |
| Job queue | BullMQ (Redis-backed) | Delayed jobs, retries, rate limiting |
| Monorepo | npm workspaces + Turborepo | Shared types, cached pipelines |
| Module architecture | Modular monolith | ACID transactions now, extract later |

---

## Non-Negotiables (from Blueprint §Appendix)

1. Economy operations are always atomic, transactional, and ledger-backed
2. Module boundaries are enforced by tooling, not convention
3. Localhost, staging, and production run the same container images
4. Every migration is backward-compatible at the moment it deploys
5. Nothing sensitive is ever logged; nothing secret is ever committed
6. Analytics never queries the operational database directly

---

*Last updated: 2026-07-04*
