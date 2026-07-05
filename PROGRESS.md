# UNDERCITY — Development Progress

> _"You had your chance. We built it better."_

---

## CURRENT STATUS — July 2026

GAUNTLET: 49/50 passed (1 warning by design)
UNIT TESTS: 1051 backend + 180 frontend = 1231 total
TYPECHECK: clean
LINT: clean
GITLEAKS: clean every commit
INFRA: 13/13 services healthy
DB TABLES: 76 tables (after orphan cleanup)
MIGRATIONS: 56 applied
CODE: 61,000+ lines

text

---

## Phase 0 — Localhost Foundation ✅ COMPLETE

- 13 services in Docker Compose
- Turbo monorepo pipeline
- Internal EventBus (10/10 tests)
- Analytics schema isolated from game DB
- Module boundary linter enforced
- 10 domain modules scaffolded
- Shared types package
- Grafana + Prometheus auto-provisioned
- phase0-verify.sh + gauntlet.sh
- gitleaks enforced on every commit

---

## Phase 1 — Auth & Security Baseline ✅ COMPLETE

- Firebase token verification
- Email verification enforcement
- Server-side ban system (hard/soft/shadow)
- Rate limiting on all auth endpoints
- Session revocation
- IP logging + new IP alerts
- Admin force-logout endpoint
- Invalid JSON → 400 (fixed)
- Stack traces blocked from client responses
- Referral milestone system fixed
- Calendar split into general + personal

---

## Phase 2 — Game Systems (IN PROGRESS)

### Completed ✅

- **Gym system** — 50 gyms, 4 tiers + special, lifetime membership,
  Nexus 48-gym rule, stat_threshold BIGINT, logarithmic gain formula
- **Referral system** — milestone tier rewards (citizen/contributor)
  at referred player's level milestones, no cash bonuses
- **Calendar system** — general (public) + personal (private) calendars
  with system event support and 50-event limit
- **Bank system** — 3 bank types, interest rates, city vault,
  4 overseas banks, economic pressure model
- **Crime system** — 25 crimes, 5 tiers, crime engine, nerve costs
- **Headhunt system** — bounty board, 5 colours, reveal mechanic
- **The Pillar** — marriage, ceremony, pledge, prayer, charity,
  gang gathering, 35 routes (display name: The Pillar, code: church)
- **Casino** — games, tokens
- **Market** — item listings, trades
- **Inventory** — items, equipment
- **Messages** — DMs, inbox, outbox
- **Gang wars** — gang system, linked gangs, alliances
- **Forum** — categories, threads, posts
- **Newspaper** — articles, publishing
- **Notifications** — in-app notification system
- **Properties** — ownership, passive income
- **Travel** — 40 cities, transport modes, travel tickets
- **Leaderboard** — rankings
- **Missions** — NPC mission chains
- **Trust engine** — full anti-cheat system
- **Credits** — premium currency, card system
- **Payments** — LemonSqueezy + Razorpay
- **GDPR** — self-deletion
- **Jobs** — basic: apply, work, quit (7 jobs seeded)

### In Progress ⚠️

- **Attack system** — service exists, needs 30-round combat loop,
  4 outcomes (leave/mug/hospitalise/claim), hospital timers
- **Job system** — basic structure done, needs redesign:
  10 fields × 10 levels, work stats, limited slots, perks

### Not Yet Built ❌

- Contract system (player-to-player missions)
- Gang territory / district control
- Stock exchange (frontend exists, no backend)
- Drug system
- Education system
- Work stats (new stat type for jobs)
- Company system (deferred — massive)
- The Inner Circle lottery mechanism
- Economy upkeep (property costs, monthly wealth tax)
- Crime reward balancing vs economy
- Moderation UI (admin tools frontend)

---

## Architecture Decisions (locked)

| Decision     | Choice                                   |
| ------------ | ---------------------------------------- |
| Backend      | Express + TypeScript                     |
| Database     | PostgreSQL 15 (BIGINT for money + stats) |
| Cache        | Redis 7                                  |
| Auth         | Firebase + server-side ban check         |
| Storage      | MinIO → S3/R2                            |
| Search       | Meilisearch                              |
| Monitoring   | Prometheus + Grafana                     |
| Jobs         | BullMQ                                   |
| Monorepo     | npm workspaces + Turborepo               |
| Architecture | Modular monolith → selective extraction  |

---

## Non-Negotiables (from Blueprint)

1. Economy operations are always atomic, transactional, and ledger-backed
2. Module boundaries enforced by ESLint (not convention)
3. Localhost = staging = production structure (only values differ)
4. Every migration is backward-compatible at deploy time
5. Nothing sensitive logged; nothing secret committed
6. Analytics never queries operational database directly

---

## Cleanup Done ✅

- Renamed statRoutes → battleStatRoutes (clearer purpose)
- Dropped 5 orphan tables (church_confessions, city_weekly_schedule,
  friends, slow_queries, training_injuries)
- Synced .env.example with all 75 backend vars
- Archived old planning docs to docs/archive/
- Removed pnpm drift (stayed on npm + turbo)
- Prometheus WSL2 bind mount fixed (now uses Dockerfile)
- Turbo cache removed from git tracking

---

## Known Issues (fix in next pass)

- Job system needs full redesign (10 fields × 10 levels)
- Attack system needs 30-round combat implementation
- min_stats in jobs checks only strength (should vary per job)
- Market has 0 listings (needs seed data)
- Stock exchange has no backend implementation

---

_Last updated: 2026-07-05_
