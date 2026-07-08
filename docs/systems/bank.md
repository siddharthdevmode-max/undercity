# Undercity — Bank System

**Status:** Complete ✅
**Last updated:** 2026-07-08

---

## Architecture

Two separate transaction tables:

- `wallet_transactions` — all wallet money movements (crimes, transfers, market, jobs, etc.)
- `bank_transactions` — bank vault operations only (vault deposits/claims, overseas deposits/claims)

---

## Banks

### Bank 1 — The Vault (always available)

- Interest: 1.00% → 6.00% (exponential, 1-32 weeks)
- Economic pressure: every 1.5T locked → -5% rate, floor 50%
- Cap: $3 billion per player
- Manual claim only

### Bank 2 — City Vault (always available)

- Zero interest (pure inflation sink)
- 0.5% withdrawal fee (burned)
- Cap: $10 billion per player

### Banks 3-6 — Overseas (travel-locked)

- Must be physically in city to deposit AND claim
- Cities: London (week 1), Bangkok (week 2), Amsterdam (week 3), Hong Kong (week 4)
- Interest: half of vault rates (0.50% → 3.00%)
- Economic pressure: every 4.5T → -10%, floor 0%
- Cap: $1 trillion per bank per player

---

## Wire Fee

- 0.5% on wallet transfers (type: 'wire_fee')
- Burned — not credited anywhere

---

## wallet_transactions types

transfer_in, transfer_out, wire_fee, crime_reward, crime_penalty,
attack_reward, attack_loss, market_sale, market_purchase, job_pay,
property_income, casino_win, casino_loss, headhunt_place, headhunt_claim,
referral_bonus, item_use, admin_adjust, upkeep, contract_pay,
credit_purchase, mission_reward
