/**
 * bankService.ts
 *
 * Bank 1 — The Vault
 *   Exponential interest: 1% → 6% over 1–32 weeks
 *   Economic pressure: high global vault deposits reduce rate multiplier
 *   Manual claim only — money never auto-pays to prevent mugging exploitation
 *
 * Bank 2 — City Vault
 *   Dead storage — zero interest, 0.75% withdrawal fee
 *   Removes money from economy (inflation sink)
 *
 * Banks 3–6 — Overseas Banks
 *   Interest = exactly half of vault rates (0.5% → 3%)
 *   No withdrawal fee — claim manually after maturity
 *   Economic pressure: every 1T locked globally reduces overseas rates
 *
 * Wallet transfers: 0.5% wire fee (burned), logged to wallet_transactions
 */

import { PoolClient } from "pg";
import { pool, withTransaction } from "../config/database";
import {
  ValidationError,
  NotFoundError,
  InsufficientFundsError,
  ForbiddenError,
} from "../utils/errors";
import { logger } from "../utils/logger";
import { Notifications as _Notifications } from "./notificationService";

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const TRANSFER_TAX_PCT = 0.5; // Wire fee
const VAULT_CAP = 3_000_000_000n;
const CITY_VAULT_CAP = 10_000_000_000n;
const CITY_VAULT_WITHDRAW_FEE = 0.005; // 0.5%
const OVERSEAS_CAP = 1_000_000_000_000n;

// Economic pressure thresholds
// Every VAULT_PRESSURE_STEP locked in vault → multiplier drops by VAULT_PRESSURE_DROP
const VAULT_PRESSURE_STEP = 1_500_000_000_000n; // 1.5T per step
const VAULT_PRESSURE_DROP = 0.05; // -5% per step
const VAULT_PRESSURE_FLOOR = 0.5; // minimum 50% of base rate

// Overseas: every 1T locked globally → rate multiplier drops
const OVERSEAS_PRESSURE_STEP = 4_500_000_000_000n; // 4.5T per step (3:1 ratio with vault)
const OVERSEAS_PRESSURE_DROP = 0.1; // -10% per step
const OVERSEAS_PRESSURE_FLOOR = 0.0; // can reach 0%

// ─────────────────────────────────────────────────────────────
// INTEREST RATE TABLES
// Exponential curve: f(w) = 0.01 * (6)^(log2(w)/log2(32))
// ─────────────────────────────────────────────────────────────

export const VAULT_LOCK_WEEKS = [1, 2, 4, 8, 16, 32] as const;
export type VaultLockWeeks = (typeof VAULT_LOCK_WEEKS)[number];

/** Base vault rates (before economic pressure multiplier) */
export const VAULT_BASE_RATES: Record<VaultLockWeeks, number> = {
  1: 0.01, // 1.00%
  2: 0.0126, // 1.26%
  4: 0.0159, // 1.59%
  8: 0.02, // 2.00%
  16: 0.0317, // 3.17%
  32: 0.06, // 6.00%
} as const;

/** Overseas rates = exactly half of vault base rates */
export const OVERSEAS_BASE_RATES: Record<VaultLockWeeks, number> = {
  1: 0.005, // 0.50%
  2: 0.0063, // 0.63%
  4: 0.008, // 0.80%
  8: 0.01, // 1.00%
  16: 0.0159, // 1.59%
  32: 0.03, // 3.00%
} as const;

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type BankTxType =
  | "deposit"
  | "withdraw"
  | "transfer_in"
  | "transfer_out"
  | "crime_reward"
  | "crime_penalty"
  | "market_sale"
  | "market_purchase"
  | "referral_bonus"
  | "admin_adjust"
  | "item_use"
  | "wire_fee";

export interface RateInfo {
  weeks: number;
  rate: number;
  rate_pct: string;
  label: string;
}

// ─────────────────────────────────────────────────────────────
// INTERNAL HELPERS
// ─────────────────────────────────────────────────────────────

async function getUser(
  client: PoolClient,
  userId: number,
): Promise<{ id: number; username: string; money: bigint; credits: number }> {
  const r = await client.query<{
    id: number;
    username: string;
    money: string;
    credits: number;
  }>(
    `SELECT id, username, money::text, credits
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return { ...r.rows[0], money: BigInt(r.rows[0].money) };
}

async function logWalletTx(
  client: PoolClient,
  userId: number,
  type: BankTxType,
  amount: bigint,
  before: bigint,
  after: bigint,
  desc?: string,
  refType?: string,
  refId?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO wallet_transactions
       (user_id, type, amount, balance_before, balance_after,
        reference_type, reference_id, description)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      userId,
      type,
      amount.toString(),
      before.toString(),
      after.toString(),
      refType ?? null,
      refId ?? null,
      desc ?? null,
    ],
  );
}

async function getGlobalStats(client: PoolClient): Promise<{
  total_vault_locked: bigint;
  total_overseas_locked: bigint;
  vault_rate_multiplier: number;
  overseas_rate_multiplier: number;
}> {
  const r = await client.query<{
    total_vault_locked: string;
    total_overseas_locked: string;
    vault_rate_multiplier: string;
    overseas_rate_multiplier: string;
  }>(`SELECT total_vault_locked::text,
             total_overseas_locked::text,
             vault_rate_multiplier,
             overseas_rate_multiplier
      FROM bank_global_stats WHERE id = 1`);
  const row = r.rows[0]!;
  return {
    total_vault_locked: BigInt(row.total_vault_locked),
    total_overseas_locked: BigInt(row.total_overseas_locked),
    vault_rate_multiplier: parseFloat(row.vault_rate_multiplier),
    overseas_rate_multiplier: parseFloat(row.overseas_rate_multiplier),
  };
}

async function recalculateGlobalRates(client: PoolClient): Promise<void> {
  const stats = await getGlobalStats(client);

  // Vault pressure
  const vaultSteps = Number(stats.total_vault_locked / VAULT_PRESSURE_STEP);
  const vaultMultiplier = Math.max(VAULT_PRESSURE_FLOOR, 1.0 - vaultSteps * VAULT_PRESSURE_DROP);

  // Overseas pressure
  const overseasSteps = Number(stats.total_overseas_locked / OVERSEAS_PRESSURE_STEP);
  const overseasMultiplier = Math.max(
    OVERSEAS_PRESSURE_FLOOR,
    1.0 - overseasSteps * OVERSEAS_PRESSURE_DROP,
  );

  await client.query(
    `UPDATE bank_global_stats
     SET vault_rate_multiplier    = $1,
         overseas_rate_multiplier = $2,
         last_calculated_at       = NOW(),
         updated_at               = NOW()
     WHERE id = 1`,
    [vaultMultiplier, overseasMultiplier],
  );
}

function buildRateTable(baseRates: Record<VaultLockWeeks, number>, multiplier: number): RateInfo[] {
  return VAULT_LOCK_WEEKS.map((weeks) => {
    const rate = baseRates[weeks] * multiplier;
    const rate_pct = `${(rate * 100).toFixed(2)}%`;
    const label = weeks === 1 ? "1 Week" : `${weeks} Weeks`;
    return { weeks, rate, rate_pct, label };
  });
}

async function getOrCreateCityVault(
  client: PoolClient,
  userId: number,
): Promise<{
  id: number;
  balance: bigint;
  balance_cap: bigint;
  total_deposited: bigint;
  total_withdrawn: bigint;
  total_fees_paid: bigint;
}> {
  await client.query(
    `INSERT INTO city_vault_accounts (user_id)
     VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  const r = await client.query<{
    id: number;
    balance: string;
    balance_cap: string;
    total_deposited: string;
    total_withdrawn: string;
    total_fees_paid: string;
  }>(
    `SELECT id, balance::text, balance_cap::text,
            total_deposited::text, total_withdrawn::text, total_fees_paid::text
     FROM city_vault_accounts WHERE user_id = $1`,
    [userId],
  );
  const row = r.rows[0]!;
  return {
    id: row.id,
    balance: BigInt(row.balance),
    balance_cap: BigInt(row.balance_cap),
    total_deposited: BigInt(row.total_deposited),
    total_withdrawn: BigInt(row.total_withdrawn),
    total_fees_paid: BigInt(row.total_fees_paid),
  };
}

// ─────────────────────────────────────────────────────────────
// WALLET
// ─────────────────────────────────────────────────────────────

export async function getWalletBalance(
  userId: number,
): Promise<{ money: string; credits: number }> {
  const r = await pool.query<{ money: string; credits: number }>(
    `SELECT money::text AS money, credits
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0];
}

export async function getWalletHistory(
  userId: number,
  limit: number,
  offset: number,
): Promise<{ transactions: unknown[]; total: number }> {
  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM wallet_transactions WHERE user_id = $1`,
      [userId],
    ),
    pool.query(
      `SELECT id, user_id, type,
              amount::text, balance_before::text, balance_after::text,
              reference_type, reference_id, description, created_at
       FROM wallet_transactions WHERE user_id = $1
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    ),
  ]);
  return { transactions: rowsR.rows, total: countR.rows[0]?.total ?? 0 };
}

export async function transferCash(
  senderId: number,
  recipientUsername: string,
  amount: number,
): Promise<{
  sender: { money: string; credits: number };
  recipient: { username: string; money: string };
  taxPaid: number;
}> {
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const sender = await getUser(client, senderId);
    const amountBig = BigInt(amount);

    if (sender.money < amountBig) {
      throw new InsufficientFundsError(Number(sender.money), amount);
    }

    const recipR = await client.query<{
      id: number;
      username: string;
      money: string;
      credits: number;
    }>(
      `SELECT id, username, money::text, credits FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [recipientUsername],
    );
    if (!recipR.rows[0]) throw new NotFoundError("Recipient");
    const recip = recipR.rows[0];
    if (recip.id === senderId) throw new ValidationError("Cannot transfer to yourself");

    const tax = BigInt(Math.ceil((amount * TRANSFER_TAX_PCT) / 100));
    const netAmount = amountBig - tax;
    const recipBig = BigInt(recip.money);

    const senderAfterR = await client.query<{ money: string; credits: number }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money, credits`,
      [senderId, amountBig.toString()],
    );
    const senderAfter = BigInt(senderAfterR.rows[0]!.money);

    await client.query(`UPDATE users SET money = money + $2, updated_at = NOW() WHERE id = $1`, [
      recip.id,
      netAmount.toString(),
    ]);

    await logWalletTx(
      client,
      senderId,
      "transfer_out",
      amountBig,
      sender.money,
      senderAfter,
      `Transferred to ${recip.username}`,
      "user",
      String(recip.id),
    );
    await logWalletTx(
      client,
      recip.id,
      "transfer_in",
      netAmount,
      recipBig,
      recipBig + netAmount,
      `Received from ${sender.username}`,
      "user",
      String(senderId),
    );
    if (tax > 0n) {
      await logWalletTx(
        client,
        senderId,
        "wire_fee",
        tax,
        senderAfter,
        senderAfter,
        `Wire fee (${TRANSFER_TAX_PCT}%)`,
      );
    }

    return {
      sender: { money: senderAfter.toString(), credits: senderAfterR.rows[0]!.credits },
      recipient: { username: recip.username, money: (recipBig + netAmount).toString() },
      taxPaid: Number(tax),
    };
  });
}

/** Used by crime, market, and other systems to modify wallet money */
export async function applyMoneyChange(
  userId: number,
  delta: number,
  type: BankTxType,
  opts?: { referenceType?: string; referenceId?: string; description?: string },
): Promise<{ money: string; credits: number }> {
  return withTransaction(async (client) => {
    const user = await getUser(client, userId);
    const before = user.money;
    const r = await client.query<{ money: string; credits: number }>(
      `UPDATE users SET money = GREATEST(money + $2, 0), updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING money::text AS money, credits`,
      [userId, BigInt(delta).toString()],
    );
    const after = BigInt(r.rows[0]!.money);
    const absDelta = delta < 0 ? -BigInt(delta) : BigInt(delta);
    await logWalletTx(
      client,
      userId,
      type,
      absDelta,
      before,
      after,
      opts?.description,
      opts?.referenceType,
      opts?.referenceId,
    );
    return r.rows[0]!;
  });
}

// ─────────────────────────────────────────────────────────────
// BANK 1 — THE VAULT
// ─────────────────────────────────────────────────────────────

export async function vaultGetInfo(userId: number): Promise<{
  deposits: unknown[];
  rates: RateInfo[];
  caps: { max_balance: string };
}> {
  const [depositsR, statsR] = await Promise.all([
    pool.query(
      `SELECT id, amount::text, interest_rate, lock_weeks,
              payout_amount::text, deposited_at, matures_at, claimed_at, status
       FROM vault_deposits WHERE user_id = $1
       ORDER BY deposited_at DESC`,
      [userId],
    ),
    pool.query<{ vault_rate_multiplier: string }>(
      `SELECT vault_rate_multiplier FROM bank_global_stats WHERE id = 1`,
    ),
  ]);

  const multiplier = parseFloat(statsR.rows[0]?.vault_rate_multiplier ?? "1");
  const rates = buildRateTable(VAULT_BASE_RATES, multiplier);

  return {
    deposits: depositsR.rows,
    rates,
    caps: { max_balance: VAULT_CAP.toString() },
  };
}

export async function vaultDeposit(
  userId: number,
  amount: number,
  lockWeeks: VaultLockWeeks,
): Promise<{ deposit: unknown; walletMoney: string; message: string }> {
  if (!VAULT_LOCK_WEEKS.includes(lockWeeks)) {
    throw new ValidationError(`lockWeeks must be one of: ${VAULT_LOCK_WEEKS.join(", ")}`);
  }
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const user = await getUser(client, userId);
    const amountBig = BigInt(amount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    // Check vault cap
    const capR = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount),0)::text AS total
       FROM vault_deposits WHERE user_id = $1 AND status IN ('active','claimable')`,
      [userId],
    );
    const currentLocked = BigInt(capR.rows[0]!.total);
    if (currentLocked + amountBig > VAULT_CAP) {
      throw new ValidationError(
        `Vault cap is $${VAULT_CAP.toLocaleString()}. ` +
          `You have $${currentLocked.toLocaleString()} locked.`,
      );
    }

    // Get current rate with pressure multiplier
    const stats = await getGlobalStats(client);
    const baseRate = VAULT_BASE_RATES[lockWeeks];
    const rate = baseRate * stats.vault_rate_multiplier;
    const interest = BigInt(Math.floor(amount * rate));
    const payout = amountBig + interest;
    const maturesAt = new Date(Date.now() + lockWeeks * 7 * 24 * 60 * 60 * 1000);

    // Deduct from wallet
    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, amountBig.toString()],
    );

    // Create deposit
    const depR = await client.query(
      `INSERT INTO vault_deposits
         (user_id, amount, interest_rate, lock_weeks, payout_amount, matures_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [userId, amountBig.toString(), rate, lockWeeks, payout.toString(), maturesAt],
    );

    // Update global stats
    await client.query(
      `UPDATE bank_global_stats
       SET total_vault_locked = total_vault_locked + $1, updated_at = NOW()
       WHERE id = 1`,
      [amountBig.toString()],
    );
    await recalculateGlobalRates(client);

    logger.info("[Bank:Vault] Deposit created", {
      userId,
      amount,
      lockWeeks,
      rate,
      maturesAt,
      payout: payout.toString(),
    });

    return {
      deposit: depR.rows[0],
      walletMoney: walletR.rows[0]!.money,
      message: `Locked $${amount.toLocaleString()} for ${lockWeeks}w at ${(rate * 100).toFixed(2)}%. Matures ${maturesAt.toDateString()}.`,
    };
  });
}

export async function vaultClaim(
  userId: number,
  depositId: number,
): Promise<{ payout: string; walletMoney: string; message: string }> {
  return withTransaction(async (client) => {
    const depR = await client.query<{
      id: number;
      user_id: number;
      amount: string;
      payout_amount: string;
      matures_at: string;
      status: string;
    }>(
      `SELECT id, user_id, amount::text, payout_amount::text, matures_at, status
       FROM vault_deposits WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [depositId, userId],
    );

    if (!depR.rows[0]) throw new NotFoundError("Deposit");
    const dep = depR.rows[0];

    if (dep.status === "claimed") {
      throw new ValidationError("This deposit has already been claimed");
    }
    if (dep.status === "cancelled") {
      throw new ValidationError("This deposit was cancelled");
    }
    if (new Date(dep.matures_at) > new Date()) {
      const remaining = Math.ceil((new Date(dep.matures_at).getTime() - Date.now()) / 3600000);
      throw new ValidationError(`Not yet matured. ${remaining}h remaining.`);
    }

    const payout = BigInt(dep.payout_amount);
    const amount = BigInt(dep.amount);

    // Pay to wallet
    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money + $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, payout.toString()],
    );

    // Mark claimed
    await client.query(
      `UPDATE vault_deposits
       SET status = 'claimed', claimed_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [depositId],
    );

    // Update global stats
    await client.query(
      `UPDATE bank_global_stats
       SET total_vault_locked = GREATEST(total_vault_locked - $1, 0),
           updated_at = NOW()
       WHERE id = 1`,
      [amount.toString()],
    );
    await recalculateGlobalRates(client);

    logger.info("[Bank:Vault] Claimed", { userId, depositId, payout: payout.toString() });

    return {
      payout: payout.toString(),
      walletMoney: walletR.rows[0]!.money,
      message: `Claimed $${payout.toLocaleString()}! Funds added to wallet.`,
    };
  });
}

/** Called by game tick: mark matured deposits as claimable */
export async function processVaultMaturities(): Promise<{ updated: number }> {
  const r = await pool.query(
    `UPDATE vault_deposits SET status = 'claimable', updated_at = NOW()
     WHERE status = 'active' AND matures_at <= NOW()
     RETURNING id`,
  );
  const updated = r.rowCount ?? 0;
  if (updated > 0) {
    logger.info("[Bank:Vault] Marked claimable", { count: updated });

    // Send maturity notifications
    for (const row of r.rows) {
      const depId = (row as { id: number }).id;
      void notifyVaultMatured(depId).catch(() => {});
    }
  }
  return { updated };
}

async function notifyVaultMatured(depositId: number): Promise<void> {
  try {
    const r = await pool.query<{ user_id: number; payout_amount: string }>(
      `SELECT user_id, payout_amount::text FROM vault_deposits WHERE id = $1`,
      [depositId],
    );
    if (!r.rows[0]) return;

    await pool
      .query(
        `INSERT INTO notifications (user_id, type, title, message, link)
       VALUES ($1, 'vault_matured', $2, $3, '/bank')`,
        [
          r.rows[0].user_id,
          "\u{1F4B0} Vault Deposit Matured",
          `Your vault deposit is ready to claim!`,
        ],
      )
      .catch(() => {});
  } catch (err) {
    logger.debug("[Bank:Vault] Notification failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ─────────────────────────────────────────────────────────────
// BANK 2 — CITY VAULT (dead storage)
// ─────────────────────────────────────────────────────────────

export async function cityVaultGetAccount(userId: number): Promise<{
  account: unknown;
}> {
  const client = await pool.connect();
  try {
    const acc = await getOrCreateCityVault(client, userId);
    return {
      account: {
        id: acc.id,
        balance: acc.balance.toString(),
        balance_cap: acc.balance_cap.toString(),
        total_deposited: acc.total_deposited.toString(),
        total_withdrawn: acc.total_withdrawn.toString(),
        total_fees_paid: acc.total_fees_paid.toString(),
      },
    };
  } finally {
    client.release();
  }
}

export async function cityVaultDeposit(
  userId: number,
  amount: number,
): Promise<{ balance: string; walletMoney: string; message: string }> {
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const user = await getUser(client, userId);
    const amountBig = BigInt(amount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    const acc = await getOrCreateCityVault(client, userId);
    if (acc.balance + amountBig > CITY_VAULT_CAP) {
      throw new ValidationError(
        `City Vault cap is $${CITY_VAULT_CAP.toLocaleString()}. ` +
          `You have $${acc.balance.toLocaleString()} stored.`,
      );
    }

    // Deduct wallet
    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, amountBig.toString()],
    );

    // Credit city vault
    const before = acc.balance;
    const after = before + amountBig;
    await client.query(
      `UPDATE city_vault_accounts
       SET balance = balance + $2, total_deposited = total_deposited + $2, updated_at = NOW()
       WHERE user_id = $1`,
      [userId, amountBig.toString()],
    );

    // Log
    await client.query(
      `INSERT INTO city_vault_transactions
         (user_id, type, amount, balance_before, balance_after, description)
       VALUES ($1,'deposit',$2,$3,$4,$5)`,
      [
        userId,
        amountBig.toString(),
        before.toString(),
        after.toString(),
        `Stored $${amount.toLocaleString()} in City Vault`,
      ],
    );

    // Update global economy sink tracking
    await client.query(
      `UPDATE bank_global_stats
       SET total_city_vault_stored = total_city_vault_stored + $1, updated_at = NOW()
       WHERE id = 1`,
      [amountBig.toString()],
    );

    return {
      balance: after.toString(),
      walletMoney: walletR.rows[0]!.money,
      message: `Stored $${amount.toLocaleString()} in City Vault.`,
    };
  });
}

export async function cityVaultWithdraw(
  userId: number,
  amount: number,
): Promise<{ balance: string; walletMoney: string; feePaid: string; message: string }> {
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const acc = await getOrCreateCityVault(client, userId);
    const amountBig = BigInt(amount);

    if (acc.balance < amountBig) {
      throw new ValidationError(
        `Insufficient City Vault balance. You have $${acc.balance.toLocaleString()}.`,
      );
    }

    const fee = BigInt(Math.ceil(amount * CITY_VAULT_WITHDRAW_FEE));
    const netPayout = amountBig - fee;

    const before = acc.balance;
    const after = before - amountBig;

    // Deduct city vault
    await client.query(
      `UPDATE city_vault_accounts
       SET balance         = balance - $2,
           total_withdrawn = total_withdrawn + $2,
           total_fees_paid = total_fees_paid + $3,
           updated_at      = NOW()
       WHERE user_id = $1`,
      [userId, amountBig.toString(), fee.toString()],
    );

    // Credit wallet (net after fee)
    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money + $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, netPayout.toString()],
    );

    // Log
    await client.query(
      `INSERT INTO city_vault_transactions
         (user_id, type, amount, fee_amount, balance_before, balance_after, description)
       VALUES ($1,'withdraw',$2,$3,$4,$5,$6)`,
      [
        userId,
        amountBig.toString(),
        fee.toString(),
        before.toString(),
        after.toString(),
        `Withdrew $${amount.toLocaleString()} (fee: $${fee.toLocaleString()})`,
      ],
    );

    await client.query(
      `UPDATE bank_global_stats
       SET total_city_vault_stored = GREATEST(total_city_vault_stored - $1, 0),
           updated_at = NOW()
       WHERE id = 1`,
      [amountBig.toString()],
    );

    return {
      balance: after.toString(),
      walletMoney: walletR.rows[0]!.money,
      feePaid: fee.toString(),
      message: `Withdrew $${amount.toLocaleString()} (0.75% fee: $${fee.toLocaleString()}).`,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// BANKS 3-6 — OVERSEAS
// ─────────────────────────────────────────────────────────────

export async function overseasGetInfo(userId: number): Promise<{
  banks: unknown[];
  accounts: unknown[];
  rates: RateInfo[];
  note: string;
}> {
  const [banksR, accountsR, depositsR, statsR] = await Promise.all([
    pool.query(
      `SELECT id, name, region_code, rate_reduction_steps, total_locked::text
       FROM overseas_banks WHERE is_active = TRUE ORDER BY id`,
    ),
    pool.query(
      `SELECT oa.bank_id, ob.name AS bank_name, ob.region_code AS region,
              COALESCE(SUM(od.amount),0)::text AS balance
       FROM overseas_accounts oa
       JOIN overseas_banks ob ON ob.id = oa.bank_id
       LEFT JOIN overseas_deposits od ON od.user_id = oa.user_id
         AND od.bank_id = oa.bank_id AND od.status IN ('active','claimable')
       WHERE oa.user_id = $1
       GROUP BY oa.bank_id, ob.name, ob.region_code`,
      [userId],
    ),
    pool.query(
      `SELECT id, bank_id, amount::text, interest_rate, lock_weeks,
              payout_amount::text, matures_at, claimed_at, status
       FROM overseas_deposits
       WHERE user_id = $1 AND status IN ('active','claimable')
       ORDER BY bank_id, deposited_at DESC`,
      [userId],
    ),
    pool.query<{ overseas_rate_multiplier: string }>(
      `SELECT overseas_rate_multiplier FROM bank_global_stats WHERE id = 1`,
    ),
  ]);

  const multiplier = parseFloat(statsR.rows[0]?.overseas_rate_multiplier ?? "1");
  const rates = buildRateTable(OVERSEAS_BASE_RATES, multiplier);

  // Attach deposits to accounts
  const depositsByBank = new Map<number, unknown[]>();
  for (const dep of depositsR.rows) {
    const bankId = dep.bank_id as number;
    if (!depositsByBank.has(bankId)) depositsByBank.set(bankId, []);
    depositsByBank.get(bankId)!.push(dep);
  }

  const accounts = accountsR.rows.map((acc) => ({
    ...acc,
    deposits: depositsByBank.get(acc.bank_id as number) ?? [],
  }));

  // Add accounts with zero balance for banks not yet used
  const usedBankIds = new Set(accountsR.rows.map((a) => a.bank_id as number));
  const allBankIds = banksR.rows.map((b) => b.id as number);
  for (const bankId of allBankIds) {
    if (!usedBankIds.has(bankId)) {
      const bank = banksR.rows.find((b) => b.id === bankId)!;
      accounts.push({
        bank_id: bankId,
        bank_name: bank.name,
        region: bank.region_code,
        balance: "0",
        deposits: [],
      });
    }
  }

  return {
    banks: banksR.rows,
    accounts: accounts.sort(
      (a, b) => (a as { bank_id: number }).bank_id - (b as { bank_id: number }).bank_id,
    ),
    rates,
    note: "Overseas banks unlock when you travel to cities in each region. Economic pressure reduces rates globally.",
  };
}

export async function overseasDeposit(
  userId: number,
  bankId: number,
  amount: number,
  lockWeeks: VaultLockWeeks,
): Promise<{ walletMoney: string; message: string }> {
  if (!VAULT_LOCK_WEEKS.includes(lockWeeks)) {
    throw new ValidationError(`lockWeeks must be one of: ${VAULT_LOCK_WEEKS.join(", ")}`);
  }
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const user = await getUser(client, userId);
    const amountBig = BigInt(amount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    // Verify bank exists
    const bankR = await client.query<{ id: number; name: string; total_locked: string }>(
      `SELECT id, name, total_locked::text FROM overseas_banks
       WHERE id = $1 AND is_active = TRUE FOR UPDATE`,
      [bankId],
    );
    if (!bankR.rows[0]) throw new NotFoundError("Overseas bank");

    // Check user's total in this bank
    const userTotalR = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount),0)::text AS total
       FROM overseas_deposits
       WHERE user_id = $1 AND bank_id = $2 AND status IN ('active','claimable')`,
      [userId, bankId],
    );
    const userTotal = BigInt(userTotalR.rows[0]!.total);
    if (userTotal + amountBig > OVERSEAS_CAP) {
      throw new ValidationError(
        `Overseas bank cap is $${OVERSEAS_CAP.toLocaleString()} per bank. ` +
          `You have $${userTotal.toLocaleString()} locked here.`,
      );
    }

    // Get rate with pressure multiplier
    const stats = await getGlobalStats(client);
    const baseRate = OVERSEAS_BASE_RATES[lockWeeks];
    const rate = baseRate * stats.overseas_rate_multiplier;
    const interest = BigInt(Math.floor(amount * rate));
    const payout = amountBig + interest;
    const maturesAt = new Date(Date.now() + lockWeeks * 7 * 24 * 60 * 60 * 1000);

    // Deduct wallet
    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, amountBig.toString()],
    );

    // Create deposit
    await client.query(
      `INSERT INTO overseas_deposits
         (user_id, bank_id, amount, interest_rate, lock_weeks, payout_amount, matures_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, bankId, amountBig.toString(), rate, lockWeeks, payout.toString(), maturesAt],
    );

    // Upsert account summary
    await client.query(
      `INSERT INTO overseas_accounts (user_id, bank_id, total_deposited)
       VALUES ($1,$2,$3)
       ON CONFLICT (user_id, bank_id) DO UPDATE
       SET total_deposited = overseas_accounts.total_deposited + $3,
           updated_at = NOW()`,
      [userId, bankId, amountBig.toString()],
    );

    // Update global stats
    await client.query(
      `UPDATE bank_global_stats
       SET total_overseas_locked = total_overseas_locked + $1, updated_at = NOW()
       WHERE id = 1`,
      [amountBig.toString()],
    );
    await client.query(
      `UPDATE overseas_banks
       SET total_locked = total_locked + $2, updated_at = NOW()
       WHERE id = $1`,
      [bankId, amountBig.toString()],
    );
    await recalculateGlobalRates(client);

    logger.info("[Bank:Overseas] Deposit created", {
      userId,
      bankId,
      amount,
      lockWeeks,
      rate,
      maturesAt,
    });

    return {
      walletMoney: walletR.rows[0]!.money,
      message: `Locked $${amount.toLocaleString()} for ${lockWeeks}w at ${(rate * 100).toFixed(2)}%. Matures ${maturesAt.toDateString()}.`,
    };
  });
}

export async function overseasClaim(
  userId: number,
  bankId: number,
  depositId: number,
): Promise<{ payout: string; walletMoney: string; message: string }> {
  return withTransaction(async (client) => {
    const depR = await client.query<{
      id: number;
      user_id: number;
      bank_id: number;
      amount: string;
      payout_amount: string;
      matures_at: string;
      status: string;
    }>(
      `SELECT id, user_id, bank_id, amount::text, payout_amount::text,
              matures_at, status
       FROM overseas_deposits
       WHERE id = $1 AND user_id = $2 AND bank_id = $3 FOR UPDATE`,
      [depositId, userId, bankId],
    );

    if (!depR.rows[0]) throw new NotFoundError("Overseas deposit");
    const dep = depR.rows[0];

    if (dep.status === "claimed") throw new ValidationError("Already claimed");
    if (dep.status === "cancelled") throw new ValidationError("Deposit cancelled");
    if (new Date(dep.matures_at) > new Date()) {
      const h = Math.ceil((new Date(dep.matures_at).getTime() - Date.now()) / 3600000);
      throw new ValidationError(`Not yet matured. ${h}h remaining.`);
    }

    const payout = BigInt(dep.payout_amount);
    const amount = BigInt(dep.amount);

    const walletR = await client.query<{ money: string }>(
      `UPDATE users SET money = money + $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [userId, payout.toString()],
    );

    await client.query(
      `UPDATE overseas_deposits
       SET status = 'claimed', claimed_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [depositId],
    );

    await client.query(
      `UPDATE overseas_accounts
       SET total_claimed = total_claimed + $3, updated_at = NOW()
       WHERE user_id = $1 AND bank_id = $2`,
      [userId, bankId, payout.toString()],
    );

    await client.query(
      `UPDATE bank_global_stats
       SET total_overseas_locked = GREATEST(total_overseas_locked - $1, 0),
           updated_at = NOW()
       WHERE id = 1`,
      [amount.toString()],
    );
    await client.query(
      `UPDATE overseas_banks
       SET total_locked = GREATEST(total_locked - $2, 0), updated_at = NOW()
       WHERE id = $1`,
      [bankId, amount.toString()],
    );
    await recalculateGlobalRates(client);

    logger.info("[Bank:Overseas] Claimed", {
      userId,
      bankId,
      depositId,
      payout: payout.toString(),
    });

    return {
      payout: payout.toString(),
      walletMoney: walletR.rows[0]!.money,
      message: `Claimed $${payout.toLocaleString()} from overseas bank!`,
    };
  });
}

/** Called by game tick: mark matured overseas deposits as claimable */
export async function processOverseasMaturities(): Promise<{ updated: number }> {
  const r = await pool.query(
    `UPDATE overseas_deposits SET status = 'claimable', updated_at = NOW()
     WHERE status = 'active' AND matures_at <= NOW()
     RETURNING id`,
  );
  const updated = r.rowCount ?? 0;
  if (updated > 0) {
    logger.info("[Bank:Overseas] Marked claimable", { count: updated });

    for (const row of r.rows) {
      const depId = (row as { id: number }).id;
      void notifyOverseasMatured(depId).catch(() => {});
    }
  }
  return { updated };
}

async function notifyOverseasMatured(depositId: number): Promise<void> {
  try {
    const r = await pool.query<{ user_id: number; payout_amount: string; bank_id: number }>(
      `SELECT user_id, payout_amount::text, bank_id FROM overseas_deposits WHERE id = $1`,
      [depositId],
    );
    if (!r.rows[0]) return;

    await pool
      .query(
        `INSERT INTO notifications (user_id, type, title, message, link)
       VALUES ($1, 'overseas_matured', $2, $3, '/bank')`,
        [
          r.rows[0].user_id,
          "\u{1F310} Overseas Deposit Matured",
          `Your overseas deposit is ready to claim!`,
        ],
      )
      .catch(() => {});
  } catch (err) {
    logger.debug("[Bank:Overseas] Notification failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ─────────────────────────────────────────────────────────────
// PUBLIC GLOBAL STATS
// ─────────────────────────────────────────────────────────────

export async function getGlobalRateInfo(): Promise<{
  vault: {
    total_locked: string;
    rate_multiplier: number;
    rates: RateInfo[];
    pressure_note: string;
  };
  overseas: {
    total_locked: string;
    rate_multiplier: number;
    rates: RateInfo[];
    pressure_note: string;
  };
  city_vault: {
    total_stored: string;
  };
}> {
  const r = await pool.query<{
    total_vault_locked: string;
    total_overseas_locked: string;
    total_city_vault_stored: string;
    vault_rate_multiplier: string;
    overseas_rate_multiplier: string;
  }>(`SELECT
        total_vault_locked::text,
        total_overseas_locked::text,
        total_city_vault_stored::text,
        vault_rate_multiplier,
        overseas_rate_multiplier
      FROM bank_global_stats WHERE id = 1`);

  const stats = r.rows[0]!;
  const vaultMult = parseFloat(stats.vault_rate_multiplier);
  const overseasMult = parseFloat(stats.overseas_rate_multiplier);

  return {
    vault: {
      total_locked: stats.total_vault_locked,
      rate_multiplier: vaultMult,
      rates: buildRateTable(VAULT_BASE_RATES, vaultMult),
      pressure_note:
        vaultMult < 1.0
          ? `Economic pressure active. Rates reduced to ${(vaultMult * 100).toFixed(0)}% of base.`
          : "No economic pressure. Full base rates active.",
    },
    overseas: {
      total_locked: stats.total_overseas_locked,
      rate_multiplier: overseasMult,
      rates: buildRateTable(OVERSEAS_BASE_RATES, overseasMult),
      pressure_note:
        overseasMult < 1.0
          ? `Economic pressure active. Rates reduced to ${(overseasMult * 100).toFixed(0)}% of base.`
          : "No economic pressure. Full base rates active.",
    },
    city_vault: {
      total_stored: stats.total_city_vault_stored,
    },
  };
}

// ─────────────────────────────────────────────────────────────
// OVERSEAS TRAVEL CHECK
// ─────────────────────────────────────────────────────────────

const OVERSEAS_REGION_CITIES: Record<string, string[]> = {
  north_am: ["undercity"],
  europe: ["london"],
  asia_pac: ["tokyo", "bangkok"],
  africa_me: ["dubai"],
};

// ── Physical Presence Check (overseas banks) ──────────────────

export async function assertPhysicalPresence(userId: number, bankId: number): Promise<void> {
  const r = await pool.query<{ city_name: string }>(
    `SELECT c.name as city_name
     FROM cities c
     JOIN users u ON LOWER(u.current_city) = LOWER(c.name)
     WHERE u.id = $1
       AND c.id = ANY(SELECT unnest(city_ids) FROM overseas_banks WHERE id = $2)`,
    [userId, bankId],
  );
  if (r.rows.length === 0) {
    throw new ForbiddenError(
      "You must be physically present in this city to use this offshore bank.",
    );
  }
}

export async function hasVisitedRegion(userId: number, bankId: number): Promise<boolean> {
  // Get the region for this bank
  const bankR = await pool.query<{ region_code: string }>(
    `SELECT region_code FROM overseas_banks WHERE id = $1`,
    [bankId],
  );
  if (!bankR.rows[0]) return false;

  const regionCode = bankR.rows[0].region_code;
  const cities = OVERSEAS_REGION_CITIES[regionCode];

  if (!cities || cities.length === 0) return false;

  // Home region is always accessible
  if (regionCode === "north_am") return true;

  // Check if user has ever traveled to any city in this region
  const r = await pool.query<{ visited: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM travel_history th
       JOIN cities c ON c.id = th.city_id
       WHERE th.user_id = $1
         AND LOWER(c.name) = ANY($2::text[])
     ) AS visited`,
    [userId, cities.map((c) => c.toLowerCase())],
  );

  return r.rows[0]?.visited ?? false;
}
