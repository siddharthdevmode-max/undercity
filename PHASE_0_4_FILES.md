# Phase 0–4 — File Reference

## Phase 0: Foundation

### Root Config
- **`package.json`** — npm workspaces monorepo (`backend`, `frontend`, `infra/bullboard`), root scripts (`dev`, `dev:stop`, `dev:reset`, `typecheck`, `test:ci`), devDeps for lint/commit/tests.
- **`commitlint.config.js`** — enforces conventional commit format.
- **`.lintstagedrc.json`** — runs linter + formatter on staged files pre-commit.
- **`.npmrc`** — npm workspace settings (hoisting, strict engine checks).
- **`.gitignore`** — ignores node_modules, dist, .env, logs, coverage.
- **`.nvmrc`** — pins Node 20 for the project.

### Environment
- **`.env`** (root) — global env vars (not committed).
- **`backend/.env`** — backend env vars (not committed).
- **`frontend/.env`** — frontend env vars (not committed).
- **`backend/.env.example`** — documented template for backend env.
- **`frontend/.env.example`** — documented template for frontend env.
- **`frontend/.env.local`** — frontend local overrides (not committed).
- **`frontend/.env.local.example`** — template for frontend local overrides.

### Infrastructure
- **`infra/docker-compose.local.yml`** — local dev services: PostgreSQL 16, Redis 7, pgadmin, redis-commander, MailHog, Bull Board, backend, frontend.
- **`scripts/dev-start.sh`** — starts Docker services, runs migrations + seeds, waits for health.
- **`scripts/dev-stop.sh`** — stops all Docker services gracefully.

### Docker
- **`backend/Dockerfile`** — multi-stage build for backend container.
- **`frontend/Dockerfile`** — multi-stage build for frontend container.

### TypeScript Config
- **`backend/tsconfig.json`** — backend TS paths (`@config/*`, `@middleware/*`, `@models/*`, `@routes/*`, `@services/*`, `@utils/*`, `@queues/*`, `@types/*`).
- **`frontend/tsconfig.app.json`** — frontend app TS paths matching Vite.
- **`frontend/tsconfig.node.json`** — frontend node TS config for Vite/ESLint.

### Build Tooling
- **`frontend/vite.config.ts`** — Vite config: React plugin, proxy to backend, chunk splitting, path aliases.
- **`backend/vitest.config.ts`** — backend unit test config with coverage thresholds (90% stmts, 79% branches, 90% funcs, 90% lines).
- **`backend/vitest.integration.config.ts`** — backend integration test config (separate setup).
- **`frontend/vitest.config.ts`** — frontend test config with coverage (80% lines/funcs/stmts, 70% branches).

### Linting
- **`backend/eslint.config.mjs`** — backend ESLint flat config (TypeScript + import rules).
- **`frontend/eslint.config.js`** — frontend ESLint flat config (React + TypeScript).

### Git Hooks
- **`.husky/pre-commit`** — runs lint-staged before every commit.

### CI/CD
- **`.github/workflows/ci.yml`** — CI pipeline: typecheck, lint, test:ci (coverage), security audit, build, integration tests (PostgreSQL + Redis service containers).
- **`.github/workflows/deploy-staging.yml`** — staging deploy workflow (placeholder).

---

## Phase 1: Backend Core

### Entry Points
- **`backend/src/run.ts`** — true startup entrypoint. Loads `.env`, validates env vars, then dynamically imports `server.ts`. Guarantees env is ready before any config-dependent module.
- **`backend/src/server.ts`** — boot logic: connects DB/Redis, initializes queues/workers, starts HTTP server, scheduled jobs, game tick, graceful shutdown.
- **`backend/src/app.ts`** — pure Express app factory (no side effects). Mounts all middleware + routes under `/api/v1/`. Safe to import in tests.

### Config
- **`backend/src/config/index.ts`** — centralized config builder. Reads env vars, builds config object (DB, Redis, Firebase, CORS, email, payments, game tick, Sentry, rate limits, feature flags, etc.).

### Middleware
- **`backend/src/middleware/securityMiddleware.ts`** — Helmet (CSP, HSTS, frameguard), Permissions-Policy, Morgan HTTP logging.
- **`backend/src/middleware/firebaseAuth.ts`** — Firebase JWT verification, email check, background IP logging, session revocation.
- **`backend/src/middleware/rateLimiter.ts`** — Redis-backed rate limiters: global, per-endpoint, brute-force protection, IP blacklist.
- **`backend/src/middleware/errorHandler.ts`** — centralized error handler: Zod errors, PostgreSQL errors, Redis errors, AppErrors, unknown errors with Sentry capture.
- **`backend/src/middleware/validate.ts`** — Zod schema validation middleware (body/params/query with body complexity guard).
- **`backend/src/middleware/sanitizeMiddleware.ts`** — strips HTML/XSS from req.body, req.query, req.params.
- **`backend/src/middleware/banCheck.ts`** — hard/soft/shadow ban check from Redis cache to DB, attaches trustInfo to request.
- **`backend/src/middleware/requestId.ts`** — attaches X-Request-ID (UUID v4) to every request for log correlation.
- **`backend/src/middleware/cacheHeaders.ts`** — HTTP Cache-Control helpers: noCache, privateCache, shortCache, mediumCache, staticCache, apiCache, conditionalCache, etagCache.
- **`backend/src/middleware/internalOnly.ts`** — guards /metrics to private IP ranges only.
- **`backend/src/middleware/requireAdmin.ts`** — role-based access control with Redis caching (admin, moderator, developer).
- **`backend/src/middleware/turnstileVerifier.ts`** — Cloudflare Turnstile CAPTCHA verification.
- **`backend/src/middleware/challengeVerifier.ts`** — UAC proof-of-work token validation (atomic GETDEL).
- **`backend/src/middleware/idempotency.ts`** — distributed idempotency lock (Redis SETNX + PostgreSQL persistence).

### Models
- **`backend/src/models/userModels.ts`** — UserRow type (47 fields), getUserByFirebaseUid, calcMaxLife, calcMaxNerve, canAttemptCrime, cooldown helpers, tier check.
- **`backend/src/models/crimeModels.ts`** — CrimeDefinition, CrimeProgress, CrimeSpecial types with safe parse functions.

### Utilities
- **`backend/src/utils/logger.ts`** — Winston logger: structured JSON (prod), colored (dev), daily rotation, sensitive key redaction, error rate tracking with alerting.
- **`backend/src/utils/errors.ts`** — full error class hierarchy (AppError + 30+ subclasses with error codes ERR_1xxx through ERR_10xxx).
- **`backend/src/utils/asyncHandler.ts`** — wraps async Express route handlers to forward errors to error handler.
- **`backend/src/utils/pagination.ts`** — offset + cursor pagination helpers for list endpoints.
- **`backend/src/utils/sanitize.ts`** — XSS sanitizer + Zod schema helpers (safeUsername, safeCrimeKey, safeUid).
- **`backend/src/utils/schemas.ts`** — shared Zod validation schemas for all API endpoints.
- **`backend/src/utils/dbHelpers.ts`** — typed DB query wrappers (query, queryOne, queryCount, queryExists, withRetry, retryTransaction).
- **`backend/src/utils/envValidator.ts`** — Zod schema validating ALL environment variables at startup.
- **`backend/src/utils/gracefulShutdown.ts`** — 11-step shutdown sequence (HTTP drain, Socket.IO, queues, game tick, DB, Redis, Sentry, alerts).
- **`backend/src/utils/alerts.ts`** — Discord + Slack webhook alerting with deduplication, rate limiting, backpressure.
- **`backend/src/utils/profanityFilter.ts`** — username validation (reserved names, profanity lexicon, SQL keyword blocking).
- **`backend/src/utils/apiDocs.ts`** — OpenAPI docs endpoint skeleton.

### Types
- **`backend/src/types/express.d.ts`** — augments Express Request with requestId, firebaseUser, trustInfo, userRoles, rawBody.

### Monitoring
- **`backend/src/monitoring/health.ts`** — checkHealth() returning status of DB, Redis, memory, sockets.
- **`backend/src/monitoring/metrics.ts`** — in-memory Prometheus metrics builder (uptime, heap, RSS, pool stats, socket counts).

---

## Phase 2: Backend Services

### Config (remaining files)
- **`backend/src/config/database.ts`** — PostgreSQL pool setup (main + tick pools), transaction helpers, savepoint support, pool stats.
- **`backend/src/config/redis.ts`** — ioredis client with retry strategy, BullMQ connection configs.
- **`backend/src/config/firebase.ts`** — Firebase Admin SDK initialization and verification.
- **`backend/src/config/sentry.ts`** — Sentry init wrapper with proxy support.
- **`backend/src/config/socket.ts`** — Socket.IO server setup with Firebase auth verification.
- **`backend/src/config/tiers.ts`** — user tier definitions (player/citizen/contributor) with regen rates, prices, durations.
- **`backend/src/config/payments.ts`** — Lemon Squeezy webhook verification + product variant config.

### Services
- **`backend/src/services/attackService.ts`** — PvP combat: canAttack checks, executeAttack, buildOutcome.
- **`backend/src/services/bankService.ts`** — deposits, withdrawals, transfers, bank transaction logs.
- **`backend/src/services/behaviorEngine.ts`** — anti-cheat behavior analysis (pre/post crime anomaly detection).
- **`backend/src/services/calendarService.ts`** — in-game calendar events CRUD.
- **`backend/src/services/casinoService.ts`** — gambling games: coinflip, roulette, slots.
- **`backend/src/services/crimeEngine.ts`** — crime outcome resolution: level calculation, sanity caps, reward math.
- **`backend/src/services/crimeService.ts`** — crime DB operations: assertCanAttempt, loadCrime, loadOrCreateProgress, calculateOutcome, updateProgress.
- **`backend/src/services/emailService.ts`** — transactional emails (console/Resend/SendGrid) for 7 email types.
- **`backend/src/services/fingerprintEngine.ts`** — browser fingerprint recording + multi-account detection.
- **`backend/src/services/forumService.ts`** — forum CRUD: categories, threads, replies.
- **`backend/src/services/gameTick.ts`** — global game loop: nerve/energy/life regen, happiness decay, market expiry, circuit breaker.
- **`backend/src/services/gangService.ts`** — gang management: create, invite, join, leave.
- **`backend/src/services/gangWarsService.ts`** — gang warfare system: declare war, war state machine.
- **`backend/src/services/gymService.ts`** — training/gym stats with energy cost.
- **`backend/src/services/immunityCheck.ts`** — UAC immunity period checks with Redis caching.
- **`backend/src/services/inventoryService.ts`** — item inventory management (use, view).
- **`backend/src/services/jobService.ts`** — legal jobs: list, apply, work, quit.
- **`backend/src/services/leaderboardService.ts`** — leaderboard by level, money, points, crimes.
- **`backend/src/services/linkedGangsService.ts`** — allied gangs: request, respond, break alliances.
- **`backend/src/services/marketService.ts`** — player marketplace: list, buy, cancel.
- **`backend/src/services/messageService.ts`** — player inbox/sent messaging system.
- **`backend/src/services/missionService.ts`** — missions/quests: available, start, progress.
- **`backend/src/services/nerveService.ts`** — nerve regeneration by tier, nerve deduction.
- **`backend/src/services/newspaperService.ts`** — in-game newspaper articles with pagination.
- **`backend/src/services/paymentService.ts`** — LemonSqueezy + Razorpay webhook processing, order fulfillment.
- **`backend/src/services/propertyService.ts`** — property ownership: list, buy, collect income.
- **`backend/src/services/referralService.ts`** — referral codes, rewards, stats.
- **`backend/src/services/shadowPunish.ts`** — shadow ban outcome modifier per trust tier.
- **`backend/src/services/travelService.ts`** — city travel with cooldown + cost.
- **`backend/src/services/trustEngine.ts`** — trust score + tier calculation, violation flagging with cooldowns.
- **`backend/src/services/trustRecovery.ts`** — daily trust score recovery batch processing.
- **`backend/src/services/userCache.ts`** — Redis user data caching layer.
- **`backend/src/services/vpnDetection.ts`** — VPN/proxy detection via external IP API.

### Queues
- **`backend/src/queues/index.ts`** — 6 BullMQ queue definitions (trust-recovery, database-backup, idempotency-cleanup, email, game-tick, payment-webhook) with typed job interfaces.
- **`backend/src/queues/workers.ts`** — 5 BullMQ worker implementations with error handling and alerting.
- **`backend/src/queues/scheduler.ts`** — repeatable job scheduler with 4 cron schedules.

### Routes
- **`backend/src/routes/adminRoutes.ts`** — admin API: ban/unban, user search, stats, audit log, queue dashboard.
- **`backend/src/routes/announcementsRoutes.ts`** — system announcements CRUD.
- **`backend/src/routes/authRoutes.ts`** — auth API: sync, me, onboarding, username check, account deletion.
- **`backend/src/routes/challengeRoutes.ts`** — UAC proof-of-work challenge tokens.
- **`backend/src/routes/crimeRoutes.ts`** — crime endpoints: GET list, POST attempt.
- **`backend/src/routes/gameConfigRoutes.ts`** — read-only game configuration.
- **`backend/src/routes/gdprRoutes.ts`** — GDPR data export + account deletion.
- **`backend/src/routes/healthRoutes.ts`** — liveness probe, readiness probe, Prometheus metrics.
- **`backend/src/routes/honeypotRoutes.ts`** — scanner/bot trap routes.
- **`backend/src/routes/mfaRoutes.ts`** — multi-factor authentication endpoints.
- **`backend/src/routes/paymentRoutes.ts`** — checkout + LemonSqueezy/Razorpay webhooks.
- **`backend/src/routes/statRoutes.ts`** — battle statistics endpoints.
- **`backend/src/routes/statsRoutes.ts`** — player stats endpoints.
- **`backend/src/routes/supportRoutes.ts`** — support ticket creation + listing.

### Modules
- **`backend/src/modules/index.ts`** — central route aggregator re-exporting all module routers.
- **`backend/src/modules/crimes/*`** — co-located crime module (crimeEngine, crimeController, crimeService, crimeRoutes, shadowPunish).
- **`backend/src/modules/auth/*`** — co-located auth module (authRoutes, mfaRoutes).
- **`backend/src/modules/bounties/`**, **`chat/`**, **`drugs/`**, **`notifications/`** — empty stubs (game content, user decides later).

### Controllers
- **`backend/src/controllers/crimeController.ts`** — crime request handlers (list crimes, attempt crime).

### Security
- **`backend/src/security/index.ts`** — barrel export for security modules.

---

## Phase 3: Frontend — Comment Stripping

All 109 frontend source files had documentation/prose comments stripped (single-line `//`, block `/* */`, and JSX `{/* */}`). Only ESLint pragmas (`eslint-disable`, `@ts-expect-error`) remain. Cleaned files by category:

### Root
- **`frontend/src/main.tsx`** — app entry point
- **`frontend/src/App.tsx`** — root component with routing
- **`frontend/src/firebase.ts`** — Firebase init
- **`frontend/src/index.css`** — global styles

### Components
- **`frontend/src/components/AdminRoute.tsx`** — admin-only route guard
- **`frontend/src/components/AgeGate.tsx`** — age verification gate
- **`frontend/src/components/CookieBanner.tsx`** — cookie consent banner
- **`frontend/src/components/ErrorBoundary.tsx`** — React error boundary
- **`frontend/src/components/Footer.tsx`** — site footer
- **`frontend/src/components/Header.tsx`** — site header/nav
- **`frontend/src/components/Hero.tsx`** — landing page hero
- **`frontend/src/components/ProtectedRoute.tsx`** — auth route guard
- **`frontend/src/components/Shell.tsx`** — app shell layout
- **`frontend/src/components/SkipNav.tsx`** — accessibility skip-nav
- **`frontend/src/components/StatsSection.tsx`** — live stats display
- **`frontend/src/components/FeatureTile.tsx`** — feature card tile
- **`frontend/src/components/AboutGamesSection.tsx`** — about page games section

### UI Components
- **`frontend/src/components/ui/ConfirmModal.tsx`** — confirmation dialog
- **`frontend/src/components/ui/Icon.tsx`** — SVG icon component
- **`frontend/src/components/ui/Modal.tsx`** — modal dialog
- **`frontend/src/components/ui/PageTransition.tsx`** — route transition wrapper
- **`frontend/src/components/ui/Skeleton.tsx`** — loading skeleton
- **`frontend/src/components/ui/Toast.tsx`** — toast notification

### Context
- **`frontend/src/context/AuthContext.tsx`** — auth state provider
- **`frontend/src/context/ThemeContext.tsx`** — theme state provider

### Hooks
- **`frontend/src/hooks/useAuth.ts`** — auth hook re-export
- **`frontend/src/hooks/useCountUp.ts`** — animated counter
- **`frontend/src/hooks/useFocusTrap.ts`** — focus trapping
- **`frontend/src/hooks/useGameQueries.ts`** — React Query hooks
- **`frontend/src/hooks/useSocket.ts`** — socket connection hook
- **`frontend/src/hooks/useTheme.ts`** — theme hook re-export

### Services
- **`frontend/src/services/admin.ts`** — admin API client
- **`frontend/src/services/analytics.ts`** — PostHog analytics
- **`frontend/src/services/api.ts`** — API client with fingerprint + auth
- **`frontend/src/services/features.ts`** — feature flags API
- **`frontend/src/services/fingerprint.ts`** — fingerprint + integrity
- **`frontend/src/services/socket.ts`** — Socket.IO client
- **`frontend/src/services/stats.ts`** — live stats fetcher

### Pages
- **`frontend/src/pages/Admin.tsx`** — admin dashboard
- **`frontend/src/pages/Crimes.tsx`** — crime page
- **`frontend/src/pages/DevOnboardingPreview.tsx`** — dev onboarding preview
- **`frontend/src/pages/Gym.tsx`** — gym/training
- **`frontend/src/pages/Home.tsx`** — player HQ
- **`frontend/src/pages/Hospital.tsx`** — hospital/heal
- **`frontend/src/pages/Jail.tsx`** — jail page
- **`frontend/src/pages/Landing.tsx`** — public landing page
- **`frontend/src/pages/Legal.tsx`** — legal/privacy pages
- **`frontend/src/pages/Login.tsx`** — login page
- **`frontend/src/pages/Messages.tsx`** — inbox (eslint pragma only)
- **`frontend/src/pages/Onboarding.tsx`** — new user onboarding
- **`frontend/src/pages/Events.tsx`** — events page (eslint pragma only)
- **`frontend/src/pages/Register.tsx`** — registration
- **`frontend/src/pages/Settings.tsx`** — user settings

### Utils
- **`frontend/src/utils/ageVerification.ts`** — age gate storage
- **`frontend/src/utils/apiError.ts`** — typed API error class
- **`frontend/src/utils/cookieConsent.ts`** — cookie consent storage
- **`frontend/src/utils/firebaseErrors.ts`** — Firebase error messages
- **`frontend/src/utils/integrityCheck.ts`** — client integrity checks
- **`frontend/src/utils/toast.ts`** — toast notification system
- **`frontend/src/utils/userEvents.ts`** — user event bus

### Other
- **`frontend/src/lib/queryClient.ts`** — React Query client config
- **`frontend/src/types/index.ts`** — shared type definitions
- **`frontend/src/test/setup.ts`** — test setup (vitest)
- **`frontend/src/styles/*.css`** — 25 CSS files cleaned of `/* */` sections

### Tests Cleaned
- **`frontend/src/context/__tests__/AuthContext.test.tsx`**
- **`frontend/src/services/__tests__/analytics.test.ts`**
- **`frontend/src/services/__tests__/api.test.ts`**
- **`frontend/src/services/__tests__/socket.test.ts`**
- **`frontend/src/services/__tests__/stats.test.ts`**
- **`frontend/src/utils/__tests__/ageVerification.test.ts`**
- **`frontend/src/utils/__tests__/cookieConsent.test.ts`**
- **`frontend/src/utils/__tests__/integrityCheck.test.ts`**
- **`frontend/src/utils/__tests__/protectedRoute.test.tsx`**
- **`frontend/src/utils/__tests__/toast.test.ts`**
- **`frontend/src/utils/__tests__/userEvents.test.ts`**

---

## Phase 4: CI/CD Verification & Polish

### Test Results
- **Backend:** 57 test files, 984 tests, 0 failures. Coverage: 91.51% stmts, 79.93% branches, 92.15% funcs, 93.44% lines
- **Frontend:** 13 test files, 147 tests, 0 failures. Coverage: 90.76% stmts, 81.69% branches, 100% funcs, 97.29% lines

### TypeScript 6.0 Migration
- Added `ignoreDeprecations: "6.0"` to `backend/tsconfig.json` and `frontend/tsconfig.app.json`
- Fixed `fingerprint.ts` type issues with `@fingerprintjs/fingerprintjs` proper typing and null guard
- Fixed `modules/index.ts` default export re-export for `crimeRoutes`
- Installed missing `@sentry/node`, `resend`, `@sentry/react`, `@fingerprintjs/fingerprintjs` dependencies

### Lint Fixes
- Removed unused `eslint-disable react-refresh/only-export-components` directives from `AuthContext.tsx` and `ThemeContext.tsx`
- Added `void 0;` to empty catch blocks in `Login.tsx`, `Register.tsx`, `socket.ts`, `stats.ts`

### CI Workflows (`.github/workflows/`)
- **`ci.yml`** — Quality (typecheck, lint, test:ci, audit, build) + Integration (postgres, redis)
- **`deploy-staging.yml`** — extends ci.yml, adds build + deploy placeholder
