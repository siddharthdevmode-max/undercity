# Undercity 10 Phase Guide

**Version:** 1.0 (Stable Launch Architecture)
**Philosophy:** Build Once, Maintain Forever.

## Introduction

This document defines the architectural roadmap for the Undercity project. It divides the system into **5 Game Phases** (Player Facing) and **5 Infrastructure Phases** (System Facing). This separation ensures that changes to backend logic do not break infrastructure, and infrastructure scaling does not alter game balance.

## Table of Contents

1. [Game Component Phases (1-5)](#game-phases-1-5)
2. [Infrastructure Phases (6-10)](#infra-phases-6-10)
3. [Maintenance Protocols](#maintenance-protocols)
4. [Emergency Procedures](#emergency-procedures)

---

## Game Component Phases (1-5)

### Phase 1: Core Identity & State

**Scope:** Authentication, User Models, Vital Stats.
**Files:** `backend/src/core/`, `frontend/src/features/auth`
**Key Responsibilities:**

- Firebase Auth integration.
- User creation/deletion (Soft deletes only).
- Nerve/Energy regeneration loops.
- Tier/Level calculation.
  **Stability Rule:** Never modify user models without a migration script. Auth tokens must be validated server-side.

### Phase 2: Economy & Assets

**Scope:** Currency, Inventory, Banking.
**Files:** `backend/src/economy/`, `frontend/src/features/economy`
**Key Responsibilities:**

- Bank deposits/withdrawals.
- Inventory transactions (Add/Remove/Equip).
- Market trading (Buy/Sell orders).
- Payment gateway integration (Stripe/PayPal/LemonSqueezy).
  **Stability Rule:** All currency movements must use **Idempotency Keys**. Money tables use BigInt, never Float. Transactions must be ACID compliant.

### Phase 3: Conflict & Crime

**Scope:** Combat, Crimes, Gangs, Jail.
**Files:** `backend/src/conflict/`, `frontend/src/features/crime`
**Key Responsibilities:**

- Crime execution algorithms.
- Combat resolution (Damage calculation).
- Immunity checks & Cooldowns.
- Jail system & Sentence reduction.
  **Stability Rule:** No direct database updates from client during combat. All hits must pass through validation middleware.

### Phase 4: Progression & Growth

**Scope:** Jobs, Gyms, Properties, Skills.
**Files:** `backend/src/progression/`, `frontend/src/features/progression`
**Key Responsibilities:**

- Job cycle processing (Hourly tasks).
- Stat allocation (Strength, Intellect, etc.).
- Property ownership & upgrades.
- Equipment loadout.
  **Stability Rule:** Progression data is state-heavy. Use Redis for caching active job statuses to reduce Postgres load.

### Phase 5: Engagement & Meta

**Scope:** News, Events, Social, Community.
**Files:** `backend/src/engagement/`, `frontend/src/features/social`
**Key Responsibilities:**

- Global announcements.
- In-game calendar.
- Forum/Message systems.
- Referral tracking.
  **Stability Rule:** These are read-heavy operations. Heavy use of caching (Redis TTL: 60s) for feed data. Do not block main loop threads with social logic.

---

## Infrastructure Phases (6-10)

### Phase 6: Deployment & Runtime

**Scope:** Containers, Reverse Proxy, Node Cluster.
**Files:** `infra/docker-compose.*`, `infra/nginx/`
**Key Responsibilities:**

- Docker container orchestration.
- Nginx SSL termination and traffic routing.
- Cluster mode for Node.js workers.
- Health check endpoints (`/api/health`).
  **Stability Rule:** Zero-downtime deployments are mandatory. Always deploy to a staging container before switching Nginx upstream.

### Phase 7: Data Integrity

**Scope:** Database, Backups, Seeding.
**Files:** `backend/migrations/`, `backend/scripts/backupDatabase.ts`
**Key Responsibilities:**

- Migration management.
- Automated Daily RDB backups.
- Index optimization for slow queries.
  **Stability Rule:** Never edit SQL directly in production. All schema changes require a migration file. Backup integrity must be verified monthly.

### Phase 8: Security & Compliance

**Scope:** WAF, Fraud Detection, Legal.
**Files:** `backend/src/security/`, `docs/legal/`
**Key Responsibilities:**

- Turnstile CAPTCHA verification.
- VPN/Fingerprint detection.
- Profanity filtering & Content moderation.
- GDPR Data deletion requests.
  **Stability Rule:** Security policies fail-closed. If fraud is suspected, deny access immediately. Logs of denied actions must be immutable.

### Phase 9: Observability

**Scope:** Logging, Metrics, Error Tracking.
**Files:** `infra/prometheus/`, `backend/src/monitoring/`
**Key Responsibilities:**

- Prometheus metrics (Requests/sec, CPU, Memory).
- Sentry error aggregation.
- Custom logging standards (JSON structured logs).
- Load testing suites.
  **Stability Rule:** Errors must be logged with Request IDs to trace full stack flows. Alert thresholds must be set to prevent silent failures.

### Phase 10: Operations & Lifecycle

**Scope:** Maintenance, Runbooks, Upgrades.
**Files:** `docs/runbooks/`, `backend/scripts/`
**Key Responsibilities:**

- Server graceful shutdown procedures.
- Disaster Recovery Plans.
- Database cleanup scripts (Old logs, expired sessions).
- Patching protocol (OS & Dependencies).
  **Stability Rule:** All administrative actions must be logged in an `admin_actions` table. No manual DB edits outside of migrations.

---

## Maintenance Protocols

### 1. Weekly Audit Review

- Review `docs/historical_audit/`.
- If an issue is fixed permanently, move the audit log to `archive/` and close the ticket.
- Do not keep debug logs in live code.

### 2. Monthly Dependency Updates

- Run `npm audit fix` in a dev environment first.
- Test major dependency updates in Staging for 48 hours before Prod.
- Lock versions in `package-lock.json`.

### 3. Weekly Database Hygiene

- Vacuum Postgres tables.
- Clear Redis keys older than 7 days (unless persistent).
- Monitor disk space. Alert if exceeds 80%.

---

## Emergency Procedures

| Incident          | Phase Owner | Action                                                        |
| ----------------- | ----------- | ------------------------------------------------------------- |
| **Site Down**     | Phase 6     | Restart Docker Containers -> Check Nginx Logs                 |
| **DDoS Attack**   | Phase 8     | Enable Nginx Rate Limits -> Contact Hosting Provider          |
| **DB Corruption** | Phase 7     | Stop App -> Restore from Latest Backup -> Verify Checksums    |
| **Exploit Found** | Phase 8     | Push Hotfix -> Invalidate Sessions -> Update WAF Rules        |
| **Game Exploit**  | Phase 1-5   | Freeze Affected Feature -> Issue Refund/Reset -> Deploy Patch |
