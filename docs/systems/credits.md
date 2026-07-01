# Undercity — Credits System

**Status:** 12-step verified
**Last updated:** 2026-07-01

---

## What Credits Are

Universal premium currency earned through gameplay. Cannot be bought directly.

### Earning

- Crime specials (one-time)
- Gang wars (participation)
- Gang crimes (participation)
- Missions
- Black Card purchase (+100 per pack)
- Golden Card purchase (+500 per pack)

### Spending (costs from credit_costs table)

- Energy refill: 25 credits (once/day)
- Nerve refill: 25 credits (once/day)
- Casino refill: 25 credits (once/day)
- Expand friends: 20 credits
- Expand enemies: 20 credits
- Expand targets: 20 credits

### Routes (/api/v1/credits)

- GET / — balance + costs + slots
- GET /history — transaction log
- POST /spend — spend on action
