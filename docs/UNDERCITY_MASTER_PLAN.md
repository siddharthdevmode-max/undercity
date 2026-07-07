# UNDERCITY — MASTER PLAN v2.0

### _Written July 2026. Based on 6 months of real builds._

### _"You had your chance. We built it better."_

---

## FOUNDING PHILOSOPHY

Undercity was built because TORN — one of the oldest browser crime MMOs —
failed its players. Not technically. Culturally.

TORN's failures:

- Moderators with no accountability. Actions invisible. Appeals ignored.
- Pay-to-win subscriptions that created permanent economic inequality.
- Multi-accounting epidemic with inconsistent enforcement.
- New players farmed on day one and abandoned.
- No transparency. No audit trail. No recourse.
- Jobs that meant nothing. Economy inflated beyond repair.
- Staff playing the game with invisible advantages.

Undercity is not a TORN clone. It is what TORN should have become.

### Three Non-Negotiables

1. **Power is always revocable.** Every moderator, admin, developer
   session can be killed instantly. Bans take effect in under 3 seconds.
   The founder account has no gameplay advantage.

2. **The economy is sacred.** Every currency movement is atomic,
   ledger-backed, and auditable. No operation can duplicate or vanish money.
   Inflation is controlled by designed sinks from day one.

3. **The platform earns trust by being transparent.** Moderation actions
   are logged. Economy health is public. Server status is visible.
   Players are treated as adults.

---

## WHAT UNDERCITY IS

A browser-based crime MMO set in a fictional city-state called Undercity.
One account. One character. Real-time but async-friendly.
Text-based with rich visual UI. Long-term persistent world.

### Core identity

- **Fair but dangerous.** You can lose money, stats, time.
  But you will never lose because someone bought an advantage.
- **Social but solo-viable.** Gangs matter. But a solo player
  can still progress, earn, and compete.
- **Deep but learnable.** Systems are complex.
  But every system is explained in-game.
- **Modern tech, timeless design.** TORN's gameplay loop
  with 2026 engineering standards.

---

## SYSTEMS MAP (complete as of v2.0)

### Tier 1 — Foundation Systems (built and tested)

```
AUTH & IDENTITY
  Firebase authentication
  Server-side ban system (hard/soft/shadow)
  Session revocation (instant, <3 seconds)
  IP logging + new IP detection
  Trust engine (anti-cheat, not visible to players)
  Fingerprint engine (device tracking)
  VPN detection
  Shadow punishment (degrade experience silently)
  MFA support
  GDPR self-deletion
  Admin force-logout

ECONOMY FOUNDATION
  Wallet (BIGINT, never float)
  Bank vault (interest-bearing, 6 maturity periods)
  City vault (dead storage, inflation sink)
  4 Overseas banks (regional, travel-locked)
  Economic pressure system (rates auto-adjust based on total locked)
  All transactions ledger-backed (bank_transactions table)
  No negative balances possible
  1% wallet transfer tax (burned)

SECURITY LAYER
  Module boundary linter (cross-module deep imports blocked)
  Rate limiting (per endpoint, per account)
  Idempotency keys (duplicate mutation prevention)
  Input sanitization (all surfaces)
  CSP headers
  CORS locked to known origins
  gitleaks on every commit
  Audit log (append-only, admin actions)
```

### Tier 2 — Social Systems (built, needs integration polish)

```
THE PILLAR (display) / church (code)
  Marriage proposal, ceremony, witnesses, reception
  Marriage album, anniversary tracking
  Divorce with settlement
  Pledge (weekly donation for 1.5x happiness regen)
  Prayer (25% chance to bail gang member from jail)
  Charity pool (global server buff at thresholds)
  Gang gathering (weekly attendance for gang buff)
  Attack reveal (pay $1M to reveal anonymous attacker)
  Solo blessing (widowed player buff)
  6 ring types (plastic → ruby)

RELATIONSHIPS
  Friends (one-directional, mutual badge)
  Enemies (one-directional, mutual badge)
  Targets (stealth, no notification)
  10 slots per type (expandable with credits)

MESSAGES
  Direct messages, inbox/outbox
  Conversation threads

FORUM
  Categories, threads, posts
  Moderation tools

GANG SYSTEM
  Gang creation, membership
  Linked gangs (earned, mechanical)
  Alliance (political, no mechanics)
  Gang wars (influence-based matchmaking)
  Gang gathering attendance
  Gang jail prayer

HEADHUNT BOARD
  5 colours (red/green/blue/orange/purple/black for NPC)
  Anonymous placement option
  Pay to reveal anonymous placer
  Public board (no auth) + personal board

NEWSPAPER
  Player-written articles
  NPC-generated news

NOTIFICATIONS
  In-app notification system
  Email delivery (via MailHog locally, Resend in prod)
```

### Tier 3 — Game Systems (built, varies in completeness)

```
CRIME SYSTEM ✅
  25 crimes across 5 tiers
  Nerve cost + cooldown
  Jail system (city jail 0-4 days, federal jail 4-7 days)
  Crime specials (one-time discoveries per crime type)
  Crime engine (success/fail calculation)
  Shadow punishment integration

COMBAT SYSTEM ⚠️ (basic, needs redesign)
  4 outcomes: leave / mug / hospitalise / claim (headhunt)
  DESIGNED but not fully built:
    30-round turn-based system
    Speed vs Dexterity = hit chance
    Strength vs Defense = damage
    Mitigation model (str << def = near-zero damage)
    Hospital timers by outcome:
      Attacker loses: 15-30 min
      Mug: 45-60 min
      Hospitalise: 2.5-3.5 hours
      Claim: 5 hours flat
    Newbie protection (7 days full, 7 days partial, 30 days graduated)

GYM SYSTEM ✅
  50 gyms: 10 Bronze + 10 Silver + 10 Diamond + 10 Platinum + 10 Special
  4 battle stats: Strength, Speed, Defense, Dexterity
  All start at 100
  Lifetime membership model (no renewals)
  Energy unlock progression per gym
  Special gyms:
    8 single-stat (2 per stat, 100M and 10B requirements)
    Gym 49 (The Nexus): all-4-stat, requires 48 owned memberships
    Gym 50 (The Inner Circle): monthly lottery, permanent access
  Abroad gym: player chooses from their owned gyms
  Logarithmic gain formula (stat-dependent, tuned for 2.5yr to 100M)
  60:40 weight ratio (current stat : gym quality)

TRAVEL / FLYING ⚠️ (structure exists, needs seeding and UX)
  40 cities worldwide
  10 available per week (rotating schedule)
  Transport modes: Economy / Airstrip / Private Jet / Business / Super VIP
  Sea transport: Yacht / Big Yacht / Cruise (property-unlocked)
  Trade goods system (buy cheap, sell at home)
  Abroad gyms
  4 overseas banks (regional)
  4 rehab centers (drug addiction treatment)
  1 honeymoon city (Hawaii)
  Auto-return on week reset (Monday 00:00 GMT)

JOBS ⚠️ (basic structure, major redesign needed)
  CURRENT: 7 simple jobs (apply, work, quit)
  DESIGNED (not yet built):
    10 job fields (Education, Law Enforcement, Intelligence,
    Police, Military, Finance, Medical, Construction,
    Entertainment, Industries)
    10 levels per field (clerk → president equivalents)
    4 work stats: Intelligence, Endurance, Manipulation, Manual Labor
    Limited slots per level (scales with population)
    30-day inactivity auto-kick
    Job perks (permanent + temporary)
    Job points (1-10 per level)

REFERRAL SYSTEM ✅
  One permanent code per account (on users.referral_code)
  Rewards ONLY the referrer (not the new player)
  Milestone rewards at referred player's levels:
    Levels 5-60 (every 5): 7 days Citizen status
    Levels 65-100 (every 5): 7 days Contributor status
  No cash bonuses (prevents multi-accounting incentive)
  No merit badges for referral count

CALENDAR SYSTEM ✅
  General calendar (public, server events)
  Personal calendar (private, player notes + system timers)
  50 personal event limit
  System events (auto-generated: hospital/jail timers, etc.)

CREDITS SYSTEM ✅ (design locked, needs full integration)
  Cannot be bought directly (no pay-to-win)
  Earned through: crime specials, gang wars, missions, card packs
  Spending: energy/nerve/casino refill (25cr each), slot expansion (20cr)
  Cards: Black Card (+100cr, Citizen tier) / Golden Card (+500cr, Contributor)
  Cards are tradeable items. Activate for 1 month of tier.
  Stacks. No expiry until activated.

CASINO ⚠️
  Casino service exists
  Tokens system (100 daily free)
  Needs: full game implementations, PvC vs PvP distinction

MARKET ⚠️
  Market listing service exists
  Item definitions seeded (47 items)
  No listings currently (needs seed + full trading flow)

INVENTORY ⚠️
  Item ownership system exists
  Needs: equipment slots, item effects, drop system

PROPERTIES ⚠️
  Property ownership exists
  Needs: daily upkeep integration, income generation

LEADERBOARD ✅
  Exists, queryable by stat type

MISSIONS ⚠️
  NPC mission service exists
  Needs: full onboarding chain (10 missions)

CONTRACT SYSTEM ❌ (designed, not built)
  Player-to-player missions
  Escrow payment system
  Standing/Stars reputation (0-5 stars)
  Anonymous placement option
  Difficulty tiers (Beginner → Elite)
  Time limits + expiry

STOCK EXCHANGE ❌ (frontend page exists, no backend)
  Player-traded stocks
  Company ownership stakes
  0.25% transaction tax

COMPANY SYSTEM ❌ (major future system)
  50+ company types
  Requires capital, education, stocks, backup fund
  Director inactive 1 year → company destroyed
  Different from starter jobs

EDUCATION SYSTEM ❌ (needed for job perks and companies)
  Course-based permanent stat bonuses

DRUG SYSTEM ❌ (travel-linked)
  Addiction stat
  Debuffs at high addiction
  Rehab centers in 4 cities
```

---

## ECONOMY DESIGN

### Money sinks (locked)

```
  Daily property upkeep
  1% monthly net worth tax (burned)
  Stock exchange: 0.25% transaction tax (burned)
  Item market: 3% transaction tax (burned)
  Street bazaar: 1% transaction tax (burned)
  Wallet transfer: 1% tax (burned)
  Gym memberships (one-time, significant cost)
  Hospital bills: NONE (public healthcare, tax-funded)
```

### Credit economy

```
  Credits cannot be bought with real money directly
  Black Card pack: buy with real money → gives +100 credits per pack
  Golden Card pack: buy with real money → gives +500 credits per pack
  Cards are items. Tradeable. Stackable. Non-expiring until activated.
  This removes subscription anxiety. A whale can buy 100 packs, use over years.
  A casual player can buy 1. A non-payer can buy from player market.
```

### Player protection

```
  Days 1-7:    Full immunity (no attacks)
  Days 8-14:   Only attacked by players also in 0-14 day range
  Days 15-30:  Protected from players 60+ days old
  Day 31+:     Full PvP
```

---

## THREE-PHASE EXECUTION PLAN

---

# PHASE 1 — LOCALHOST (current)

**Goal:** A complete, bug-free, fully testable local development environment
with all systems implemented and verified.

**Exit criteria:**

- Gauntlet: 50/50 (0 failures)
- Unit tests: 1200+ passing
- Integration tests: all passing
- Manual test pass: zero critical issues
- Every page loads, no JS crashes
- All API endpoints return correct responses
- Economy operations proven race-condition-safe
- No secrets committed
- Docs complete and current

### Phase 1 remaining tasks

```
IMMEDIATE (before Phase 2 planning):
  ✅ Phase 0 infra (done)
  ✅ Auth security baseline (done)
  ✅ Gym system (done)
  ✅ Referral system (done)
  ✅ Calendar system (done)
  ⚠️  Frontend integration drift (auth/me, websocket, calendar routes)
  ⚠️  Job system redesign (10 fields × 10 levels)
  ⚠️  Attack system (30-round combat, 4 outcomes, hospital timers)
  ❌  Onboarding mission chain (10 NPC missions)
  ❌  Contract system
  ❌  Economy upkeep (property costs, wealth tax)
  ❌  Market seed + full trading flow
  ❌  Crime reward balancing
  ❌  Travel full seeding (40 cities)
  ❌  Stock exchange backend
  ❌  Education system
  ❌  Work stats
```

### Phase 1 testing plan

```
LAYER 1 — Automated unit tests
  Target: 1500+ tests
  Coverage: all services, all edge cases, all error paths
  Tool: Vitest
  Run: npm --prefix backend run test

LAYER 2 — Automated integration tests
  Real DB + Redis in Docker
  Test: auth lifecycle, economy operations, crime flow
  Tool: Vitest + Supertest
  Run: npm --prefix backend run test:integration

LAYER 3 — Gauntlet (infrastructure + security)
  50-point automated test
  Covers: auth, CORS, injection, chaos, concurrency
  Run: bash scripts/gauntlet.sh

LAYER 4 — Phase verify (infrastructure health)
  60+ automated checks
  Covers: all 13 services, DB integrity, code quality
  Run: bash scripts/phase0-verify.sh

LAYER 5 — Economy race condition tests
  Concurrent bank operations
  Concurrent market trades
  Duplicate transaction prevention
  Tool: custom scripts in tests/economy/

LAYER 6 — Manual browser pass
  Every page loads without crash
  DevTools console: zero red errors
  Network tab: zero failed API calls
  Tool: Chrome DevTools

LAYER 7 — API manual verification
  Every endpoint tested with curl
  Tool: scripts/api-manual-test.sh (to be created)

LAYER 8 — Accessibility
  Tool: axe DevTools browser extension
  Target: zero critical violations

LAYER 9 — Performance baseline
  Tool: Chrome Lighthouse
  Target: Performance > 70, Accessibility > 90

LAYER 10 — Security scan
  Tool: OWASP ZAP (localhost scan)
  Tool: tests/security/audit.sh
  Check: all known OWASP top 10 patterns

LAYER 11 — Load test
  100 concurrent users
  50 concurrent crime attempts
  20 concurrent economy operations
  Tool: k6 (to be added)
  Run: tests/load/k6-baseline.js (to be created)
```

---

# PHASE 2 — BETA TESTING

**Goal:** Real players. Controlled access. Discover what we couldn't simulate.

**Entry criteria:** Phase 1 fully complete with all tests passing.

### Beta structure

```
CLOSED BETA (50-200 players)
  Duration: 8-12 weeks
  Recruitment: personal invites, TORN community refugees, testers
  Purpose:
    - Test real player behavior patterns
    - Discover economy exploits not found in testing
    - Test combat balance with real stat variance
    - Test social systems with real social pressure
    - Test gang wars at real scale
    - Test moderation tools under real conditions

OPEN BETA (500-2000 players)
  Duration: 8-12 weeks
  Recruitment: referral-only (using the referral system itself)
  Purpose:
    - Scale testing (multiple concurrent users)
    - Economy inflation monitoring
    - Discover abuse patterns at scale
    - Final UI/UX polish based on real feedback
```

### Beta technical requirements

```
INFRASTRUCTURE:
  Move from localhost to cloud (small VPS initially)
  Same Docker compose structure (different values only)
  Postgres managed service (Supabase or RDS)
  Redis managed service (Upstash or ElastiCache)
  Object storage (Cloudflare R2, no egress fees)
  CDN for static assets
  Real TLS (Let's Encrypt via Caddy)
  Real domain

MONITORING:
  Grafana Cloud (or self-hosted on VPS)
  Sentry (real error tracking)
  Real alerting (Discord webhook)
  Uptime monitoring (Better Uptime or similar)
  Economy health dashboard (daily money supply snapshots)

BACKUP:
  Daily automated pg_dump
  WAL archiving (point-in-time recovery)
  Tested monthly restore drill

DEPLOYMENT:
  CI/CD pipeline (GitHub Actions)
  Build → test → deploy (same image to staging then prod)
  Zero-downtime deploy (rolling restart)
  Rollback procedure documented

MODERATION:
  All moderation routes fully built and tested
  Fine-grained permissions (can_ban, can_mute, can_view_audit)
  Report queue UI
  Audit log viewer
  Undo tools (reverse erroneous actions)
  Response SLA: < 24 hours for reports

LEGAL:
  Terms of Service (written and linked)
  Privacy Policy (GDPR compliant)
  Age verification (18+)
  Cookie consent
  DMCA notice
  Refund policy
  Gambling disclaimer (casino section)
```

### Beta testing plan

```
LAYER 1 — Regression (all Phase 1 tests still pass)
LAYER 2 — Real player onboarding flow (10 mission chain complete)
LAYER 3 — Economy health monitoring (daily snapshot, trend analysis)
LAYER 4 — Abuse detection (trust engine reports, flag review)
LAYER 5 — Combat balance review (win rates, hospital times, mugging %)
LAYER 6 — Gang activity (war frequency, participation rates)
LAYER 7 — Retention analysis (day 1, day 7, day 30 retention)
LAYER 8 — Payment flow (real credit card, real card packs)
LAYER 9 — Moderation drill (test ban/unban/undo flow with real account)
LAYER 10 — Disaster recovery drill (restore from backup, measure RTO)
```

### Beta exit criteria

```
  Retention D7 > 40%
  No critical economy exploits in 4 weeks
  Moderation response time < 24h consistently
  Zero data loss incidents
  Payment flow working end-to-end
  All Phase 1 tests still passing
  Load tested to 1000 concurrent users
  Backup/restore drill successful
```

---

# PHASE 3 — PRODUCTION LAUNCH

**Goal:** Public availability. Stable. Sustainable. Fair.

**Entry criteria:** Beta exit criteria fully met.

### Launch day checklist

```
TECHNICAL:
  [ ] All systems green in staging (same image as prod)
  [ ] Load test passed at 5x expected day-1 traffic
  [ ] Backup verified (restore test within 7 days)
  [ ] Monitoring alerts configured and tested
  [ ] CDN configured and tested
  [ ] Real TLS everywhere
  [ ] Security headers verified
  [ ] Rate limits tuned for production load
  [ ] Database connection pool sized correctly
  [ ] Redis maxmemory policy set (noeviction)

CONTENT:
  [ ] All 10 job fields with 10 levels seeded
  [ ] All 40 cities seeded with correct data
  [ ] All items seeded (100+ items)
  [ ] All crime specials seeded
  [ ] Economy tuned (crime rewards, job pay, property income)
  [ ] Onboarding mission chain complete and tested
  [ ] Newspaper has launch-day articles

LEGAL:
  [ ] Terms of Service published
  [ ] Privacy Policy published
  [ ] GDPR compliance verified
  [ ] Age verification active
  [ ] Payment provider approved (LemonSqueezy and/or Razorpay)
  [ ] Cookie consent banner live

MODERATION:
  [ ] Moderation team briefed on tools
  [ ] Escalation path documented
  [ ] First-week moderation schedule set
  [ ] Founder founder-protection rule enforced (env-list bypass)

COMMUNICATIONS:
  [ ] Discord server ready
  [ ] Twitter/X account
  [ ] Announcement post ready
  [ ] Support email configured
  [ ] Launch announcement drafted
```

### Production scaling plan

```
BOTTLENECK 1 (expected first): WebSocket connection count
  Solution: Add Redis Socket.IO adapter, scale backend horizontally
  Trigger: >500 concurrent connections on single node

BOTTLENECK 2: Postgres write contention (economy ledger)
  Solution: Read replicas → extract economy module to own DB
  Trigger: >5000 writes/minute to bank_transactions

BOTTLENECK 3: Chat/message table growth
  Solution: Time-based partitioning + archival
  Trigger: >10M rows in user_messages

BOTTLENECK 4: Combat log volume
  Solution: Separate table with retention policy
  Trigger: >50M rows in pvp_attacks

BOTTLENECK 5: Search staleness
  Solution: Event-driven Meilisearch sync (already architectured)
  Trigger: >1 second search lag at peak

NONE of these require a rewrite.
ALL are handled by the modular architecture already in place.
```

---

## TESTING MASTER PLAN

### Philosophy

```
Every bug found by a player is a bug that should have been found by us.
Every exploit discovered in production is a race condition test we didn't write.
Every crash is a code path we didn't cover.

We test until we CANNOT find bugs.
Not until we think it looks good.
```

### Testing pyramid

```
         ▲ E2E (Playwright)
        ▲▲▲ Integration (Supertest + real DB)
       ▲▲▲▲▲ Unit (Vitest — 1500+ tests)
      ▲▲▲▲▲▲▲ Static (TypeScript strict + ESLint)

+ Gauntlet (security + chaos)
+ Load tests (k6)
+ Manual browser pass
+ Economy integrity tests
+ Race condition simulations
```

### Test categories and owners

```
CATEGORY 1: Unit tests (automated, runs on every commit)
  Backend: all services, all models, all utilities
  Frontend: all hooks, all utilities, all service wrappers
  Target: 1500+ tests
  Failing = DO NOT MERGE

CATEGORY 2: Integration tests (automated, runs on PR)
  Auth lifecycle: register → sync → login → logout
  Economy: transfer → ledger check → no drift
  Crimes: attempt → outcome → jail/hospital → release
  Bank: deposit → mature → claim → ledger check
  Gym: subscribe → train → stat increase → energy decrease
  Referral: apply code → level up → milestone reward → tier granted
  Target: 100+ integration tests
  Failing = DO NOT MERGE

CATEGORY 3: Gauntlet (automated, runs on release)
  Infrastructure: 13 services healthy
  Auth protection: all protected routes return 401
  Security headers: all present
  CORS: correct allowlist enforced
  Injection: SQL, XSS, path traversal blocked
  Error handling: JSON responses, no stack traces to client
  Database: no negative balances, no orphan records
  Chaos: Redis kill + recovery within 60 seconds
  Concurrency: 50 simultaneous requests with 0 failures
  Target: 50/50 (0 failures)
  Failing = DO NOT DEPLOY

CATEGORY 4: Economy integrity (manual + automated)
  Concurrent bank operations (10 simultaneous deposits)
  Concurrent market trades (race condition simulation)
  Idempotency key verification (duplicate call = same result)
  Ledger reconciliation (sum of transactions = current balance)
  Transfer tax verification (1% exactly burned)
  Market tax verification (3% exactly burned)
  Tool: custom test scripts in tests/economy/

CATEGORY 5: Combat balance (manual simulation)
  Win rate at equal stats: should be ~50%
  Win rate at 2x stats: should be ~70-75%
  Damage at equal str/def: should be ~50% base damage
  Mitigation at 10x defense: should be <10% base damage
  Hospital timers: spot check 10 attacks of each type
  Tool: scripts/simulate-combat.ts (to be created)

CATEGORY 6: Manual browser pass (before every release)
  All pages load without white screen
  DevTools console: zero red errors
  Network tab: zero unexpected 4xx/5xx responses
  Auth flow: register → login → use features → logout
  Onboarding: new account sees mission chain
  Critical paths: crime → jail → release, bank deposit → vault → claim
  Checklist: docs/testing/manual-browser-checklist.md (to be created)

CATEGORY 7: API manual pass (before every release)
  Every public endpoint returns expected response
  Every protected endpoint returns 401 without auth
  Idempotency: duplicate POST returns same response
  Rate limiting: rapid requests eventually hit 429
  Script: scripts/api-test.sh (to be created)

CATEGORY 8: Accessibility (monthly)
  Tool: axe DevTools browser extension
  Target: zero critical (Level A) violations
  Aim for: zero serious (Level AA) violations

CATEGORY 9: Performance baseline (monthly)
  Tool: Chrome Lighthouse
  Target: Performance > 70
  Target: Accessibility > 90
  Target: Best Practices > 90
  Track: first contentful paint, time to interactive

CATEGORY 10: Security scan (before each major release)
  Tool: OWASP ZAP (localhost passive scan)
  Tool: tests/security/audit.sh
  Check: all OWASP Top 10 categories
  Manual: try to break your own auth (token manipulation, etc.)

CATEGORY 11: Load test (before beta and production launches)
  Tool: k6
  Scenario 1: 100 concurrent users browsing (light load)
  Scenario 2: 50 concurrent crime attempts (write-heavy)
  Scenario 3: 20 concurrent bank operations (transaction-heavy)
  Scenario 4: 10 concurrent combat attacks (complex logic)
  Target: p95 latency < 500ms under each scenario
  Script: tests/load/k6-scenarios.js (to be created)

CATEGORY 12: Regression (before every deploy)
  Run all automated layers
  Compare results to last known good
  Any new failure = investigate before deploying
  Script: scripts/retest-all.sh
```

---

## FILE STRUCTURE (current + planned)

```
undercity/
├── apps/ (future, if extraction needed)
├── backend/
│   ├── migrations/         55 migrations applied
│   ├── scripts/            seed + utility scripts
│   ├── src/
│   │   ├── common/         EventBus, DomainEvent
│   │   ├── config/         database, redis, firebase, socket, tiers
│   │   ├── controllers/    crimeController
│   │   ├── middleware/     auth, ban, rate limit, idempotency, sanitize
│   │   ├── models/         userModels, crimeModels
│   │   ├── modules/        10 domain module folders (scaffolded)
│   │   ├── monitoring/     health, metrics
│   │   ├── queues/         BullMQ workers + scheduler
│   │   ├── routes/         41 route files
│   │   ├── services/       39 service files
│   │   ├── types/          express.d.ts
│   │   └── utils/          errors, logger, pagination, etc.
│   └── __tests__/         62 test files, 1051 tests
├── frontend/
│   ├── src/
│   │   ├── components/    Header, Footer, Shell, UI kit
│   │   ├── context/       AuthContext, ThemeContext
│   │   ├── hooks/         useAuth, useSocket, useGameQueries
│   │   ├── pages/         47 pages
│   │   ├── routes/        AppRoutes.tsx
│   │   └── services/      38 service files
│   └── e2e/               Playwright tests (to be expanded)
├── infra/
│   ├── docker-compose.local.yml   13 services
│   ├── grafana/           2 dashboards, provisioned
│   ├── nginx/             reverse proxy config
│   └── prometheus/        metrics config
├── packages/
│   └── shared-types/      DTOs + event types
├── scripts/
│   ├── dev-start.sh       full stack startup
│   ├── dev-stop.sh        graceful shutdown
│   ├── phase0-verify.sh   60+ infra checks
│   ├── gauntlet.sh        50-point security+chaos test
│   └── retest-all.sh      full automated test pass
├── tests/
│   └── security/          audit.sh + abuse scenarios
├── docs/
│   ├── UNDERCITY_MASTER_PLAN.md   THIS FILE
│   ├── PROGRESS.md                current progress tracker
│   ├── design/
│   │   └── GAME_DESIGN_MASTER.md  game design bible
│   ├── systems/           per-system documentation
│   │   ├── authentication.md
│   │   ├── bank.md
│   │   ├── credits.md
│   │   ├── headhunt.md
│   │   ├── infrastructure.md
│   │   └── pillar.md
│   ├── archive/           old planning docs
│   └── runbooks/          operational procedures
├── .env.example           master env template (75 vars)
├── PROGRESS.md            current build status
└── commitlint.config.js   conventional commits enforced
```

---

## WHAT MAKES UNDERCITY DIFFERENT FROM TORN

```
TORN                          UNDERCITY
─────────────────────────────────────────────────────
Subscription anxiety        Card system (buy, stack, trade)
Pay-to-win                  Credits earned, never directly bought
Opaque moderation           Append-only audit log, public record
No session kill on ban      <3 second ban enforcement
Integer stats               BIGINT stats (trillions supported)
Economy inflation           4 designed money sinks + wealth tax
Flat job market             10 fields × 10 levels, limited slots
Static churches             The Pillar (universal, no religion)
Bounties only               Headhunts + Contract system (new)
Sunday Mass (religious)     Gang Gathering (neutral)
Linked gangs = political    Linked gangs = earned + mechanical
No new player protection    7-day immunity + graduated protection
100 players own everything  Population-scaled slot limits
Company directors untouched 1-year inactivity → company destroyed
No economy transparency     Public economy health dashboard
No anti-cheat visibility    Trust engine (silent, permanent)
Single job per account      Director + job simultaneously possible
No fingerprinting           Device fingerprint + IP tracking
Mod abuse untraceable       Every mod action logged + auditable
```

---

## CURRENT COMMIT HISTORY (major milestones)

```
d3b0aff fix(gauntlet): poll-based redis recovery
8f4468a feat(referral): milestone rewards + calendar v2
fc5733b feat(gym): nexus 48-membership rule
75e6876 feat(gym): final prices + stat thresholds
c307815 chore(phase2): gym foundation + docs archive
5818988 chore(cleanup): turbo cache + progress tracker
037a9f3 feat(auth): admin force-logout endpoint
780da20 fix(auth): invalid json 400 + no stack traces
4dfdaa2 chore(phase0): cleanup + gauntlet script
e0c1abc chore(phase0): 10 domain module folders
97fd582 chore(phase0): grafana + http metrics
e0bc1fb chore(phase0): module boundary linter
d9f6385 chore(phase0): localhost foundation
```

---

_Written by the Undercity founding dev, July 2026._
_This document replaces the generic AI blueprint._
_Every decision in here was made knowingly._
_"You had your chance. We built it better."_
