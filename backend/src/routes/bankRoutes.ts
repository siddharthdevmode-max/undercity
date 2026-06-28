/**
 * bankRoutes.ts
 *
 * GET  /bank/wallet                       → wallet balance + tx history
 * POST /bank/transfer                     → wallet transfer (1% tax)
 *
 * GET  /bank/vault                        → vault deposits + rates
 * POST /bank/vault/deposit                → lock money in vault
 * POST /bank/vault/claim/:depositId       → claim matured vault deposit
 *
 * GET  /bank/city-vault                   → city vault account
 * POST /bank/city-vault/deposit           → deposit to city vault
 * POST /bank/city-vault/withdraw          → withdraw from city vault (0.75% fee)
 *
 * GET  /bank/overseas                     → all overseas banks + accounts + rates
 * POST /bank/overseas/:bankId/deposit     → lock in overseas bank
 * POST /bank/overseas/:bankId/claim/:id   → claim matured overseas deposit
 */

import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { checkBanStatus } from "../middleware/banCheck";
import { bankLimiter } from "../middleware/rateLimiter";
import { noCache } from "../middleware/cacheHeaders";
import { idempotencyCheck } from "../middleware/idempotency";
import { asyncHandler } from "../utils/asyncHandler";
import { validate } from "../middleware/validate";
import { pool } from "../config/database";
import { NotFoundError } from "../utils/errors";
import { getPagination, buildPaginatedResponse } from "../utils/pagination";
import { z } from "zod";

import {
  getWalletBalance,
  getWalletHistory,
  transferCash,
  vaultGetInfo,
  vaultDeposit,
  vaultClaim,
  cityVaultGetAccount,
  cityVaultDeposit,
  cityVaultWithdraw,
  overseasGetInfo,
  overseasDeposit,
  overseasClaim,
  VAULT_LOCK_WEEKS,
  type VaultLockWeeks,
  getGlobalRateInfo,
  hasVisitedRegion,
} from "../services/bankService";

const router = Router();
router.use(noCache);

// ── Public route (no auth required) ──────────────────────────
router.get(
  "/global-stats",
  bankLimiter,
  asyncHandler(async (_req, res) => {
    const stats = await getGlobalRateInfo();
    res.json(stats);
  }),
);

// ── All routes below require authentication ───────────────────
router.use(verifyFirebaseToken, checkBanStatus);

// ─── Helper ──────────────────────────────────────────────────
async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

// ─── Schemas ─────────────────────────────────────────────────
const transferSchema = z.object({
  body: z.object({
    username: z.string().min(3).max(20),
    amount: z.coerce.number().int().min(1).max(1_000_000_000),
  }),
});

const vaultDepositSchema = z.object({
  body: z.object({
    amount: z.coerce.number().int().min(1).max(3_000_000_000),
    lockWeeks: z.coerce
      .number()
      .refine((v): v is VaultLockWeeks => (VAULT_LOCK_WEEKS as readonly number[]).includes(v), {
        message: "lockWeeks must be 1, 2, 4, 8, 16, or 32",
      }),
  }),
});

const cityVaultSchema = z.object({
  body: z.object({
    amount: z.coerce.number().int().min(1).max(10_000_000_000),
  }),
});

const overseasDepositSchema = z.object({
  body: z.object({
    amount: z.coerce.number().int().min(1),
    lockWeeks: z.coerce
      .number()
      .refine((v): v is VaultLockWeeks => (VAULT_LOCK_WEEKS as readonly number[]).includes(v), {
        message: "lockWeeks must be 1, 2, 4, 8, 16, or 32",
      }),
  }),
});

// ─────────────────────────────────────────────────────────────
// WALLET
// ─────────────────────────────────────────────────────────────

router.get(
  "/wallet",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { limit, offset, page } = getPagination(req);
    const [balance, history] = await Promise.all([
      getWalletBalance(userId),
      getWalletHistory(userId, limit, offset),
    ]);
    res.json({
      wallet: balance,
      history: buildPaginatedResponse(history.transactions, history.total, { page, limit, offset }),
    });
  }),
);

router.post(
  "/transfer",
  bankLimiter,
  validate(transferSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { username, amount } = req.body as { username: string; amount: number };
    const result = await transferCash(userId, username, amount);
    res.json({ message: "Transfer complete", ...result });
  }),
);

// ─────────────────────────────────────────────────────────────
// BANK 1 — THE VAULT
// ─────────────────────────────────────────────────────────────

router.get(
  "/vault",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const info = await vaultGetInfo(userId);
    res.json(info);
  }),
);

router.post(
  "/vault/deposit",
  bankLimiter,
  validate(vaultDepositSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { amount, lockWeeks } = req.body as { amount: number; lockWeeks: VaultLockWeeks };
    const result = await vaultDeposit(userId, amount, lockWeeks);
    res.status(201).json(result);
  }),
);

router.post(
  "/vault/claim/:depositId",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const depositId = parseInt(req.params["depositId"]!, 10);
    if (isNaN(depositId)) throw new NotFoundError("Deposit");
    const result = await vaultClaim(userId, depositId);
    res.json(result);
  }),
);

// ─────────────────────────────────────────────────────────────
// BANK 2 — CITY VAULT
// ─────────────────────────────────────────────────────────────

router.get(
  "/city-vault",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const info = await cityVaultGetAccount(userId);
    res.json(info);
  }),
);

router.post(
  "/city-vault/deposit",
  bankLimiter,
  validate(cityVaultSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { amount } = req.body as { amount: number };
    const result = await cityVaultDeposit(userId, amount);
    res.json(result);
  }),
);

router.post(
  "/city-vault/withdraw",
  bankLimiter,
  validate(cityVaultSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { amount } = req.body as { amount: number };
    const result = await cityVaultWithdraw(userId, amount);
    res.json(result);
  }),
);

// ─────────────────────────────────────────────────────────────
// BANKS 3-6 — OVERSEAS
// ─────────────────────────────────────────────────────────────

router.get(
  "/overseas",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const info = await overseasGetInfo(userId);
    res.json(info);
  }),
);

router.post(
  "/overseas/:bankId/deposit",
  bankLimiter,
  validate(overseasDepositSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const bankId = parseInt(req.params["bankId"]!, 10);
    if (isNaN(bankId)) throw new NotFoundError("Bank");
    const { amount, lockWeeks } = req.body as { amount: number; lockWeeks: VaultLockWeeks };

    // Check if user has traveled to this bank's region
    const visited = await hasVisitedRegion(userId, bankId);
    if (!visited) {
      res.status(403).json({
        error: "You must travel to a city in this region before using this overseas bank.",
        code: "REGION_NOT_VISITED",
      });
      return;
    }

    const result = await overseasDeposit(userId, bankId, amount, lockWeeks);
    res.status(201).json(result);
  }),
);

router.post(
  "/overseas/:bankId/claim/:depositId",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const bankId = parseInt(req.params["bankId"]!, 10);
    const depositId = parseInt(req.params["depositId"]!, 10);
    if (isNaN(bankId) || isNaN(depositId)) throw new NotFoundError("Deposit");
    const result = await overseasClaim(userId, bankId, depositId);
    res.json(result);
  }),
);

export default router;
