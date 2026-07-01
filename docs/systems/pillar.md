# Undercity — The Pillar System

**Status:** Verifying via 12-step workflow
**Last updated:** 2026-07-01

**Note:** Internally called "church" in code and DB. Display name is "The Pillar" (culturally neutral). Full code rename deferred to future.

---

## What This System Does

The Pillar is Undercity's universal spiritual/mystical hub. Handles pledge (donations), prayer, marriage, divorce, blessings, charity, and gang gatherings.

---

## Routes (24 church + 11 ceremony = 35 total)

### The Pillar Routes (/api/v1/church)

| Method | Path                           | Auth | Purpose                   |
| :----- | :----------------------------- | :--- | :------------------------ |
| GET    | /church/status                 | Yes  | Full pillar state         |
| GET    | /church/rings                  | No   | Ring shop (6 tiers)       |
| GET    | /church/charity                | No   | Charity pool status       |
| GET    | /church/records                | No   | Marriage records (public) |
| GET    | /church/records/:id            | No   | Single record             |
| GET    | /church/honeymoon              | Yes  | Hawaii status             |
| POST   | /church/reveal-attacker        | Yes  | Pay to reveal attacker    |
| POST   | /church/tithe                  | Yes  | Setup pledge (weekly)     |
| DELETE | /church/tithe                  | Yes  | Cancel pledge             |
| POST   | /church/pray                   | Yes  | Gang bail prayer          |
| POST   | /church/charity/donate         | Yes  | Donate to charity pool    |
| POST   | /church/propose                | Yes  | Marriage proposal         |
| POST   | /church/proposal/:id/respond   | Yes  | Accept/reject/delay       |
| POST   | /church/ceremony/:id           | Yes  | Complete wedding          |
| POST   | /church/blessing/renew         | Yes  | Renew blessing            |
| POST   | /church/divorce                | Yes  | File for divorce          |
| POST   | /church/divorce/respond        | Yes  | Accept/reject divorce     |
| POST   | /church/settlement             | Yes  | Mutual settlement         |
| GET    | /church/sunday-mass            | Yes  | Gang gathering status     |
| POST   | /church/sunday-mass/attend     | Yes  | Attend gathering          |
| POST   | /church/sunday-mass/forgive    | Yes  | Forgive absence           |
| POST   | /church/sponsor-marriage       | Yes  | Veteran sponsor           |
| POST   | /church/solo-blessing/activate | Yes  | Widowed blessing          |
| POST   | /church/solo-blessing/renew    | Yes  | Renew solo                |

### Ceremony Routes (/api/v1/ceremony)

| Method | Path                          | Auth | Purpose          |
| :----- | :---------------------------- | :--- | :--------------- |
| POST   | /ceremony/invite-witness      | Yes  | Invite witness   |
| POST   | /ceremony/accept-invite       | Yes  | Accept invite    |
| POST   | /ceremony/decline-invite      | Yes  | Decline invite   |
| GET    | /ceremony/:id/witnesses       | Yes  | Witness list     |
| POST   | /ceremony/:id/ready           | Yes  | Signal ready     |
| POST   | /ceremony/:id/chat            | Yes  | Ceremony chat    |
| POST   | /ceremony/:id/trivia          | Yes  | Trivia game      |
| POST   | /ceremony/:id/coin            | Yes  | Coin flip        |
| POST   | /ceremony/:id/donate          | Yes  | Witness donation |
| POST   | /ceremony/:id/start-reception | Yes  | Start reception  |
| GET    | /ceremony/:id/album           | Yes  | Marriage album   |

---

## Naming Changes (locked)

| Old Name    | New Name       | Status                                  |
| :---------- | :------------- | :-------------------------------------- |
| Church      | The Pillar     | Display-only (code stays "church")      |
| Tithe       | Pledge         | Display-only (code stays "tithe")       |
| Sunday Mass | Gang Gathering | Display-only (code stays "sunday_mass") |
| Confession  | REMOVED        | Not in game                             |

---

## Files

| File                                    | Lines | Purpose          |
| :-------------------------------------- | :---- | :--------------- |
| backend/src/routes/churchRoutes.ts      | 471   | Route handlers   |
| backend/src/routes/ceremonyRoutes.ts    | 202   | Ceremony routes  |
| backend/src/services/churchService.ts   | 2498  | All pillar logic |
| backend/src/services/ceremonyService.ts | 680   | Ceremony flow    |

---

## Game Tick Integration

- processTithes() — weekly pledge deductions
- processExpiredDivorceProposals() — auto-process after 24h
- processAnniversaries() — anniversary celebrations

---

## Database Tables

- ring_types (6 rings)
- marriage_proposals
- marriages
- divorce_cooldowns
- church_attack_reveals
- church_tithes (pledges)
- church_jail_prayers
- church_charity_pool
- church_charity_donations
- church_absolutions
- wedding_witnesses
- marriage_albums
- gang_sunday_mass
- gang_weekly_buffs
- marriage_settlements
- proposal_rejection_cooldowns
