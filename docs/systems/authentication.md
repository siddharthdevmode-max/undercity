# Undercity — Authentication System

**Status:** Verifying via 12-step workflow
**Last updated:** 2026-07-01

---

## What This System Does

Handles user registration, login, logout, session management, and account deletion.

---

## Routes

| Method | Path                              | Auth     | Purpose                              |
| :----- | :-------------------------------- | :------- | :----------------------------------- |
| POST   | /api/v1/auth/sync                 | Firebase | Register new user or return existing |
| GET    | /api/v1/auth/me                   | Firebase | Get current user data                |
| POST   | /api/v1/auth/onboarding-complete  | Firebase | Mark onboarding done + bonus         |
| GET    | /api/v1/auth/check-username/:name | None     | Check username availability          |
| POST   | /api/v1/auth/logout               | Firebase | Revoke session + clear caches        |
| POST   | /api/v1/auth/resend-verification  | Firebase | Resend email verification            |
| DELETE | /api/v1/auth/account              | Firebase | GDPR self-deletion                   |

---

## Files

| File                                   | Purpose                         |
| :------------------------------------- | :------------------------------ |
| backend/src/routes/authRoutes.ts       | Route handlers (551 lines)      |
| backend/src/middleware/firebaseAuth.ts | Token verification (203 lines)  |
| backend/src/middleware/banCheck.ts     | Ban enforcement (178 lines)     |
| backend/src/services/userCache.ts      | Redis user cache (72 lines)     |
| backend/src/models/userModels.ts       | User type + helpers (181 lines) |
| backend/src/config/firebase.ts         | Firebase Admin setup            |
| backend/src/config/tiers.ts            | Tier configuration              |

---

## Registration Flow

1. User signs in with Google (or email+password) via Firebase client
2. Frontend gets Firebase ID token
3. Frontend calls POST /api/v1/auth/sync with username
4. Backend verifies token via Firebase Admin SDK
5. If user exists in DB: return user data
6. If new user:
   - Validate username (length, chars, profanity)
   - Generate referral code (8-char hex)
   - Insert user with defaults ($750, level 1, 30 nerve, 100 health, 100 energy)
   - Process referral if provided
   - Queue welcome email
   - Log registration in audit log
   - Return 201 with user data

---

## New User Defaults

| Field     | Value   |
| :-------- | :------ |
| money     | $750    |
| level     | 1       |
| credits   | 0       |
| nerve     | 30/30   |
| health    | 100/100 |
| energy    | 100/100 |
| happiness | 100     |

---

## Onboarding Bonus

| Condition       | Bonus            |
| :-------------- | :--------------- |
| Base            | $250             |
| Referred player | +$500 extra      |
| Referrer reward | $250 to referrer |

---

## Security

- Firebase token verified on every protected request
- Email verification enforced (except /sync, /logout, /resend-verification)
- IP logged to auth_access_log (1-hour Redis cooldown)
- New IP alerts in production
- last_seen_at updated (5-min Redis cooldown)
- Hard ban: 403 immediate block
- Soft ban: 403 with expiry
- Shadow ban: silent flag on request
- Trust score attached to every request
- Brute force: 10 fails in 15 min = 1 hour lockout
- IP blacklist via Redis

---

## Rate Limits

| Endpoint             | Limit           |
| :------------------- | :-------------- |
| /sync                | 10 req / 15 min |
| /me                  | 60 req / 1 min  |
| /check-username      | 20 req / 1 min  |
| /logout              | 10 req / 1 min  |
| /resend-verification | 3 req / 1 hour  |
| DELETE /account      | 3 req / 1 hour  |

---

## Account Deletion (GDPR)

1. Confirm phrase required: "DELETE MY ACCOUNT"
2. User soft-deleted (deleted_at set)
3. Email + username anonymized
4. Hard banned (cannot re-register with same Firebase UID)
5. Firebase session revoked
6. All caches cleared (ban, role, user)
7. Audit log entry
8. Ban notice email queued

---

## Database Tables

- users (main user table)
- auth_access_log (IP tracking)
- referrals (referral records)
- admin_audit_log (registration + deletion logs)

---

## Frontend Pages

| Page       | URL         | Purpose                     |
| :--------- | :---------- | :-------------------------- |
| Login      | /login      | Sign in form                |
| Register   | /register   | Registration + Google OAuth |
| Onboarding | /onboarding | 5-step new user flow        |
| Settings   | /settings   | Account management          |

---

## Existing Tests

- banCheck.test.ts
- userCache.test.ts
- userModels.test.ts

---

## Browser Verification

- Google OAuth end-to-end verified (2 real users created)
- Username availability check works
- Token verification works with real Firebase project
