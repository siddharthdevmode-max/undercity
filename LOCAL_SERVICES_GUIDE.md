# UNDERCITY LOCAL SERVICES — COMPLETE GUIDE

This guide explains every service running on your localhost, what it does, and how to use it.

---

## QUICK REFERENCE

| Service         | URL                            | Login                                | Purpose                          |
| :-------------- | :----------------------------- | :----------------------------------- | :------------------------------- |
| Frontend        | http://localhost:5173          | Firebase                             | The game itself                  |
| Backend API     | http://localhost:5000          | Bearer token                         | REST API                         |
| API Docs        | http://localhost:5000/api/docs | None                                 | OpenAPI spec                     |
| Nginx Proxy     | http://localhost:8080          | None                                 | Production-like proxy            |
| pgAdmin         | http://localhost:5050          | admin@undercity.gg / undercity_admin | Database browser                 |
| Redis Commander | http://localhost:8081          | admin / undercity_admin              | Redis browser                    |
| MailHog         | http://localhost:8025          | None                                 | Email inbox (catches all emails) |
| BullBoard       | http://localhost:8083          | admin / undercity_admin              | Job queue monitor                |
| Prometheus      | http://localhost:9090          | None                                 | Metrics + queries                |

---

## SERVICE-BY-SERVICE GUIDE

### 1. FRONTEND (http://localhost:5173)

**What it is:** Your actual game UI. Built with React + Vite.

**When to use:**

- Test gameplay
- Test UI components
- Reproduce user bugs
- Manual QA

**Key pages:**

- `/` — Landing page
- `/login` — Sign in
- `/register` — Sign up
- `/home` — Dashboard (after login)
- `/crimes` — Crime page
- `/bank` — Bank page
- `/church` — Church page
- `/headhunt` — Bounty board
- `/profile/:username` — Player profile

**Login methods:**

- Google sign-in (most common)
- Email + password
- Existing seeded test accounts

---

### 2. BACKEND API (http://localhost:5000)

**What it is:** Your Node.js + Express + TypeScript API server.

**When to use:**

- Test endpoints directly with curl
- Verify backend responses
- Debug API issues

**Key endpoints:**

- `GET /api/v1/health` — Health check (no auth)
- `GET /api/v1/health/detailed` — Full system status
- `GET /api/v1/church/rings` — Public ring shop
- `GET /api/v1/bank/global-stats` — Public bank stats
- `GET /api/v1/headhunt/board/public` — Public bounty board

**Test public endpoint:**
curl http://localhost:5000/api/v1/health

**Test protected endpoint (needs token):**
curl -H "Authorization: Bearer YOUR_TOKEN" http://localhost:5000/api/v1/auth/me

### 3. API DOCS (http://localhost:5000/api/docs)

**What it is:** Auto-generated OpenAPI documentation.

**When to use:**

- Browse all available endpoints
- See request/response schemas
- Try endpoints in browser

**Currently:** Basic info — full schemas coming in Phase 2.

### 4. NGINX PROXY (http://localhost:8080)

**What it is:** Production-like reverse proxy.

**When to use:**

- Test how the API behaves behind a real proxy
- Verify CORS works through proxy
- Test rate limiting (nginx layer)
- Verify security headers

**Try:**
curl http://localhost:8080/api/v1/health

**Why it matters:** In production, nginx will be in front of the backend. Testing through nginx now catches issues you wouldn't see hitting the backend directly.

### 5. pgAdmin (http://localhost:5050)

**What it is:** GUI for PostgreSQL database.

**Login:**

- Email: admin@undercity.gg
- Password: undercity_admin

**First-time setup:**

1. Click "Add New Server"
2. General tab → Name: Undercity
3. Connection tab:
   - Host: db
   - Port: 5432
   - Database: undercity
   - Username: postgres
   - Password: undercity_dev_pass
4. Click Save

**When to use:**

- Browse all tables
- Run SQL queries
- Check user data
- Verify migrations applied
- Debug DB issues

**Useful queries:**

- `SELECT COUNT(*) FROM users;`
- `SELECT * FROM crimes ORDER BY tier, unlock_level;`
- `SELECT * FROM marriages WHERE status = 'active';`
- `SELECT * FROM credit_transactions WHERE user_id = 1;`

### 6. REDIS COMMANDER (http://localhost:8081)

**What it is:** GUI for Redis cache + sessions.

**Login:**

- Username: admin
- Password: undercity_admin

**When to use:**

- See what's cached
- Check rate limit counters
- Inspect game tick state
- Debug session issues
- View BullMQ queue keys

**Key things to look for:**

- gametick:count — Current tick number
- gametick:lasttick — Last tick timestamp
- rl:auth_sync:\* — Auth rate limit counters
- rl:global:\* — Global rate limit counters
- ban:hard:\* — Hard ban cache
- ban:soft:\* — Soft ban cache
- user:cache:\* — User data cache
- bull:email:\* — Email queue
- bull:game-tick:\* — Game tick queue

### 7. MailHog (http://localhost:8025)

**What it is:** Fake email server that catches all outgoing emails.

**When to use:**

- Test welcome emails on registration
- Verify password reset emails
- Check ban notification emails
- Test purchase confirmations
- Debug any email-sending code

**How it works:**

- Backend sends emails to MailHog SMTP (port 1025)
- MailHog catches them and displays in web UI
- No actual emails are sent in dev

**No login needed** — just open the URL.

### 8. BullBoard (http://localhost:8083)

**What it is:** Visual dashboard for BullMQ background jobs.

**Login:**

- Username: admin
- Password: undercity_admin

**When to use:**

- See pending jobs
- Check failed jobs
- Monitor job processing
- Debug queue issues
- See repeated jobs (schedulers)

**Queues to watch:**

- email — Welcome emails, notifications
- game-tick — Every-minute tick jobs
- payment-webhook — Payment processing
- trust-recovery — Daily trust score recovery
- database-backup — Scheduled DB backups
- idempotency-cleanup — Cleanup expired keys
- headhunt-expiry — Mark expired headhunts
- notification-delivery — Push notifications

**Status indicators:**

- Completed — job ran successfully
- Failed — job threw an error
- Active — currently running
- Waiting — queued, not yet started
- Delayed — scheduled for future

### 9. PROMETHEUS (http://localhost:9090)

**What it is:** Time-series metrics database for monitoring.

**When to use:**

- Monitor server performance
- Check memory usage over time
- Track request rates
- Build dashboards
- Set up alerts (production)

**Try these queries** (paste in query box, click Execute):

- process_uptime_seconds
- process_heap_used_bytes
- http_requests_total
- nodejs_external_memory_bytes

**Status check:**

- Go to Status → Targets
- undercity-backend should show UP

## DAILY DEVELOPMENT WORKFLOW

### Starting your day

bash scripts/dev-start.sh

Wait for "UNDERCITY IS READY" then open http://localhost:5173

### Verifying everything works

bash scripts/dev-health.sh

Should show all green checks.

### When something breaks

docker compose -f infra/docker-compose.local.yml ps
docker compose -f infra/docker-compose.local.yml logs --tail=50 backend
docker compose -f infra/docker-compose.local.yml restart backend

### Stopping for the day

bash scripts/dev-stop.sh

OR fresh start tomorrow (wipe DB):
bash scripts/dev-stop.sh --reset

## COMMON DEBUGGING WORKFLOWS

### "Backend returns wrong data"

1. Open pgAdmin → check actual DB state
2. Check backend logs for errors
3. Test endpoint directly with curl

### "Email isn't being sent"

1. Open MailHog (http://localhost:8025)
2. Open BullBoard → check email queue
3. Look for failed jobs
4. Click failed job → see error details

### "Game tick stopped"

1. Open Redis Commander
2. Check gametick:count key — is it increasing?
3. Open BullBoard → check game-tick queue
4. Check backend logs for tick errors

### "Rate limited"

1. Open Redis Commander
2. Find rl:\* keys
3. Delete the relevant one to reset:
   docker compose -f infra/docker-compose.local.yml exec redis redis-cli DEL "rl:auth_sync:ip:127.0.0.1"

### "User stuck in jail"

1. Open pgAdmin
2. Run: UPDATE users SET jail_until = NULL WHERE username = 'X';

## TYPICAL TEST FLOWS

### Test full registration flow

1. Open http://localhost:5173
2. Click Register
3. Use Google sign-in OR email+password
4. Check MailHog for welcome email
5. Check pgAdmin → users table → new user appears
6. Check BullBoard → email queue → completed job

### Test a crime

1. Login at http://localhost:5173
2. Go to /crimes
3. Click any crime
4. Open browser DevTools → Network tab
5. See POST /api/v1/crimes/attempt
6. Check response in DevTools
7. Verify in pgAdmin

### Test bank transfer

1. Login as User A
2. Go to /bank → Transfer tab
3. Send money to User B
4. Open second browser tab → login as User B
5. Verify money received in /bank
6. Check pgAdmin → bank_transactions → see both entries

---

## SECURITY NOTES

### Files that should NEVER be committed:

- backend/.env
- backend/firebase-service-account.json
- LOCAL_CREDENTIALS.md
- LOCAL_SERVICES_GUIDE.md (this file)

All are gitignored already.

### Default passwords are dev-only:

- pgAdmin admin password
- Redis Commander password
- BullBoard password
- PostgreSQL password

**Never use these in production.**

---

## TROUBLESHOOTING

### Backend won't start

docker compose -f infra/docker-compose.local.yml logs backend --tail=50

Common issues:

- Firebase service account file missing
- DB not ready yet (wait 30s)
- Port 5000 already in use

### Frontend shows white screen

Open browser DevTools (F12), check Console tab for errors. Most likely: missing env vars in frontend/.env.local

### Cannot login

- Check backend logs for "Invalid token" or "Firebase" errors
- Verify backend/firebase-service-account.json exists
- Verify it's mounted in container:
  docker compose -f infra/docker-compose.local.yml exec backend ls -la /app/firebase-service-account.json

### Database connection failed

docker compose -f infra/docker-compose.local.yml ps | grep postgres
docker compose -f infra/docker-compose.local.yml restart db

### Need to wipe everything and start fresh

bash scripts/dev-stop.sh --reset
bash scripts/dev-start.sh

## USEFUL TERMINAL COMMANDS

### View logs in real-time

docker compose -f infra/docker-compose.local.yml logs -f backend

### Connect to PostgreSQL directly

docker compose -f infra/docker-compose.local.yml exec db psql -U postgres -d undercity

### Connect to Redis directly

docker compose -f infra/docker-compose.local.yml exec redis redis-cli

### Run a one-off query

docker compose -f infra/docker-compose.local.yml exec -T db psql -U postgres -d undercity -c "SELECT COUNT(\*) FROM users;"

### Check what's in Redis

docker compose -f infra/docker-compose.local.yml exec -T redis redis-cli keys "\*" | head -20

### See all containers

docker compose -f infra/docker-compose.local.yml ps

### Check container resource usage

docker stats

grep -q "LOCAL*SERVICES_GUIDE.md" .gitignore || echo "LOCAL_SERVICES_GUIDE.md" >> .gitignore
ls -la LOCAL*\*.md
echo "Done!"
