# Local Testing — Undercity Infrastructure (Phases 6-10)

## Quick Start

```bash
# 1. Start the full stack (backend + db + redis)
docker compose -f infra/docker-compose.local.yml up -d

# 2. Verify health
curl http://localhost:5000/api/health
# Expected: {"status":"ok","timestamp":"..."}

# 3. Check detailed health (tests DB + Redis)
curl http://localhost:5000/api/health/detailed

# 4. View Prometheus metrics
curl http://localhost:5000/api/health/metrics

# 5. Include monitoring (prometheus + grafana)
docker compose -f infra/docker-compose.local.yml --profile monitoring up -d

# 6. Access monitoring
#   - Prometheus: http://localhost:9090
#   - Grafana:    http://localhost:3001 (admin/admin)
```

---

## What to Test

### Phase 6: Deployment & Runtime

| Test | Command | Expected |
|------|---------|----------|
| Liveness probe | `curl localhost:5000/api/health` | `{"status":"ok"}` |
| Readiness probe | `curl localhost:5000/api/health/detailed` | All services "connected" |
| Cluster mode | `CLUSTER_ENABLED=true npx tsx src/cluster.ts` | Multiple workers start |
| Graceful shutdown | `kill -TERM <pid>` | Logs show shutdown sequence |

### Phase 7: Data Integrity

| Test | Command | Expected |
|------|---------|----------|
| DB connection | `docker compose exec db pg_isready -U postgres` | `accepting connections` |
| Backup script | `npm --prefix backend run backup` | Backup file in `backups/` |
| Migration check | Check `backend/migrations/` exists | Directory with migration files |

### Phase 8: Security

| Test | Command | Expected |
|------|---------|----------|
| Rate limiting | `for i in $(seq 1 200); do curl -s localhost:5000/api/health; done` | Some 429 responses |
| Turnstile bypass | Test token works in dev | No error with `1x000...0AA` key |
| Input sanitization | `curl -X POST -d '{"name":"<script>"}' localhost:5000/api/v1/...` | HTML stripped |

### Phase 9: Observability

| Test | Command | Expected |
|------|---------|----------|
| Prometheus metrics | `curl localhost:5000/api/health/metrics` | Plaintext prometheus format |
| Prometheus target | Open `http://localhost:9090/targets` | "undercity-backend" UP |
| Grafana | Open `http://localhost:3001` | Login page (admin/admin) |
| K6 smoke test | `k6 run infra/k6/scenarios/smoke-test.js` | All checks pass |

### Phase 10: Operations

| Test | Command | Expected |
|------|---------|----------|
| Deploy script (dry) | `bash infra/scripts/deploy.sh --dry-run` | Runs without deploying |
| Cleanup script (dry) | `bash infra/scripts/cleanup.sh --dry-run` | Shows what would be cleaned |

---

## Testing Without Docker (Fast Dev Loop)

```bash
# Terminal 1: Start infra services
docker compose -f infra/docker-compose.local.yml up -d db redis

# Terminal 2: Start backend in dev mode
cd backend
npm run dev
# Backend starts on http://localhost:5000

# Terminal 3: Test
curl http://localhost:5000/api/health
curl http://localhost:5000/api/health/detailed
```

---

## Testing Production Build Locally

```bash
# Build and start production containers
docker compose -f infra/docker-compose.prod.yml up -d --build

# Test
curl http://localhost:5000/api/health

# Check logs
docker compose -f infra/docker-compose.prod.yml logs -f backend
```

---

## Load Testing with K6

```bash
# Start the backend first, then:
k6 run infra/k6/scenarios/smoke-test.js

# Full load test (ramps to 200 users)
k6 run infra/k6/scenarios/load-test.js

# Custom target:
BASE_URL=http://localhost:5000 k6 run infra/k6/scenarios/load-test.js
```

## Expected Metrics

After running load tests, Prometheus should show:
- `http_requests_total` — increasing counter
- `http_request_duration_ms` — histogram of response times
- `process_heap_used_bytes` — memory gauge
- `db_up` / `redis_up` — service health gauges
