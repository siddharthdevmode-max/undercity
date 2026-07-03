# Undercity Localhost Phase 0 Fix Plan

## Goal

Turn the current repo into a reliable localhost-first dev platform without rewriting the app.

## Priority 1 — Repo Hygiene

- Remove generated artifacts from version control:
  - backend/coverage/
  - frontend/coverage/
  - frontend/tsconfig.app.tsbuildinfo
  - backend/logs/ contents
  - backend/backups/ contents if they are machine-generated snapshots
- Add or tighten .gitignore for:
  - node_modules
  - coverage
  - dist
  - logs
  - \*.tsbuildinfo
  - .env
  - local credential files
  - backup dumps
- Keep docs and source; drop generated noise.

## Priority 2 — One True Local Start Path

- Standardize on one command:
  - npm run dev
  - or root script wrapping backend + frontend + docker compose
- scripts/dev-start.sh should:
  1. start infra
  2. verify infra health
  3. start backend
  4. start frontend
- scripts/dev-stop.sh should stop only local infra/services cleanly.

## Priority 3 — Config Contract

- Centralize env parsing/validation in backend.
- Fail fast if required env vars are missing.
- No silent fallback secrets.
- Create:
  - .env.example
  - backend/.env.example if needed
  - frontend/.env.example if needed

## Priority 4 — Backend Entrypoint Cleanup

Current tree suggests:

- app.ts
- server.ts
- run.ts

That usually means startup responsibility is split and likely fuzzy.

Target shape:

- app.ts = express app creation only
- server.ts = HTTP server creation only
- run.ts = boot orchestration only
  - config validation
  - DB connect
  - Redis connect
  - queue startup
  - metrics startup
  - server listen

## Priority 5 — Route/System Organization

Current structure is wide:

- routes/
- services/
- middleware/
- models/

That works, but it will sprawl.

Short-term fix:

- keep runtime behavior
- begin grouping by module logically in docs and imports

Suggested module map:

- auth
- profile
- crimes
- combat
- economy
- inventory
- social
- gangs
- world
- admin
- notifications

Do not rewrite all files yet.
Start by documenting ownership and adding index files/barrels per module.

## Priority 6 — Tests

Current backend tests are broad but mixed.

Split conceptually into:

- unit
- integration
- route/integration
- smoke

Keep existing files, but add test commands that reflect tiers clearly.

## Priority 7 — Localhost Docs

Need one dev truth file:

- docs/LOCALHOST.md or README section

It should answer only:

- required tools
- how to start
- what ports open
- how to seed/reset
- how to run tests
- how to inspect DB/Redis/queues
- how to stop

## Priority 8 — Security Hygiene Even for Localhost

Even if prod plan does not exist yet:

- do not commit real secrets
- do not commit service account credentials
- do not keep raw backups in git
- do not log sensitive values

These are localhost concerns too, not just prod concerns.

## Deliverable Sequence

1. inspect package scripts and compose
2. inspect app boot files
3. inspect env validation
4. patch .gitignore + scripts
5. patch boot flow
6. patch docs
7. patch test commands
