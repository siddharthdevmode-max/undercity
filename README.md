# Undercity — Text-Based Crime MMO (Local Dev)

A browser-based crime MMO inspired by Torn. **This repo is for local development only.**

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript, Vite |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL 15 (Docker) |
| Cache | Redis 7 (Docker) |
| Queue | BullMQ (Docker + Dashboard) |
| Auth | Firebase Auth |

## Quick Start

```bash
# One command — spins up everything in Docker
bash scripts/dev-start.sh

# Stop all services (data persists)
bash scripts/dev-stop.sh
```

## URLs (After Start)

| Service | URL |
|---------|-----|
| **Game** | http://localhost:5173 |
| **Backend API** | http://localhost:5000 |
| **Health Check** | http://localhost:5000/api/v1/health |
| **pgAdmin** (DB GUI) | http://localhost:8080 |
| **Redis GUI** | http://localhost:8081 |
| **Mailhog** (fake email) | http://localhost:8025 |
| **Bull Board** (queue monitoring) | http://localhost:8082 |

## Docker Commands

```bash
# View logs from all services
docker compose -f infra/docker-compose.local.yml logs -f

# View logs from a specific service
docker compose -f infra/docker-compose.local.yml logs -f backend

# Run tests inside the backend container
docker compose -f infra/docker-compose.local.yml exec backend npm test

# Run frontend tests
docker compose -f infra/docker-compose.local.yml exec frontend npm test

# Get a shell in the backend container
docker compose -f infra/docker-compose.local.yml exec backend sh

# Run database migrations
docker compose -f infra/docker-compose.local.yml exec backend npm run migrate

# Seed database with test data
docker compose -f infra/docker-compose.local.yml exec backend npm run seed:dev

# Full reset (deletes all data)
docker compose -f infra/docker-compose.local.yml down -v
```

## Services

| Service | Image | Port | Purpose |
|---------|-------|------|---------|
| **db** | postgres:15-alpine | 5432 | PostgreSQL database |
| **redis** | redis:7-alpine | 16379 | Redis cache + BullMQ backend |
| **backend** | Node.js 20 (custom) | 5000 | Express game server (hot-reload) |
| **frontend** | Node.js 20 (custom) | 5173 | Vite dev server (HMR enabled) |
| **pgadmin** | dpage/pgadmin4 | 8080 | Database GUI (admin@local.dev / admin123) |
| **redis-commander** | rediscommander/redis-commander | 8081 | Redis GUI |
| **mailhog** | mailhog/mailhog | 8025 | Fake SMTP server for email testing |
| **bullboard** | Node.js 20 (custom) | 8082 | BullMQ queue monitoring dashboard |

## Manual Commands (Legacy — without Docker)

If you need to run outside Docker:

```bash
# Backend
cd backend && npm run dev

# Frontend
cd frontend && npm run dev
```

## Debug Tools

- **Query logging** enabled in development mode — slow queries (>100ms) are logged as warnings
- **Bull Board** at http://localhost:8082 — monitor job queues, retries, failures
- **pgAdmin** at http://localhost:8080 — inspect database directly
- **LOG_LEVEL=debug** is set in `backend/.env` for verbose application logging

## Test Accounts

After registering via the game UI, set your Firebase UID in `backend/.env`:
```
ADMIN_UIDS=<your-firebase-uid>
```

The seed script creates 250 simulated players with varied states (different levels, jail, hospital, gang membership, stats) for local testing.
