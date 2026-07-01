# Undercity — Bank System

**Status:** Verifying via 12-step workflow
**Last updated:** 2026-07-01

---

## What This System Does

Manages all financial operations: wallet balance, transfers, vault deposits, city vault storage, and overseas banking.

---

## Routes

| Method | Path                                | Auth | Purpose                            |
| :----- | :---------------------------------- | :--- | :--------------------------------- |
| GET    | /api/v1/bank/wallet                 | Yes  | Balance + transaction history      |
| POST   | /api/v1/bank/transfer               | Yes  | Transfer dollars to another player |
| GET    | /api/v1/bank/vault                  | Yes  | Vault deposits + rate table        |
| POST   | /api/v1/bank/vault/deposit          | Yes  | Lock money in vault                |
| POST   | /api/v1/bank/vault/claim/:id        | Yes  | Claim matured deposit              |
| GET    | /api/v1/bank/city-vault             | Yes  | City vault balance                 |
| POST   | /api/v1/bank/city-vault/deposit     | Yes  | Store in city vault                |
| POST   | /api/v1/bank/city-vault/withdraw    | Yes  | Withdraw (0.75% fee)               |
| GET    | /api/v1/bank/overseas               | Yes  | All 4 overseas banks               |
| POST   | /api/v1/bank/overseas/:id/deposit   | Yes  | Lock in overseas bank              |
| POST   | /api/v1/bank/overseas/:id/claim/:id | Yes  | Claim overseas deposit             |
| GET    | /api/v1/bank/global-stats           | No   | Public economy transparency        |

---

## Files

| File                                | Lines | Purpose        |
| :---------------------------------- | :---- | :------------- |
| backend/src/routes/bankRoutes.ts    | 280   | Route handlers |
| backend/src/services/bankService.ts | 1228  | All bank logic |
| frontend/src/pages/Bank.tsx         | -     | Bank UI        |
| frontend/src/services/bank.ts       | -     | API wrapper    |

---

## Banking Architecture

### Bank 1 — The Vault

- Interest-bearing locked deposits
- Cap: $3B per user
- Rates: 1% (1 week) to 6% (32 weeks) exponential
- Economic pressure: -5% per 1.5T globally locked, floor 50%
- Manual claim only (prevents mugging exploit)
- Maturity marked by game tick

### Bank 2 — City Vault

- Dead storage (zero interest)
- Cap: $10B per user
- Withdrawal fee: 0.75%
- Inflation sink (money disappears from economy)
- Cannot be looted

### Banks 3-6 — Overseas Banks

- 4 regional banks
- Rates: half of vault (0.5% to 3%)
- Cap: $1T per bank per user
- Economic pressure: -10% per 4.5T globally locked, floor 0%
- Travel lock: must visit region first
- Regions: North America (always open), Europe (London), Asia-Pacific (Tokyo/Bangkok), Africa-ME (Dubai)

### Wallet Transfers

- 1% tax (burned — not credited)
- Self-transfer blocked
- Deleted/banned recipient blocked
- All logged to bank_transactions

---

## Economic Pressure System

bank_global_stats table tracks:

- total_vault_locked
- total_city_vault_stored
- total_overseas_locked
- vault_rate_multiplier (1.0 to 0.5)
- overseas_rate_multiplier (1.0 to 0.0)

Recalculated on every deposit and claim.

---

## Game Tick Integration

- processVaultMaturities() — marks deposits claimable + sends notification
- processOverseasMaturities() — marks overseas deposits claimable + notification

---

## Money Safety Rules

- All money stored as BIGINT (no float precision loss)
- All mutations use withTransaction (atomic)
- Vault/city/overseas caps enforced with exact BigInt math
- Transfer tax burned correctly
- Global stats updated in same transaction

---

## Security

- verifyFirebaseToken on all routes
- checkBanStatus on all routes
- bankLimiter (30 req/min per user)
- noCache on all responses
- idempotencyCheck on all mutations
- validate (Zod) on all inputs

---

## Database Tables

- bank_transactions (wallet activity log)
- vault_deposits (vault locked amounts)
- city_vault_accounts (city vault balances)
- city_vault_transactions (city vault activity)
- overseas_banks (4 banks definition)
- overseas_deposits (overseas locked amounts)
- overseas_accounts (overseas user summaries)
- bank_global_stats (economy pressure tracker)

---

## Existing Tests

- bankService.test.ts (63 tests)

---

## Browser Verification

- Bank global stats endpoint verified (public, no auth)
- All bank routes return 401 without token (verified)
