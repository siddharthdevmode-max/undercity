# UNDERCITY — Manual Browser Testing Checklist

## Run before every major release or phase completion

> **Last verified:** 2026-07-07
> **Browser:** Chrome (latest) + Firefox (latest)

---

## Pre-flight

- [ ] All 13 containers healthy (`docker ps`)
- [ ] Backend returns 200 (`curl localhost:5000/api/v1/health`)
- [ ] Frontend loads (`curl localhost:5173`)

---

## DevTools Console Check

Open Chrome DevTools → Console tab → Reload page

- [ ] Zero red errors on Landing page
- [ ] Zero red errors on Login page
- [ ] Zero red errors on Register page
- [ ] Zero red errors on Home page (after login)

**Known acceptable warnings:**

- `PostHog already initialized` — harmless
- `Cloudflare preload` — browser warning, not our code

---

## DevTools Network Check

Open Chrome DevTools → Network tab → Filter "Fetch/XHR"

- [ ] Zero failed (red) API calls on page load
- [ ] All API responses return proper JSON
- [ ] No unexpected 500 responses

---

## Public Pages (no login required)

Visit each URL and confirm it loads without white screen:

- [ ] `http://localhost:5173/` — Landing page
- [ ] `http://localhost:5173/login` — Login page
- [ ] `http://localhost:5173/register` — Register page
- [ ] `http://localhost:5173/about` — About page
- [ ] `http://localhost:5173/legal` — Legal page

---

## Auth Flow

- [ ] Register new account (if Firebase configured)
- [ ] Login with test account
- [ ] Logout works
- [ ] After logout, protected pages redirect to login

---

## Protected Pages (login required)

After logging in, visit each:

- [ ] `/home` — Home dashboard
- [ ] `/crimes` — Crimes page
- [ ] `/bank` — Bank page
- [ ] `/gym` — Gym page (shows stats)
- [ ] `/gym` → available gyms loads
- [ ] `/profile` — Profile page
- [ ] `/market` — Market page
- [ ] `/inventory` — Inventory page
- [ ] `/messages` — Messages page
- [ ] `/notifications` — Notifications page
- [ ] `/leaderboard` — Leaderboard page
- [ ] `/forum` — Forum page
- [ ] `/travel` — Travel page
- [ ] `/headhunt` — Headhunt board
- [ ] `/jail` — Jail page
- [ ] `/hospital` — Hospital page
- [ ] `/newspaper` — Newspaper page
- [ ] `/calendar` — Calendar page
- [ ] `/referral` — Referral page
- [ ] `/settings` — Settings page
- [ ] `/gang` — Gang page
- [ ] `/missions` — Missions page
- [ ] `/casino` — Casino page
- [ ] `/properties` — Properties page
- [ ] `/job` — Job page

---

## WebSocket Check

- [ ] Open DevTools → Network → WS tab
- [ ] WebSocket connection established (no repeated failures)
- [ ] If connection fails, check socket service config

---

## Mobile Responsiveness

- [ ] Toggle DevTools mobile mode (iPhone/Android)
- [ ] Landing page readable
- [ ] Login form usable
- [ ] Home dashboard usable

---

## Known Issues (document here)

| Page        | Issue                            | Priority | Phase Fix |
| ----------- | -------------------------------- | -------- | --------- |
| `/calendar` | calls old `/events` route        | Medium   | Phase 2   |
| `/referral` | may need API shape update        | Low      | Phase 2   |
| `/profile`  | may 404 (frontend route issue)   | Medium   | Phase 2   |
| WebSocket   | connection failures in dev proxy | Low      | Phase 2   |

---

_Last updated: 2026-07-07_
