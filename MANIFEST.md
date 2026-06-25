# Undercity — Project Manifest

**Localhost development environment** for Undercity, a browser-based crime MMO (Torn City competitor).

| Aspect | Details |
|--------|---------|
| Frontend | React 19 + TypeScript + Vite 8 |
| Backend | Node.js + Express 5 + TypeScript + Socket.IO |
| Database | PostgreSQL 16 (via Docker) |
| Cache | Redis 7 (via Docker) |
| Auth | Firebase Auth |
| Jobs | BullMQ (Redis-backed) |
| Dev Proxy | Vite dev server proxies `/api` to backend:5000 |

---

## Directory Layout

```
undercity-dev/
├── backend/          # API server (Express + TypeScript)
├── frontend/         # React SPA (Vite + TypeScript)
├── infra/            # Docker Compose for local services
├── scripts/          # dev-start.sh / dev-stop.sh
├── .husky/           # Git hooks (Husky v9)
├── .env              # Docker Compose env overrides
├── .gitignore        # Global gitignore
├── .npmrc            # npm config
├── .lintstagedrc.json
├── commitlint.config.js
├── LICENSE           # BSL-1.1
├── README.md         # Quick-start guide
├── package.json      # Root workspace scripts
├── package-lock.json
└── MANIFEST.md       # This file
```

---

## backend/

### Config Files

| File | Purpose |
|------|---------|
| `package.json` | Backend deps: Express, BullMQ, Knex, Socket.IO, Winston, Zod, Firebase Admin |
| `tsconfig.json` / `tsconfig.test.json` | TypeScript config (ES2022, strict, path aliases) |
| `vitest.config.ts` | Unit test config (90%+ coverage thresholds) |
| `vitest.integration.config.ts` | Integration test config (live DB + Redis) |
| `eslint.config.mjs` | ESLint flat config (strict TS rules) |
| `.env` | Local dev env vars (DB URL, Redis, Firebase, game settings) |
| `.env.example` | Documented env var reference |
| `.env.test` | Test env vars (separate test DB, admin UID) |
| `.node-pg-migraterc.json` | node-pg-migrate config (reads DATABASE_URL) |

### src/ Layout

```
src/
├── run.ts                   # Startup entrypoint
├── server.ts                # Boot: DB → Redis → Queues → HTTP → Game Tick
├── app.ts                   # Express app factory (all middleware + routes)
├── modules/                 # Feature-co-located code (one folder per game system)
│   ├── index.ts             # Route aggregator — app.ts imports from here
│   ├── crimes/              # Fully migrated: routes + controller + service + engine
│   │   ├── crimeRoutes.ts
│   │   ├── crimeController.ts
│   │   ├── crimeService.ts
│   │   ├── crimeEngine.ts
│   │   └── shadowPunish.ts
│   ├── auth/                # Auth + MFA routes
│   │   ├── index.ts
│   │   ├── authRoutes.ts
│   │   └── mfaRoutes.ts
│   ├── character/           # Stats, battle-stats, profile, referral routes
│   │   └── index.ts
│   ├── combat/              # PvP attacks
│   ├── inventory/
│   ├── market/
│   ├── bank/
│   ├── faction/             # Gangs, gang wars, linked gangs
│   ├── travel/
│   ├── properties/
│   ├── jobs/
│   ├── training/            # Gym
│   ├── payments/
│   ├── leaderboard/
│   ├── admin/               # Admin panel, game config, announcements
│   ├── messages/
│   ├── forum/
│   ├── casino/
│   ├── missions/
│   ├── newspaper/
│   ├── achievements/        # Challenges
│   ├── chat/                # Placeholder (handled via Socket.IO)
│   ├── drugs/               # Placeholder (not yet implemented)
│   ├── bounties/            # Placeholder (not yet implemented)
│   └── notifications/       # Placeholder (handled via WebSocket)
├── config/                  # Connection configs (DB, Redis, Firebase, Sentry, Socket, Payments, Tiers)
├── middleware/               # 15 middleware: auth, rate-limit, validation, security, idempotency, etc.
├── controllers/             # Deprecated — only crimeController.ts remains (migrated to modules/crimes/)
├── models/                  # DB query helpers (users, crimes)
├── routes/                  # Legacy flat routes — being migrated into modules/
│   ├── healthRoutes.ts      # Health check (still direct import)
│   ├── honeypotRoutes.ts    # Security catch-all
│   ├── gdprRoutes.ts        # Data privacy
│   ├── supportRoutes.ts     # Support tickets
│   └── calendarRoutes.ts    # In-game calendar
├── services/                # Core game services (shared infrastructure)
│   ├── attackService.ts     # PvP resolution
│   ├── bankService.ts       # Banking ops
│   ├── behaviorEngine.ts    # Anomaly detection
│   ├── casinoService.ts     # Game odds/payouts
│   ├── emailService.ts      # Email (Dev: Mailhog, via lazy Resend import)
│   ├── fingerprintEngine.ts # Browser fingerprint analysis
│   ├── gameTick.ts          # Energy/nerve regen
│   ├── gymService.ts        # Training calc
│   ├── paymentService.ts    # Payment intent + webhook verification
│   ├── referralService.ts   # Referral code system
│   ├── trustEngine.ts       # Trust scoring
│   ├── vpnDetection.ts      # VPN/proxy detection
│   ├── userCache.ts         # Redis-backed user cache
│   ├── shadowPunish.ts      # Deprecated — migrated to modules/crimes/
│   ├── crimeEngine.ts       # Deprecated — migrated to modules/crimes/
│   ├── crimeService.ts      # Deprecated — migrated to modules/crimes/
│   └── ... (15 more)
├── queues/                  # BullMQ queue defs, workers, scheduler
├── monitoring/              # Health check details, Prometheus metrics
├── utils/                   # Logger, errors, async handler, pagination, sanitize, alerts, etc.
├── types/                   # Express type augmentation
├── migrations/              # 32 DB migration files
├── scripts/                 # 10 utility scripts (seeds, debug, etc.)
├── security/                # Security infrastructure
└── __tests__/               # 57 unit tests + 5 integration tests
```

---

## frontend/

### Config Files

| File | Purpose |
|------|---------|
| `package.json` | Frontend deps: React 19, Vite 8, TanStack Query, Firebase client, Socket.IO client |
| `vite.config.ts` | Vite config: React plugin, path aliases, dev proxy `/api` → backend |
| `tsconfig.json` / `tsconfig.app.json` | TypeScript config (ES2020, strict, path aliases) |
| `vitest.config.ts` | Test config (jsdom, 80%+ coverage thresholds, excludes unimplemented services) |
| `eslint.config.js` | ESLint (React hooks, TS strict) |
| `.env.local` | Local Firebase config (public API keys) |
| `.env.example` | Documented env var reference |
| `index.html` | HTML entry (SEO meta, Open Graph, PWA manifest) |

### src/ Layout

```
src/
├── main.tsx              # Root render (QueryClient → Theme → AgeGate → App)
├── App.tsx               # 45 lazy-loaded routes + auth gating + layout
├── firebase.ts           # Firebase client init
├── assets/               # hero.png, hero.webp, logo.png
├── components/           # Reusable React components
│   ├── Shell.tsx         # Authenticated game layout (sidebar + header)
│   ├── Header.tsx        # Game navigation header
│   ├── AgeGate.tsx       # 18+ age verification
│   ├── CookieBanner.tsx  # GDPR cookie consent
│   ├── ErrorBoundary.tsx # React error boundary
│   ├── ProtectedRoute.tsx, AdminRoute.tsx  # Auth guards
│   ├── ThemeToggle.tsx   # Dark/light/grey theme
│   └── ui/               # Button, Modal, Toast, Skeleton, Icon, ConfirmModal, etc.
├── context/              # AuthContext (Firebase), ThemeContext
├── hooks/                # useAuth, useTheme, useSocket, useCountUp, useGameQueries
├── pages/                # 45 page components
│   ├── Landing.tsx       # Marketing page
│   ├── Login.tsx         # Login
│   ├── Register.tsx      # Registration (with Turnstile CAPTCHA)
│   ├── Onboarding.tsx    # New user wizard
│   ├── Home.tsx          # Player dashboard
│   ├── City.tsx          # Navigation hub
│   ├── Crimes.tsx        # Crime UI
│   ├── Gym.tsx           # Training
│   ├── Bank.tsx          # Banking
│   ├── BlackMarket.tsx   # Item shop
│   ├── Inventory.tsx     # Items
│   ├── Travel.tsx        # Travel
│   ├── Attack.tsx        # PvP
│   ├── Casino.tsx        # Gambling
│   ├── Gang.tsx          # Gangs
│   ├── Forum.tsx         # Forums
│   ├── Messages.tsx      # Player mail
│   ├── Admin.tsx         # Admin panel
│   └── ... (27 more)
├── services/             # 29 API client modules + analytics + fingerprint
├── styles/               # ~55 CSS files (one per page/component)
├── types/                # Shared TypeScript types
├── utils/                # ageVerification, cookieConsent, integrityCheck, etc.
└── test/                 # Vitest setup + tests
```

### Public Assets (`public/`)

| File | Purpose |
|------|---------|
| `favicon.svg` | SVG favicon |
| `icons.svg` | SVG sprite (80+ game icons) |
| `manifest.json` | PWA manifest |
| `robots.txt` | Disallow `/api`, `/admin`, `/onboarding` |
| `sitemap.xml` | SEO sitemap |
| `_redirects` | SPA redirect rule |
| `hero.png` / `hero.webp` | Landing page hero |
| `icons/icon-{192,512}.svg` | PWA icons |
| `legal-*.jpg` | 6 legal page hero images |
| `step*-*.jpg` | 5 onboarding step images |

---

## infra/

| File | Purpose |
|------|---------|
| `docker-compose.local.yml` | Local services: PostgreSQL 15, Redis 7, pgAdmin 4, Redis Commander, Mailhog |

---

## scripts/

| File | Purpose |
|------|---------|
| `dev-start.sh` | Start Docker → run migrations → start backend + frontend in tmux |
| `dev-stop.sh` | Kill tmux sessions (keeps Docker running for data) |

---

## Test Suite Status

| | Backend | Frontend |
|---|---|---|
| Test files | 57/57 passed | 13/13 passed |
| Individual tests | 984/984 passed | 147/147 passed |
| Statements | 91.51% (≥90%) | 90.76% (≥80%) |
| Branches | 79.93% (≥79%) | 81.69% (≥70%) |
| Functions | 92.15% (≥90%) | 100% (≥80%) |
| Lines | 93.44% (≥90%) | 97.29% (≥80%) |
| TypeScript | `tsc --noEmit` clean | `tsc --build --noEmit` clean |
| Lint | `eslint` clean | `eslint` clean |

---

## Package Notes

Packages installed as regular dependencies (not devDependencies) for localhost.

| Package | Location | Notes |
|---------|----------|-------|
| `@sentry/node` | `backend` | Installed for Sentry error tracking; `config/sentry.ts` uses dynamic require |
| `@sentry/react` | `frontend` | Installed for Sentry error tracking; dynamic `import()` in `main.tsx` + `ErrorBoundary.tsx` |
| `resend` | `backend` | Installed for transactional email; lazy `import()` in `emailService.ts` |
| `winston-daily-rotate-file` | `backend` | Installed for production log rotation; dynamic `require()` in `logger.ts` |
| `@fingerprintjs/fingerprintjs` | `frontend` | Installed for browser fingerprinting; dynamic `import()` in `fingerprint.ts` |
| `posthog-js` | `frontend` | In `devDependencies` — needed for module resolution; dynamic `import()` with try-catch |
| `@lemonsqueezy/lemonsqueezy.js` | — | Dead dep — never imported anywhere; removed |

### TypeScript 6.0 Migrations

- Added `ignoreDeprecations: "6.0"` to `backend/tsconfig.json` and `frontend/tsconfig.app.json` for deprecated `baseUrl` / `moduleResolution=node10`
- Fixed `fingerprint.ts`: proper type annotation for `fpPromise` and null guard for `agent`
- Fixed `modules/index.ts`: correct default-export re-export for `crimeRoutes`

---

## Quick Start

```bash
bash scripts/dev-start.sh
```

| Service | URL |
|---------|-----|
| Backend API | http://localhost:5000/api/v1/health |
| Frontend | http://localhost:5173 |
| pgAdmin | http://localhost:5050 |
| Redis Commander | http://localhost:8081 |
| Mailhog (email) | http://localhost:8025 |

### Run tests

```bash
cd backend && npx vitest run
cd frontend && npx vitest run
```

### Run tests with coverage

```bash
cd backend && npx vitest run --coverage
cd frontend && npx vitest run --coverage
```
