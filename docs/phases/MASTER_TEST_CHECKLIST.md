# UNDERCITY — Master Test Checklist

## Every test that must pass for a perfect localhost

---

## AUTOMATED TESTS (run with scripts)

### Category 1: Unit Tests

**Command:** `npm --prefix backend run test`
**Target:** 1500+ tests passing (currently 1070)
**Coverage areas:**

- [ ] bankService (63 tests) ✅
- [ ] headhuntService tests
- [ ] levelService (19 tests) ✅
- [ ] referralService (9 tests) ✅
- [ ] calendarService (10 tests) ✅
- [ ] analyticsService (8 tests) ✅
- [ ] eventBus (10 tests) ✅
- [ ] crimeService, crimeEngine, crimeModels ✅
- [ ] attackService ✅
- [ ] gymService (9 tests) ✅
- [ ] All other services ✅
- [ ] Error handler ✅
- [ ] Trust engine ✅

**Frontend unit tests command:** `npm --prefix frontend run test`
**Target:** 180+ tests passing ✅

---

### Category 2: Integration Tests

**Command:** `npm --prefix backend run test:integration`
**Target:** All passing (Firebase-dependent correctly skipped)

- [x] Health endpoint returns correct structure
- [x] Auth routes return 401 without token
- [x] CORS allows known origins, blocks unknown
- [x] Market routes require auth
- [x] Bank wallet routes require auth
- [ ] Crime workflow end-to-end (needs Firebase token)
- [ ] Bank deposit/claim workflow (needs Firebase token)
- [ ] Gym subscribe/train workflow (needs Firebase token)

---

### Category 3: Gauntlet

**Command:** `bash scripts/gauntlet.sh`
**Target:** 49/50 (1 design warning acceptable)

- [x] Backend unit tests: 1070+ ✅
- [x] Frontend unit tests: 180+ ✅
- [x] Auth protection: 21 routes return 401 ✅
- [x] Public routes: 8 routes return 200 ✅
- [x] Security headers: all 6 present ✅
- [x] CORS enforcement ✅
- [x] Injection probing (SQL, XSS, path traversal) ✅
- [~] Rate limiting (1 design warning — health endpoint intentionally unlimited)
- [x] Error handling (JSON, no stack traces) ✅
- [x] Database integrity ✅
- [x] Chaos test (Redis kill + recovery) ✅
- [x] Concurrent stress (50/50 succeed) ✅

---

### Category 4: Phase 0 Verify

**Command:** `bash scripts/phase0-verify.sh`
**Target:** All green

- [x] 13 services healthy ✅
- [x] 15 ports, no collisions ✅
- [x] Prometheus scraping backend ✅
- [x] Grafana 2 dashboards provisioned ✅
- [x] Metrics endpoint returning data ✅
- [x] 57+ migrations applied ✅
- [x] Analytics schema isolated ✅
- [x] Redis PONG + noeviction ✅
- [x] Security headers ✅
- [x] CORS ✅
- [x] Secrets not committed ✅
- [x] 10 module folders ✅
- [x] EventBus exists ✅
- [x] Typecheck clean ✅
- [x] Lint clean ✅
- [x] Module boundaries clean ✅

---

### Category 5: Economy Integrity

**Command:** `bash tests/economy/integrity-check.sh`
**Target:** 18/18 clean

- [x] No negative money balances ✅
- [x] No negative credits ✅
- [x] No negative energy/nerve/life ✅
- [x] No negative stats ✅
- [x] No orphan bank transactions ✅
- [x] No orphan gym subscriptions ✅
- [x] No orphan referrals ✅
- [x] No duplicate firebase UIDs ✅
- [x] No duplicate usernames ✅
- [x] 50 gyms seeded ✅
- [x] 25 crimes seeded ✅
- [x] 6 ring types seeded ✅
- [x] Cities seeded (40+) ✅
- [x] Jobs seeded ✅
- [x] Analytics tables exist ✅

---

### Category 6: API Test

**Command:** `bash scripts/api-test.sh`
**Target:** All passing

- [x] 9 public endpoints return 200 ✅
- [x] 21 protected endpoints return 401 ✅
- [x] POST endpoints without auth return 401 ✅
- [x] Invalid JSON returns 400 ✅
- [x] Unknown routes return 404 JSON ✅
- [x] No stack traces in error responses ✅
- [x] All security headers present ✅
- [x] CORS allows localhost:5173 ✅
- [x] CORS blocks evil.com ✅

---

### Category 7: Full Phase Test Suite

**Command:** `bash scripts/test-all-phases.sh`
**Target:** All sections passing

---

## MANUAL TESTS (human verification required)

### Category 8: Browser Visual Tests

**Reference:** `docs/testing/manual-browser-checklist.md`

**Public pages (no login):**

- [ ] Landing page loads, no JS errors
- [ ] Login page loads
- [ ] Register page loads
- [ ] About page loads
- [ ] Legal page loads

**Auth flow:**

- [ ] Register new account (Firebase configured)
- [ ] Login with test credentials
- [ ] Auth/me loads user data after login
- [ ] Logout clears session
- [ ] Protected pages redirect to login after logout

**Game pages (login required):**

- [ ] /home — loads, no errors
- [ ] /crimes — loads, crime list visible
- [ ] /bank — loads, all 4 bank sections visible
- [ ] /gym — loads, available gyms shown
- [ ] /inventory — loads
- [ ] /market — loads
- [ ] /headhunt — loads public board
- [ ] /referral — loads code and stats
- [ ] /calendar — loads general + personal tabs
- [ ] /messages — loads inbox
- [ ] /notifications — loads list
- [ ] /profile/:username — loads with stats
- [ ] /leaderboard — loads rankings
- [ ] /gang — loads
- [ ] /forum — loads categories
- [ ] /travel — loads city list
- [ ] /jail — loads status
- [ ] /hospital — loads status
- [ ] /casino — loads
- [ ] /jobs — loads job list
- [ ] /properties — loads
- [ ] /missions — loads
- [ ] /newspaper — loads articles
- [ ] /church — loads (The Pillar)
- [ ] /settings — loads
- [ ] /attack — loads

**DevTools checks:**

- [ ] Console: zero red errors on any page
- [ ] Network: zero unexpected 4xx/5xx on page load
- [ ] WebSocket: connects without repeated failures

---

### Category 9: Admin Tools Test (manual)

- [ ] /admin page loads for admin user
- [ ] Can search for a user by username
- [ ] Can view full user profile
- [ ] Can shadow ban a test account
- [ ] Can unban the test account
- [ ] Audit log shows the ban + unban actions
- [ ] Force logout works (user loses session)
- [ ] DB health shows correct stats
- [ ] Queue stats visible

---

### Category 10: Bank System Manual Test

- [ ] Can view wallet balance
- [ ] Can transfer money (0.5% wire fee deducted)
- [ ] Transfer shows in wallet_transactions history
- [ ] Can deposit to vault
- [ ] Vault deposit shows in bank_transactions
- [ ] Can deposit to city vault
- [ ] City vault withdrawal charges 0.5% fee
- [ ] Overseas bank locked until in correct city
- [ ] Bank global stats update on deposit
- [ ] Economic pressure note changes when vault fills

---

### Category 11: Headhunt Manual Test

- [ ] Can place a headhunt on a player
- [ ] Headhunt appears on public board (red colour)
- [ ] Headhunt shows as anonymous when anon=true
- [ ] Target receives notification
- [ ] On-me board shows headhunts placed on you
- [ ] Reveal costs 25% of total_cost
- [ ] Reveal success is ~25% (test multiple times)
- [ ] After reveal, name visible only to you, not public board

---

## ECONOMY RACE CONDITION TESTS

### Category 12: Concurrent Operations

**Command:** custom scripts (to be built)

- [ ] 10 simultaneous vault deposits — no negative balance
- [ ] 10 simultaneous transfers — no double-spend
- [ ] Concurrent headhunt claims — only 1 succeeds per headhunt
- [ ] Concurrent overseas deposits — cap enforced correctly

---

## PERFORMANCE TESTS

### Category 13: Lighthouse (manual, Chrome DevTools)

**Target:** Performance > 70, Accessibility > 90

- [ ] Landing page Lighthouse score
- [ ] Home page Lighthouse score
- [ ] Key game pages Lighthouse score

---

## SECURITY TESTS

### Category 14: Security Scan

**Command:** `bash tests/security/audit.sh`

- [x] npm audit: 0 critical vulnerabilities ✅
- [x] No secrets in source code ✅
- [x] No live API keys committed ✅
- [ ] OWASP ZAP passive scan (run manually)
- [x] firebase-service-account.json not tracked ✅
- [x] backend/.env not tracked ✅

---

## LOAD TESTS (Phase 4+, not required for current phase)

### Category 15: k6 Load Tests (to be built)

**Install:** `brew install k6` or `snap install k6`

- [ ] 100 concurrent users browsing (p95 < 500ms)
- [ ] 50 concurrent crime attempts
- [ ] 20 concurrent bank operations
- [ ] 10 concurrent headhunt place operations

---

## WHAT'S CURRENTLY PASSING✅ CAT 1: Backend unit tests 1070/1070

✅ CAT 1: Frontend unit tests 180/180
✅ CAT 2: Integration tests 74/74 (9 skipped by design)
✅ CAT 3: Gauntlet 49/50 (1 design warning)
✅ CAT 4: Phase 0 verify all green
✅ CAT 5: Economy integrity 18/18
✅ CAT 6: API test all passing
✅ CAT 14: Security (code) clean

⚠️ PENDING:
CAT 7: Full phase suite (runs all above)
CAT 8: Browser manual (needs Firebase + browser)
CAT 9: Admin manual (needs admin account)
CAT 10: Bank manual (needs real account)
CAT 11: Headhunt manual (needs 2 accounts)
CAT 12: Race conditions (scripts not built yet)
CAT 13: Lighthouse (manual browser)
CAT 14: OWASP ZAP (manual tool)
CAT 15: k6 load tests (not built yet)

text

---

## PHASE SIGN-OFF CRITERIA

### Phase 0 Sign-off ✅ COMPLETE

All automated checks green. 13 services healthy. Docs written.

### Phase 1 Sign-off ✅ COMPLETE

Auth protection verified. Security headers confirmed. Bank baseline done.

### Phase 2 Sign-off (IN PROGRESS)

- [ ] All game systems wired to wallet_transactions
- [ ] All game systems wired to grantXp()
- [ ] Travel system complete (40 cities, transport tiers)
- [ ] Attack system complete (30 rounds, 4 outcomes)
- [ ] Job system redesigned (10 fields × 10 levels)
- [ ] Economy upkeep built
- [ ] Browser manual pass: 0 errors on all 47 pages
- [ ] Economy race condition tests passing

### Phase 3 Sign-off (NOT STARTED)

- [ ] EventBus wired to all systems
- [ ] All notifications working
- [ ] GameTick running all processes
- [ ] Level-up → referral chain verified live

### Phase 4 Sign-off (NOT STARTED)

- [ ] 1500+ unit tests
- [ ] Load test passing (k6)
- [ ] Lighthouse > 70 on key pages
- [ ] OWASP ZAP clean
- [ ] All 15 test categories green

### Phase 5 Sign-off (NOT STARTED)

- [ ] All docs written and current
- [ ] Runbooks tested

### Phase 6 Sign-off = Beta Launch Ready

- [ ] Cloud infrastructure live
- [ ] All Phase 2-5 sign-offs complete
- [ ] Legal pages published
- [ ] Payment flow tested

_Last updated: 2026-07-08_
