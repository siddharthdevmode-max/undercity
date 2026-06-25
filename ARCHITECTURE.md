# Undercity Architecture

## Frontend

- React + Vite + TypeScript
- pages/ for route screens
- services/ for API wrappers
- components/ for reusable UI
- context/ for auth/theme
- hooks/ for client logic

## Backend

- Express + TypeScript
- routes/ for HTTP handlers
- services/ for business logic
- middleware/ for auth, rate limits, validation
- queues/ for BullMQ workers
- monitoring/ for health and metrics
- utils/ for helpers
- modules/ only for fully modularized systems (currently auth, crimes)

## Infra

- PostgreSQL
- Redis
- Docker Compose local stack
- Bull Board
- pgAdmin
- MailHog

## Key Rules

- Money uses BIGINT
- Business logic belongs in services/
- Routes stay thin
- Anti-cheat stays enabled from day one
- Localhost must stay production-like
  test
