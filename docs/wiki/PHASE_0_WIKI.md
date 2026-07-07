# UNDERCITY — PHASE 0 WIKI

## Localhost Foundation — Complete Reference

> **Status:** ✅ COMPLETE  
> **Completed:** July 2026  
> **Tests:** 1051 passing  
> **Gauntlet:** 49/50 (1 design warning)  
> **Next phase:** Phase 1 — Auth & Security Baseline

---

## What Phase 0 Is

Phase 0 is the **foundation layer**. It has nothing to do with gameplay.
It is the platform everything else runs on.

If Phase 0 is wrong, everything built on top of it will eventually fail.
If Phase 0 is right, it runs untouched for years.

This wiki documents every decision made, every component chosen,
and every test that proves it works. When something breaks in 2028,
this document tells you what was intended.

---

## The 13 Services

Every service has a reason. None were added for fun.

```
┌────────────────────────────────────────────────────────────────────┐
│ Service              │ Port  │ Why it exists                       │
├──────────────────────┼───────┼─────────────────────────────────────┤
│ Backend API          │ 5000  │ All game logic                       │
│ Frontend             │ 5173  │ Player-facing UI                     │
│ Nginx                │ 8080  │ Reverse proxy + WebSocket routing    │
│ PostgreSQL           │ 5432  │ Primary database (ACID economy)      │
│ Redis                │ 6379  │ Sessions + cache + queues + pub/sub  │
│ MinIO                │ 9000  │ Object storage (avatars, exports)    │
│ MinIO Console        │ 9001  │ Dev tool: browse stored files        │
│ Meilisearch          │ 7700  │ Player + item + market search        │
│ Prometheus           │ 9090  │ Metrics collection + storage         │
│ Grafana              │ 3002  │ Metrics visualization + dashboards   │
│ pgAdmin              │ 5050  │ Dev tool: DB browser + query         │
│ Redis Commander      │ 8081  │ Dev tool: Redis key inspector        │
│ BullBoard            │ 8083  │ Dev tool: job queue visualizer       │
│ MailHog SMTP         │ 1025  │ Dev tool: catch all outbound email   │
│ MailHog UI           │ 8025  │ Dev tool: read caught emails         │
└──────────────────────┴───────┴─────────────────────────────────────┘
```

### Why 13 services and not fewer

**Could you use fewer?**  
Yes. You could run Postgres + Redis + Backend.  
That would be a simpler dev environment.

**Why we don't:**

- MinIO means S3 code is tested locally (no "works in prod but not in dev")
- Meilisearch means search code is tested locally
- Prometheus + Grafana means you know when something is wrong
  _before_ a player reports it
- MailHog means email flows are testable without sending real emails
- The monitoring stack on localhost = the monitoring stack in production
  (same config, same dashboards, same alerts — only values differ)

---

## The Architecture Decisions

### Decision 1: Modular Monolith

**What:** One backend process, internally partitioned into domain modules.

**Why not microservices:**  
The economy needs ACID transactions across multiple domain operations.
A transfer that deducts from wallet A and credits wallet B must be one
database transaction. Microservices would require sagas or 2PC — both
are complexity we don't need at this scale.

**Why not pure monolith:**  
Without enforced boundaries, every service ends up importing from every
other service. The codebase becomes a ball of mud in 6 months.

**What we built:**  
Module folders with barrel exports (`index.ts`).
ESLint rules that block cross-module deep imports.
Domain events via EventBus for loose coupling.

**When to extract:**  
When a module needs independent scaling (WebSocket gateway first),
independent deployment cadence, or becomes an operational hazard
to co-locate. Not before. The seams are already there.

---

### Decision 2: PostgreSQL over anything else

**What:** ACID-compliant relational database for all game data.

**Why not MongoDB:**  
The economy is relational. A trade between Player A and Player B
involves: deducting A's money, crediting B's money, transferring item
ownership, logging the ledger entry — all in one transaction.
MongoDB's multi-document transaction story is weaker and unnecessary.

**Why BIGINT for money and stats:**  
JavaScript's `number` type is a 64-bit float. Float arithmetic loses
precision above 2^53 (~9 quadrillion). Player stats target 10 billion+.
Player money can compound via bank interest for years.
`BIGINT` is exact integer arithmetic. No rounding errors. Ever.

**What we built:**  
All `money`, `credits`, `strength`, `speed`, `defense`, `dexterity`
columns are `BIGINT`. Explicit in every migration.

---

### Decision 3: Redis for sessions, not JWT-in-localStorage

**What:** Server-side session management via Redis.

**Why not pure JWT:**  
If a player is banned and their JWT hasn't expired (up to 1 hour),
they can still play. In a game with real-money items and social damage,
1 hour of a banned user continuing to operate is unacceptable.

**What we built:**  
Firebase verifies identity once at login.
We create a Redis session record immediately.
Every request checks Redis (not Firebase).
Ban a player → delete their session → they are logged out in <3 seconds.

**The cache TTL:**  
Hard ban cache: 3 seconds (ultra-fast enforcement).
Soft ban cache: 30 seconds (adequate for non-emergency).
Role cache: 15 seconds for admins, 60 seconds for players.

---

### Decision 4: BullMQ for background jobs

**What:** Redis-backed job queue for async processing.

**Why not cron:**  
Cron jobs on a single server are not reliable at scale and have no
retry logic, no dead-letter queue, no visibility.

**What BullMQ gives:**

- Email delivery (async, retriable)
- Game tick events (scheduled)
- Economy maturity processing (vault deposits, overseas)
- Idempotency by job ID

**Why not Temporal:**  
Temporal is excellent for long-running, complex workflows with
durable state. Our jobs are simple: send email, process vault,
update tick. BullMQ is sufficient and already integrated with Redis.
Add Temporal only when jobs need multi-step orchestration with
durable state across failures.

---

### Decision 5: Turbo for monorepo orchestration

**What:** Turborepo for task caching and pipeline definition.

**Why:** With backend + frontend + packages, running `npm run lint`
should not run linters in packages that haven't changed.
Turbo tracks file hashes and caches results.
After the first run, a no-change lint run takes <200ms.

**What we kept:** npm workspaces (not pnpm) because the lockfiles
were already established and pnpm migration adds risk with no benefit
at current scale.

---

### Decision 6: Module boundary enforcement by ESLint

**What:** ESLint rules that physically prevent illegal cross-module imports.

**Why:** Without tooling enforcement, "don't import from other modules"
is a guideline that gets violated under deadline pressure.
With tooling enforcement, the violation is a lint error that blocks commits.

**What we built:**  
`eslint.config.mjs` contains per-module override rules.
Each module can import from `common/`, `config/`, `utils/`.
Each module can import from another module's `index.ts` barrel.
Each module CANNOT import another module's internal files directly.

**To verify:** `npm --prefix backend run lint:modules`

---

### Decision 7: Analytics schema isolation

**What:** Analytics events stored in a separate `analytics` schema,
never joined with `public` schema.

**Why:** TORN's biggest scaling mistake is running analytics/dashboard
queries against the live operational database.
Those queries compete for connections and locks with player actions.
At peak load, your bank transfer slows down because someone is
generating a weekly report.

**What we built:**  
Domain events from EventBus are consumed by `AnalyticsService`.
AnalyticsService buffers and batch-inserts to `analytics.domain_events`.
If analytics DB is slow: the game never notices. The buffer just grows.
If analytics crashes: it logs the error and drops the batch silently.
The game continues. Analytics is never on the critical path.

**Tables:**  
`analytics.domain_events` — raw event log (all domain events)  
`analytics.economy_snapshots` — daily economy health snapshots  
`analytics.player_funnel_events` — registration → first crime → retention  
`analytics.moderation_metrics` — ban/report rates over time

---

### Decision 8: Internal EventBus

**What:** In-process pub/sub for domain events between modules.

**Why:** The alternative is direct service-to-service calls.
`crimeService` calls `economyService` which calls `notificationService`.
This creates tight coupling. If one service throws, the whole chain fails.
More importantly: when you extract a module to a separate service,
you have to rewire all the calls.

**What we built:**  
`common/events/EventBus.ts` — singleton, in-process.
All modules publish events. All modules subscribe to events.
No module calls another module's internal functions directly.

**When this transport changes:**  
When the first module is extracted to its own service,
replace the EventBus transport with NATS or Redis Streams.
Publisher/subscriber code stays identical.
The `publish()` and `subscribe()` interface doesn't change.

---

## The Security Decisions

### gitleaks on every commit

Every commit is scanned for credential patterns.
If a secret is detected, the commit is blocked.
This has caught:

- Firebase service account references
- Curl auth patterns in shell scripts

**Rule:** If gitleaks blocks you, fix the code. Never bypass unless
you have reviewed and confirmed it is a false positive with a documented
reason in `.gitleaks.toml`.

---

### .env.example completeness

`.env.example` must contain **every** environment variable the application
reads. No developer should ever have to go hunting for missing env vars.

**Verification:**

```bash
grep "^[A-Z_]*=" backend/.env | cut -d= -f1 | while read key; do
  grep -qE "^${key}=|^# ${key}=" .env.example 2>/dev/null || echo "MISSING: $key"
done
```

Current status: **0 missing variables**.

---

### No real credentials in committed files

**backend/.env.test** — uses local Docker defaults only.
No real Firebase credentials. No real Sentry DSN.
No real payment keys.

**firebase-service-account.json** — gitignored.
NOT committed. Verified by gitleaks.

**backend/.env** — gitignored. Not committed.

---

### Stack traces never reach the client

Fixed in Phase 1. `errorHandler.ts` was returning stack traces
in development mode responses. This was removed.

The stack trace is logged server-side with the `requestId`.
The client receives only the `requestId` and a generic message.
To debug: grep server logs for the `requestId`.

---

## The Testing Architecture

### 4-tier test pyramid

```
                    ┌─────────────────┐
                    │   Manual pass   │  ← human eyes, every release
                    ├─────────────────┤
                    │   Gauntlet      │  ← 50-point automated probe
                    ├─────────────────┤
                    │  Integration    │  ← real DB + Redis
                    ├─────────────────┤
                    │   Unit tests    │  ← 1051 tests, no Docker
                    └─────────────────┘
```

### Unit test conventions

**Location:** `backend/src/__tests__/*.test.ts`  
**Runner:** Vitest  
**Mock pattern:**  
All mocks declared before imports (vi.mock() is hoisted).  
No `resetModules()` (breaks singleton sharing between EventBus and services).  
Each test file clears mocks in `beforeEach`.

**Singleton gotcha (learned the hard way):**  
Services like `AnalyticsService` read config at `initialize()` time, NOT
in the constructor. This allows tests to set `process.env` before calling
`initialize()`. If you put config reading in the constructor, the singleton
is frozen at import time and tests can't control it.

---

### The Gauntlet

`scripts/gauntlet.sh` — 50 automated checks.

```
Checks:
  10A — Backend unit tests (1051)
  10B — Frontend unit tests (180)
  10C — Auth protection (15 routes must return 401)
  10D — Public routes (6 routes must return 200)
  10E — Security headers (X-Frame, CSP, nosniff, etc.)
  10F — CORS enforcement (allow known, block unknown)
  10G — Injection probing (SQL, XSS, path traversal, oversized body)
  10H — Rate limiting (auth endpoint throttling)
  10I — Error handling (JSON responses, no stack traces)
  10J — Database integrity (no negative balances, no orphans)
  10K — Chaos test (Redis kill → verify degraded → recover → verify ok)
  10L — Concurrent stress (50 simultaneous requests, all succeed)
```

**Known permanent warning (1):**  
Rate limiter on `/api/v1/health` does not trigger in 20 requests.
This is **correct** — health endpoints are intentionally not rate-limited.
The auth endpoints ARE rate-limited. The warning is a test script
limitation, not a system bug.

**Chaos test detail:**  
The chaos test kills Redis and polls until the backend reports `degraded`.
Then restarts Redis and polls until the backend reports `ok` again.
This proves ioredis auto-reconnect works correctly.
The poll is adaptive (2s intervals, max 60s) — no fixed sleep timing issues.

---

### Phase 0 Verify Script

`scripts/phase0-verify.sh` — 60+ infrastructure checks.

```
Sections:
  1. Infrastructure — 13 containers running
  2. Service health — all HTTP endpoints responding
  3. Prometheus targets — both targets UP
  4. Grafana provisioning — datasource + 2 dashboards
  5. Metrics endpoint — all key metrics present
  6. Database — migrations, analytics schema, tables
  7. Redis — PONG, noeviction policy
  8. Security — HTTP headers present
  9. Secrets & hygiene — .env not committed, no live keys
  10. Module architecture — folders, barrels, EventBus
  11. Code quality — typecheck, lint, module boundaries
  12. Turbo pipeline — installed, workspace packages visible
```

---

## The Grafana Dashboards

Two dashboards, auto-provisioned from `infra/grafana/`.
They load automatically on Grafana startup. No manual configuration needed.

### Dashboard 1: Undercity Localhost Overview

What it shows:

- Backend scrape status (green = healthy)
- DB Up / Redis Up / Socket connections
- Server uptime
- DB + Redis latency over time
- Memory usage (heap used vs total vs RSS)
- DB pool stats (main pool + tick pool)

**What to watch:**  
If DB latency spikes → check for slow queries or connection pool exhaustion.  
If Redis latency spikes → check Redis memory usage.  
If heap_percent > 85% → Node.js is under memory pressure.

### Dashboard 2: Undercity HTTP Observability

What it shows:

- Requests per second
- 5xx error rate
- P95 latency
- Total requests (1 hour)
- Requests by path (table)
- P95 latency by path (table)
- Requests by status code
- P50/P95 latency timeseries

**What to watch:**  
If P95 latency > 500ms → investigate which paths are slow.  
If 5xx rate > 0 → something is throwing uncaught errors.  
If requests/sec drops suddenly → frontend may be broken.

---

## The Module Structure

```
backend/src/modules/
├── analytics/          Isolated analytics consumer (never touches public.*)
│   ├── analytics.service.ts
│   └── index.ts
├── characters/         Stats, progression, gym, hospital, jail
│   ├── README.md
│   └── index.ts
├── combat/             Crimes, attacks, headhunts, PvP
│   ├── README.md
│   └── index.ts
├── economy/            Wallet, ledger, market, bank
│   ├── index.ts
│   └── wallet.service.ts  ← example internal service
├── identity/           Auth, sessions, accounts, RBAC
│   ├── README.md
│   └── index.ts
├── moderation/         Bans, reports, audit, admin tools
│   ├── README.md
│   └── index.ts
├── notifications/      In-app, email, push
│   ├── README.md
│   └── index.ts
├── social/             Messages, gangs, relationships
│   ├── README.md
│   └── index.ts
├── systems/            Game tick, regen, scheduler
│   ├── README.md
│   └── index.ts
└── world/              Cities, travel, properties, jobs
    ├── README.md
    └── index.ts
```

**Rule for new code:**  
Every new feature belongs to a module.
Every module exposes only its `index.ts` barrel.
Anything not in `index.ts` is private to that module.
Cross-module calls go through events (EventBus), not direct imports.

**Verification:**  
`npm --prefix backend run lint:modules` — fails if rule is violated.

---

## The EventBus

**File:** `backend/src/common/events/EventBus.ts`

**Pattern:**

```typescript
// Publishing (in crime service)
import { eventBus, EventTypes } from "../common/events";
await eventBus.publish(new CrimeCommittedEvent({ userId, crimeId, reward }));

// Subscribing (in analytics service)
eventBus.subscribe(
  EventTypes.CRIME_COMMITTED,
  async (event) => {
    // Handle event without blocking crime service
  },
  "analytics:crime.committed",
);
```

**Key properties:**

- Errors in one handler NEVER block other handlers
- All handlers run concurrently via `Promise.allSettled()`
- Failed handlers are logged with full context (never silently dropped)
- `clearAll()` exists for test isolation ONLY (never call in production)
- Stats available via `eventBus.getStats()` — useful for debugging

**The 20 event types:**

```
identity.user.registered    identity.user.logged_in
identity.user.banned        identity.session.revoked
economy.money.transferred   economy.trade.completed
economy.market.listing_added
combat.crime.committed      combat.player.attacked
combat.player.jailed
social.message.sent         social.gang.formed
world.player.travelled
characters.stat.increased   characters.level.up
systems.game.tick
moderation.player.reported  moderation.action.taken
```

---

## The Database Schema

### Schema organization

```
public.*          All game operational data (76 tables)
analytics.*       Isolated analytics (4 tables, never joined with public)
```

### Critical tables

```
users             Core player record (BIGINT for money + stats)
bank_transactions Immutable ledger (every money move logged)
vault_deposits    Locked savings with maturity
pvp_attacks       Combat history (result: win/loss/mug/hospitalise/claim/stalemate)
gyms              50 gyms with BIGINT stat_threshold
gym_subscriptions Lifetime memberships
referrals         Referral relationships
referral_milestones Tier rewards granted per level milestone
calendar_events   General (public) + personal (private) events
admin_audit_log   Append-only moderation audit (no UPDATE/DELETE)
```

### Column type decisions

| Data type   | Column                              | Reason                                        |
| ----------- | ----------------------------------- | --------------------------------------------- |
| BIGINT      | money, credits                      | Prevents float precision loss above 2^53      |
| BIGINT      | strength, speed, defense, dexterity | Stats target 10B+                             |
| BIGINT      | subscription_cost, stat_threshold   | Gym prices up to 2B                           |
| TIMESTAMPTZ | all timestamps                      | Timezone-aware, no ambiguity                  |
| JSONB       | metadata, game config               | Flexible fields that evolve without migration |
| VARCHAR(20) | result fields                       | Constrained with CHECK constraints            |

---

## Migration Conventions

**Tool:** node-pg-migrate  
**File format:** JavaScript (.js) OR SQL (.sql)  
**Naming:** `{timestamp}_{description}.{js|sql}`

**Rules:**

1. Migrations are additive by default (add columns, never remove)
2. Destructive changes use two-phase approach:
   - Migration N: add new column / stop using old
   - Migration N+1: drop old column (after code is deployed)
3. Every migration has both `up` and `down`
4. `down` for schema changes must be safe (no data loss)
5. `down` for irreversible changes is documented but may be no-op
6. Run: `docker compose exec backend npm run migrate`

**Applied migrations (56 total):**

```
1699999999000  initial-schema
1700000000000  baseline-indexes
1700000001000  soft-deletes
...
1700000050000  gym-final-prices-and-unlocks
1700000051000  referral-milestones
1700000052000  calendar-v2
1700000053000  drop-orphan-tables
```

---

## Environment Variables

**Master template:** `.env.example` (75 variables, all documented)  
**Backend specific:** `backend/.env` (gitignored)  
**Test specific:** `backend/.env.test` (committed, safe localhost values only)  
**Integration test:** `backend/.env.test.integration` (gitignored)

**Validation:**  
At boot, `backend/src/utils/envValidator.ts` validates all env vars with Zod.
If a required var is missing or malformed: the app **refuses to start**.
This turns "forgot to set an env var" into an immediate, readable error.

**Checking coverage:**

```bash
grep "^[A-Z_]*=" backend/.env | cut -d= -f1 | while read key; do
  grep -qE "^${key}=|^# ${key}=" .env.example || echo "MISSING: $key"
done
```

Current: **0 missing**.

---

## The Scripts

```
scripts/dev-start.sh        Full stack startup with seeding
scripts/dev-stop.sh         Graceful shutdown (--reset to wipe data)
scripts/dev-health.sh       Quick service health summary
scripts/phase0-verify.sh    60+ infrastructure verification checks
scripts/gauntlet.sh         50-point security + chaos test
scripts/retest-all.sh       Full automated test suite
scripts/verify-localhost.sh Legacy verify (kept for reference)
scripts/check-module-boundaries.sh  Manual boundary check tool
```

---

## One-Command Quickstart

```bash
# Clone and start (first time)
git clone <repo>
cd undercity-dev
cp .env.example backend/.env
# Fill in real Firebase credentials in backend/.env
bash scripts/dev-start.sh

# Daily dev (containers already exist)
bash scripts/dev-start.sh --no-build

# Run all tests
npm run test
bash scripts/gauntlet.sh

# Check everything is healthy
bash scripts/phase0-verify.sh

# Stop (keep data)
bash scripts/dev-stop.sh

# Full reset (wipe all data)
bash scripts/dev-stop.sh --reset
```

---

## What Must NOT Change in Phase 0

These decisions are locked. Changing them requires a new migration,
a new wiki document explaining why, and a full test suite rerun.

```
1. PostgreSQL as primary database
2. Redis for sessions and queues
3. BIGINT for all money and stat columns
4. Append-only audit log (no UPDATE/DELETE on admin_audit_log)
5. Analytics schema isolated from public schema
6. Module boundary ESLint enforcement
7. EventBus as the cross-module communication pattern
8. .env.example must stay complete (0 missing vars)
9. gitleaks on every commit
10. Conventional commits enforced (commitlint)
```

---

## Operational Runbook (Phase 0 Specific)

### If a container is down

```bash
docker compose -f infra/docker-compose.local.yml up -d {service_name}
```

### If database needs reset

```bash
bash scripts/dev-stop.sh --reset
bash scripts/dev-start.sh
```

### If migrations are out of sync

```bash
docker compose -f infra/docker-compose.local.yml exec -T backend npm run migrate
```

### If backend crashes on start

```bash
docker compose -f infra/docker-compose.local.yml logs backend --tail=50
# Usually: missing env var, DB not ready, or port conflict
```

### If Prometheus is not scraping

```bash
# Rebuild Prometheus (WSL2 bind mount issue)
docker compose -f infra/docker-compose.local.yml build prometheus
docker compose -f infra/docker-compose.local.yml up -d --no-deps prometheus
```

### If MinIO console is unreachable

```bash
docker compose -f infra/docker-compose.local.yml restart minio
```

### If Grafana dashboards disappeared

```bash
# Dashboards are provisioned from infra/grafana/ on startup
docker compose -f infra/docker-compose.local.yml restart grafana
```

---

## Phase 0 Exit Criteria (ALL must be true)

```
INFRA:
  [ ] All 13 services start with bash scripts/dev-start.sh
  [ ] All 13 containers show "healthy" status
  [ ] All 15 ports are accessible
  [ ] All 6 named volumes are created
  [ ] Grafana dashboards auto-provision (no manual setup)
  [ ] Prometheus scrapes backend successfully

DATABASE:
  [ ] All 56 migrations apply cleanly on fresh DB
  [ ] All 76 tables created correctly
  [ ] Analytics schema isolated (4 tables)
  [ ] No orphan tables remain

CODE QUALITY:
  [ ] TypeScript compiles with 0 errors
  [ ] ESLint passes with 0 errors
  [ ] Module boundary linter passes with 0 violations
  [ ] 1051+ unit tests passing
  [ ] 0 test files failing

SECURITY:
  [ ] Gauntlet passes 49/50+ (the 1 warning is by design)
  [ ] phase0-verify.sh passes all checks
  [ ] gitleaks finds 0 real secrets
  [ ] .env.example has 0 missing variables
  [ ] firebase-service-account.json is NOT tracked by git
  [ ] backend/.env is NOT tracked by git

DOCUMENTATION:
  [ ] docs/UNDERCITY_MASTER_PLAN.md — complete and current
  [ ] docs/LOCALHOST_SERVICES.md — all 13 services documented
  [ ] docs/wiki/PHASE_0_WIKI.md — this file
  [ ] PROGRESS.md — current state reflected
  [ ] Every module folder has README.md
```

---

## Phase 0 Completion Sign-Off

```
Date completed:     2026-07-06
Tests passing:      1051 unit + 180 frontend = 1231 total
Gauntlet score:     49/50 (1 permanent design warning)
Migrations:         56 applied
Tables:             76 public + 4 analytics = 80 total
Services:           13 running
Ports:              15 in use, 0 collisions
Gitleaks:           0 real secrets found across all commits
TypeScript:         0 errors
ESLint:             0 errors
Module boundaries:  0 violations
```

_"The foundation is ready. The city can now be built."_
