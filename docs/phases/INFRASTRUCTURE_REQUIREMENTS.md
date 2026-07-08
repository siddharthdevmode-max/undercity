# UNDERCITY — Infrastructure Requirements Per Phase

## What each phase needs to run correctly

---

## PHASE 0 — Localhost Foundation

### Docker Services Required (13 total)

| Service         | Image                           | Port      | Purpose                   |
| --------------- | ------------------------------- | --------- | ------------------------- |
| PostgreSQL      | postgres:15.18-alpine           | 5432      | Primary database          |
| Redis           | redis:7.4-alpine                | 6379      | Cache + sessions + queues |
| Backend         | node:22-alpine (custom)         | 5000      | Game API                  |
| Frontend        | node:22-alpine (custom)         | 5173      | Player UI                 |
| Nginx           | nginx:1.27-alpine               | 8080      | Reverse proxy             |
| MinIO           | minio/minio                     | 9000/9001 | Object storage            |
| Meilisearch     | getmeili/meilisearch:v1.6       | 7700      | Search                    |
| Prometheus      | custom (prom/prometheus:v3.5.4) | 9090      | Metrics                   |
| Grafana         | grafana/grafana:11.6.1          | 3002      | Dashboards                |
| pgAdmin         | dpage/pgadmin4:8.14             | 5050      | DB GUI                    |
| Redis Commander | rediscommander/redis-commander  | 8081      | Redis GUI                 |
| BullBoard       | custom                          | 8083      | Queue GUI                 |
| MailHog         | mailhog/mailhog:v1.0.1          | 1025/8025 | Email testing             |

### Database Requirements

- PostgreSQL 15+
- All 57+ migrations applied
- analytics schema isolated
- wallet_transactions and bank_transactions tables separate

### Redis Requirements

- maxmemory-policy: noeviction
- appendonly: yes
- BullMQ queues initialized

### Environment Variables

- All 75+ variables documented in .env.example
- backend/.env populated from template
- No secrets committed to git

### Code Quality Gates

- TypeScript: 0 errors
- ESLint: 0 errors
- Module boundary linter: 0 violations
- gitleaks: 0 secrets

### Testing Gates

- Backend unit tests: 1070+ passing
- Frontend unit tests: 180+ passing
- Integration tests: passing (Firebase-dependent skipped)
- Gauntlet: 49/50 (1 design warning acceptable)
- Economy integrity: 18/18 clean
- Phase 0 verify: all checks green

---

## PHASE 1 — Auth & Security Baseline

### Additional Infrastructure

- Firebase project configured
- FIREBASE_SERVICE_ACCOUNT_JSON in env (not committed)
- Email provider configured (MailHog for local)

### New Database Tables Required

- auth_access_log
- admin_audit_log
- uac_violations
- device_fingerprints
- referrals
- referral_milestones
- wallet_transactions
- bank_transactions

### Security Requirements

- All protected routes return 401 without auth
- All security headers present (X-Frame, CSP, nosniff, etc.)
- CORS locked to known origins
- Invalid JSON returns 400 (not 500)
- Stack traces never reach client
- Rate limiting on auth endpoints
- Ban system operational (hard/soft/shadow)
- Session revocation < 3 seconds

### New Services Required

- trustEngine (anti-cheat scoring)
- behaviorEngine
- fingerprintEngine
- vpnDetection
- shadowPunish

---

## PHASE 2 — Game Systems (Current Phase)

### Additional Infrastructure

- MinIO buckets created (avatars, exports, backups)
- Meilisearch indexes created (players, items, market)
- total_xp column on users
- wallet_transactions fully wired to all money systems

### New Database Tables Required

- gyms, gym_subscriptions
- headhunts, headhunt_reveals
- vault_deposits, city_vault_accounts, city_vault_transactions
- overseas_banks, overseas_accounts, overseas_deposits
- bank_global_stats
- crimes, user_crime_progress, crime_specials
- items, user_inventory
- market_listings
- pvp_attacks
- referral_milestones
- calendar_events
- travel_tickets, travel_history, cities
- jobs, user_jobs
- properties, user_properties
- gang_members, gangs, gang_wars
- missions, user_missions
- notifications
- messages (user_messages)
- forum_categories, forum_threads, forum_posts
- newspaper_articles
- casino_log

### Systems That Must Be Wired to wallet_transactions

- [ ] crimes → crime_reward / crime_penalty
- [ ] attacks → attack_reward / attack_loss
- [ ] jobs → job_pay
- [ ] properties → property_income / upkeep
- [ ] casino → casino_win / casino_loss
- [ ] market → market_sale / market_purchase
- [ ] missions → mission_reward
- [x] headhunts → headhunt_place / headhunt_claim
- [x] admin → admin_adjust
- [x] bank transfers → wire_fee / transfer_in / transfer_out

### Systems That Must Be Wired to grantXp()

- [ ] crimes → grantXp(userId, amount, 'crime')
- [ ] attacks → grantXp(userId, amount, 'attack')
- [ ] gym training → grantXp(userId, amount, 'gym')
- [ ] jobs → grantXp(userId, amount, 'job')
- [ ] casino → grantXp(userId, amount, 'casino')
- [ ] travel → grantXp(userId, amount, 'travel')
- [ ] missions → grantXp(userId, amount, 'mission')

### Travel Unlock Gates

- Level 15: air travel unlocked
- Level 20: sea travel unlocked
- Level 25: full travel

---

## PHASE 3 — System Integration

### Requirements

- EventBus wired to all systems
- Analytics capturing domain events from all sources
- Notification system called on all game events
- GameTick integration with all time-based systems:
  - processVaultMaturities()
  - processOverseasMaturities()
  - processExpiredHeadhunts()
  - nerve/energy regeneration
  - property income
  - job tick (if applicable)
- Level-up system wired to referral milestones
- Trust engine called on all suspicious actions

---

## PHASE 4 — Full Test Coverage

### Requirements

- 1500+ backend unit tests
- 100+ integration tests
- Economy race condition test suite (concurrent bank ops)
- Combat balance simulation tests
- Load test passing (k6, 100 concurrent users)
- Accessibility audit (axe, 0 critical violations)
- Performance baseline (Lighthouse > 70)
- Security scan (OWASP ZAP clean)
- Manual browser pass (all 47 pages load, 0 JS errors)

---

## PHASE 5 — Documentation

### Requirements

- In-game help text for every system
- OpenAPI docs complete (all routes documented)
- Admin runbook complete
- Moderation guide written
- Developer onboarding guide (15-minute setup target)
- Disaster recovery runbook tested
- Economy health monitoring runbook

---

## PHASE 6 — Beta Readiness

### Additional Infrastructure Required

- Cloud hosting (VPS or managed)
- Managed PostgreSQL (Supabase, RDS, or similar)
- Managed Redis (Upstash or ElastiCache)
- Cloudflare R2 (replaces MinIO)
- Real domain + TLS (Caddy or Certbot)
- CDN for static assets
- Real email provider (Resend)
- Real secrets manager (Vault or Doppler)
- Uptime monitoring (Better Uptime or similar)
- On-call alerting (Discord webhook minimum)

### New Systems Required for Beta

- Player report queue
- Moderation action undo tools
- Granular moderator permissions
- Company system basics
- Education system
- Drug addiction system
- Federal custody system
- Economy upkeep (property costs + wealth tax)
- Bazaar (player shops)
- Stock exchange backend

---

## PHASE 7 — Production Launch

### Requirements

- All Phase 6 infrastructure + scaled
- Backup/restore drills completed (monthly schedule)
- Load test at 5x expected day-1 traffic
- Blue-green deployment configured
- All legal pages published (ToS, Privacy, Age verification)
- Payment provider approved (LemonSqueezy or Razorpay)
- Cookie consent live
- GDPR compliance verified
- Security audit completed
- All game systems balanced
- Onboarding mission chain (10 NPC missions) complete
