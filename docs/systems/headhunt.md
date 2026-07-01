# Undercity — Headhunt + Relationship System

**Status:** 12-step verified
**Last updated:** 2026-07-01

---

## Headhunt System

Bounty mechanic. Players place headhunts on other players, claimed by hospitalising.

### Colours

- Red = normal (optionally anonymous)
- Green = friend (auto-anonymous)
- Blue = gang (auto-anonymous)
- Orange = enemy (auto-anonymous)
- Purple = target (auto-anonymous)
- Black = NPC

### Routes (/api/v1/headhunt)

- GET /board/public — public red board (no auth)
- GET /board/underworld — personal board
- GET /on-me — headhunts targeting you
- GET /my — your placed headhunts
- GET /stats/:username — profile stats (no auth)
- POST /place — place headhunt
- POST /reveal/:id — reveal anonymous placer

---

## Relationship System

Unified friend/enemy/target system.

### Types

- friend (one-directional, mutual badge if both add)
- enemy (one-directional, mutual badge if both add)
- target (stealth, no mutual, no notification)

### Routes (/api/v1/relationships)

- GET / — all relationships
- GET /:type — by type
- GET /mutual-circle — spouse shared friends
- POST /add — add relationship
- DELETE /:type/:targetId — remove

### Rules

- 10 slots per type (expandable via credits)
- No cooldown on add/remove
- friend/enemy conflict prevention
- Per-user DB limits (max_friends, max_enemies, max_targets)
