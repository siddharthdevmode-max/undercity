# Undercity Architecture

## Goal

Undercity localhost must behave like a production-grade game environment.
The localhost stack is the first launch target, not a throwaway dev setup.

---

## Repository Structure

### Root

- `backend/` — API, game logic, workers, queues
- `frontend/` — React client
- `infra/` — Docker Compose, nginx, monitoring, BullBoard
- `docs/` — launch, operations, security, testing
- `scripts/` — local stack startup/shutdown helpers
- `tests/` — cross-cutting manual/security test assets

---

## Backend Architecture

### Entry Flow

1. `src/run.ts`
   - loads environment
   - validates environment
   - imports `src/server.ts`

2. `src/server.ts`
   - initializes Sentry
   - tests PostgreSQL
   - tests Redis
   - initializes queues/workers
   - starts HTTP server
   - starts scheduled jobs
   - starts game tick
   - wires graceful shutdown

3. `src/app.ts`
   - creates Express app
   - mounts middleware
   - mounts API docs
   - mounts all routes through `src/routes/index.ts`
   - mounts not found + error handlers

### Backend Folder Rules

- `routes/`
  - HTTP route registration only
  - thin controllers only
  - no business rules
- `services/`
  - game logic
  - economy logic
  - social systems
  - anti-cheat logic
- `middleware/`
  - auth, rate limits, sanitization, security
- `config/`
  - app configuration
  - DB, Redis, Sentry, Firebase, Socket setup
- `queues/`
  - BullMQ queues, events, workers, scheduler
- `monitoring/`
  - health and metrics
- `utils/`
  - logger, helpers, errors, schemas
- `models/`
  - shared DB-facing model helpers
- `__tests__/`
  - unit + integration coverage

### Backend Design Rules

- money uses `BIGINT`
- routes stay thin
- services own business logic
- anti-cheat stays enabled from day one
- every game-side mutation must be testable
- idempotency for risky actions stays enforced
- game tick must stay safe to run repeatedly

---

## Frontend Architecture

### Frontend Flow

1. `src/main.tsx`
   - bootstraps React app
2. `src/App.tsx`
   - providers, router shell, suspense, error boundary, toast layer
3. `src/routes/AppRoutes.tsx`
   - all route declarations in one place
4. `pages/`
   - route-level screens
5. `components/`
   - reusable UI and shell pieces
6. `services/`
   - API wrappers only
7. `hooks/`
   - client behavior and subscriptions
8. `context/`
   - auth/theme/global providers

### Frontend Design Rules

- pages are route-level
- components are reusable
- services do network work
- hooks hold reusable UI/client logic
- route declarations do not live inside giant `App.tsx`
- loading/error/empty states are mandatory

---

## Infrastructure

### Local Stack

- PostgreSQL
- Redis
- Backend
- Frontend
- pgAdmin
- Redis Commander
- MailHog
- BullBoard
- Prometheus
- nginx

### Localhost Rule

Localhost must be treated as a launch environment:

- reproducible
- observable
- restart-safe
- seeded
- production-like

---

## Routing Rules

### Backend

All route mounting must be centralized in:

- `backend/src/routes/index.ts`

### Frontend

All React route declarations must be centralized in:

- `frontend/src/routes/AppRoutes.tsx`

This keeps:

- route ownership clear
- diffs smaller
- app bootstrap cleaner
- testing easier

---

## Cleanup Standard

A structure is considered clean when:

- boot logic is separated
- route mounting is centralized
- files have one job
- architecture docs match reality
- no giant god-files for route declarations
- code can scale to testing and production without rethinking layout
