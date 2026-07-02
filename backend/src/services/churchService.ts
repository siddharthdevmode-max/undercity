/**
 * churchService.ts
 *
 * Handles all Church mechanics:
 *   2. Attack Reveal       — pay to find anonymous attacker
 *   3. Tithe               — weekly auto-donation, 1.5x happiness regen
 *   4. Divine Intervention — jail break prayer (5% base chance)
 *   5. Charity Fund        — global pool, server-wide buff at threshold
 *   6. Absolution          — pay 25% of bounty, reduce by 50%
 *   7. Marriage Proposal   — propose with ring
 *   8. Wedding Ceremony    — complete marriage at church
 *   9. Divorce             — filer loses donation, receiver gets it
 *  10. Monthly Blessing    — both visit same day, +10% crime +5% XP
 *  11. Honeymoon Merit     — both in Hawaii same day (tracked for future)
 *  12. Ring Shop           — view available rings
 */

import { pool, withTransaction } from "../config/database";
import { PoolClient } from "pg";
import { ValidationError, NotFoundError, InsufficientFundsError } from "../utils/errors";
import { logger } from "../utils/logger";
import { Notifications as _ChurchNotifications } from "./notificationService";

// Generic notification dispatcher for church events
async function notifyUser(
  userId: number,
  _firebaseUid: string,
  payload: {
    type: string;
    title: string;
    message: string;
    link?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, type, title, message, link, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        payload.type,
        payload.title,
        payload.message,
        payload.link ?? null,
        payload.metadata ? JSON.stringify(payload.metadata) : "{}",
      ],
    );
  } catch (err) {
    logger.debug("[Church] Notification insert failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const ATTACK_REVEAL_COST = 1_000_000; // $1M — expensive, one-shot only
const ATTACK_REVEAL_CHANCE = 0.35; // 35% chance — if fail, never know

const TITHE_MIN = 100_000; // $100K/week — serious money sink

// Jail prayer cost is now dynamic: 25% of bail amount
// Bail amount depends on remaining jail time

// Charity tiers — each tier is daily, resets every 24h
// Contributions: minimum $1,000 per donation
// Tiers reached: ALL players get the perk for 24 hours
const CHARITY_TIERS = [
  { threshold: 10_000_000n, label: "+2 Job Points", perk: "job_points_2" },
  { threshold: 25_000_000n, label: "+5 Job Points", perk: "job_points_5" },
  { threshold: 50_000_000n, label: "+10% Job Income", perk: "job_income_10" },
  { threshold: 100_000_000n, label: "+30% Job Income", perk: "job_income_30" },
  { threshold: 200_000_000n, label: "+7 JP & +50% Income", perk: "job_points_7_income_50" },
] as const;

const WEDDING_DONATION_MIN = 10_000; // each player donates this minimum
const WEDDING_DONATION_MAX = 1_000_000_000; // each player max
const PROPOSAL_EXPIRY_DAYS = 7;

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function isChurchDay(): boolean {
  // Church Day = every Sunday (UTC)
  return new Date().getUTCDay() === 0;
}

async function getUserRow(
  client: PoolClient,
  userId: number,
): Promise<{
  id: number;
  username: string;
  money: bigint;
  jail_until: string | null;
  federal_jail_until: string | null;
  hospital_until: string | null;
  trust_score: number;
  happiness: number;
  mourning_until: string | null;
}> {
  const r = await client.query<{
    id: number;
    username: string;
    money: string;
    jail_until: string | null;
    federal_jail_until: string | null;
    hospital_until: string | null;
    trust_score: number;
    happiness: number;
    mourning_until: string | null;
  }>(
    `SELECT id, username, money::text, jail_until, federal_jail_until,
            hospital_until, trust_score, happiness, mourning_until
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return { ...r.rows[0], money: BigInt(r.rows[0].money) };
}

async function getActiveMarriage(
  client: PoolClient,
  userId: number,
): Promise<{
  id: number;
  player1_id: number;
  player2_id: number;
  wedding_donation: bigint;
  ring_type_id: number;
  blessing_last_renewed: string | null;
  status: string;
} | null> {
  const r = await client.query<{
    id: number;
    player1_id: number;
    player2_id: number;
    wedding_donation: string;
    ring_type_id: number;
    blessing_last_renewed: string | null;
    status: string;
  }>(
    `SELECT id, player1_id, player2_id, wedding_donation::text,
            ring_type_id, blessing_last_renewed, status
     FROM marriages
     WHERE (player1_id = $1 OR player2_id = $1)
       AND status = 'active' LIMIT 1`,
    [userId],
  );
  if (!r.rows[0]) return null;
  return { ...r.rows[0], wedding_donation: BigInt(r.rows[0].wedding_donation) };
}

async function deductMoney(
  client: PoolClient,
  userId: number,
  amount: bigint,
  description: string,
): Promise<bigint> {
  const r = await client.query<{ money: string }>(
    `UPDATE users SET money = money - $2, updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING money::text AS money`,
    [userId, amount.toString()],
  );
  if (!r.rows[0]) throw new NotFoundError("User");

  await client.query(
    `INSERT INTO bank_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, 'item_use', $2, $2 + $3::bigint, $3::bigint, $4)`,
    [userId, amount.toString(), r.rows[0].money, description],
  );

  return BigInt(r.rows[0].money);
}

async function creditMoney(
  client: PoolClient,
  userId: number,
  amount: bigint,
  description: string,
): Promise<bigint> {
  const r = await client.query<{ money: string }>(
    `UPDATE users SET money = money + $2, updated_at = NOW()
     WHERE id = $1
     RETURNING money::text AS money`,
    [userId, amount.toString()],
  );
  if (!r.rows[0]) throw new NotFoundError("User");

  await client.query(
    `INSERT INTO bank_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, 'admin_adjust', $2, $3::bigint - $2::bigint, $3::bigint, $4)`,
    [userId, amount.toString(), r.rows[0].money, description],
  );

  return BigInt(r.rows[0].money);
}

// ─────────────────────────────────────────────────────────────
// 1. CHURCH STATUS
// ─────────────────────────────────────────────────────────────

export async function getChurchStatus(userId: number): Promise<{
  isChurchDay: boolean;
  nextChurchDay: string;
  marriage: unknown | null;
  pendingProposals: unknown[];
  sentProposals: unknown[];
  activeTithe: unknown | null;
  charityPool: unknown;
  jailPrayerCooldown: string | null;
  rings: unknown[];
}> {
  const now = new Date();

  // Next Sunday calculation
  const daysUntilSunday = (7 - now.getUTCDay()) % 7 || 7;
  const nextSunday = new Date(now);
  nextSunday.setUTCDate(now.getUTCDate() + daysUntilSunday);
  nextSunday.setUTCHours(0, 0, 0, 0);

  const [marriageR, proposalsR, sentR, titheR, poolR, prayerR, ringsR] = await Promise.all([
    pool.query(
      `SELECT m.*, rt.name AS ring_name, rt.slug AS ring_slug,
              rt.rarity AS ring_rarity, rt.icon_color,
              u1.username AS player1_name, u2.username AS player2_name
       FROM marriages m
       JOIN ring_types rt ON rt.id = m.ring_type_id
       JOIN users u1 ON u1.id = m.player1_id
       JOIN users u2 ON u2.id = m.player2_id
       WHERE (m.player1_id = $1 OR m.player2_id = $1)
         AND m.status = 'active' LIMIT 1`,
      [userId],
    ),
    pool.query(
      `SELECT mp.*, rt.name AS ring_name, rt.slug AS ring_slug,
              u.username AS proposer_name
       FROM marriage_proposals mp
       JOIN ring_types rt ON rt.id = mp.ring_type_id
       JOIN users u ON u.id = mp.proposer_id
       WHERE mp.recipient_id = $1 AND mp.status = 'pending'
         AND mp.expires_at > NOW()`,
      [userId],
    ),
    pool.query(
      `SELECT mp.*, rt.name AS ring_name, rt.slug AS ring_slug,
              u.username AS recipient_name
       FROM marriage_proposals mp
       JOIN ring_types rt ON rt.id = mp.ring_type_id
       JOIN users u ON u.id = mp.recipient_id
       WHERE mp.proposer_id = $1 AND mp.status = 'pending'
         AND mp.expires_at > NOW()`,
      [userId],
    ),
    pool.query(`SELECT * FROM church_tithes WHERE user_id = $1 AND is_active = TRUE LIMIT 1`, [
      userId,
    ]),
    pool.query(`SELECT * FROM church_charity_pool WHERE id = 1`),
    pool.query(
      `SELECT cooldown_until, attempt_number FROM church_jail_prayers
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId],
    ),
    pool.query(`SELECT * FROM ring_types ORDER BY sort_order`),
  ]);

  const prayerCooldown = prayerR.rows[0]?.cooldown_until;
  const prayerActive = prayerCooldown && new Date(prayerCooldown) > now;

  return {
    isChurchDay: isChurchDay(),
    nextChurchDay: nextSunday.toISOString(),
    marriage: marriageR.rows[0] ?? null,
    pendingProposals: proposalsR.rows,
    sentProposals: sentR.rows,
    activeTithe: titheR.rows[0] ?? null,
    charityPool: poolR.rows[0],
    jailPrayerCooldown: prayerActive ? prayerCooldown : null,
    rings: ringsR.rows,
  };
}

// ─────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────
// 3. ANONYMOUS ATTACK REVEAL
// ─────────────────────────────────────────────────────────────

export async function revealAttacker(
  userId: number,
  attackId: number,
): Promise<{
  revealed: boolean;
  attackerName: string | null;
  walletMoney: string;
}> {
  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);

    // Verify attack exists and user was the target
    const attackR = await client.query<{
      id: number;
      attacker_id: number;
      target_id: number;
    }>(
      `SELECT id, attacker_id, target_id FROM pvp_attacks
       WHERE id = $1 AND target_id = $2 LIMIT 1`,
      [attackId, userId],
    );

    if (!attackR.rows[0]) {
      throw new NotFoundError("Attack record not found or you were not the target");
    }

    // One-shot only — if already attempted (success OR fail), cannot retry
    const existingR = await client.query(
      `SELECT id, revealed, attacker_name FROM church_attack_reveals
       WHERE user_id = $1 AND attack_id = $2 LIMIT 1`,
      [userId, attackId],
    );
    if (existingR.rows[0]) {
      if (existingR.rows[0].revealed) {
        return {
          revealed: true,
          attackerName: existingR.rows[0].attacker_name as string | null,
          walletMoney: user.money.toString(),
        };
      }
      // Already attempted and failed — cannot retry
      throw new ValidationError(
        "Investigation already attempted for this attack. The trail has gone cold.",
      );
    }

    const costBig = BigInt(ATTACK_REVEAL_COST);
    if (user.money < costBig) {
      throw new InsufficientFundsError(Number(user.money), ATTACK_REVEAL_COST);
    }

    const walletMoney = await deductMoney(client, userId, costBig, "Church investigation fee");

    // Random chance reveal
    const revealed = Math.random() < ATTACK_REVEAL_CHANCE;
    let attackerName: string | null = null;

    if (revealed) {
      const nameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`,
        [attackR.rows[0].attacker_id],
      );
      attackerName = nameR.rows[0]?.username ?? null;
    }

    await client.query(
      `INSERT INTO church_attack_reveals
         (user_id, attack_id, amount_paid, revealed, attacker_id, attacker_name)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        attackId,
        costBig.toString(),
        revealed,
        revealed ? attackR.rows[0].attacker_id : null,
        attackerName,
      ],
    );

    logger.info("[Church] Attack reveal", { userId, attackId, revealed });

    return { revealed, attackerName, walletMoney: walletMoney.toString() };
  });
}

// ─────────────────────────────────────────────────────────────
// 4. TITHE
// ─────────────────────────────────────────────────────────────

export async function setupTithe(
  userId: number,
  weeklyAmount: number,
): Promise<{ tithe: unknown; message: string }> {
  if (weeklyAmount < TITHE_MIN) {
    throw new ValidationError(`Minimum tithe is $${TITHE_MIN.toLocaleString()} per week`);
  }

  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);
    const amountBig = BigInt(weeklyAmount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), weeklyAmount);
    }

    // Deduct first week immediately
    await deductMoney(client, userId, amountBig, "Church tithe — first week");

    // Upsert tithe record
    const r = await client.query(
      `INSERT INTO church_tithes (user_id, weekly_amount, is_active, next_deduction_at)
       VALUES ($1, $2, TRUE, NOW() + INTERVAL '7 days')
       ON CONFLICT (user_id) DO UPDATE
         SET weekly_amount     = EXCLUDED.weekly_amount,
             is_active         = TRUE,
             next_deduction_at = NOW() + INTERVAL '7 days',
             updated_at        = NOW()
       RETURNING *`,
      [userId, amountBig.toString()],
    );

    // Mark user as having active tithe
    await client.query(
      `UPDATE users SET has_active_tithe = TRUE, updated_at = NOW() WHERE id = $1`,
      [userId],
    );

    logger.info("[Church] Tithe setup", { userId, weeklyAmount });

    return {
      tithe: r.rows[0],
      message: `Tithe of $${weeklyAmount.toLocaleString()}/week established. You receive 1.5x happiness regeneration.`,
    };
  });
}

export async function cancelTithe(userId: number): Promise<{ message: string }> {
  await pool.query(
    `UPDATE church_tithes SET is_active = FALSE, updated_at = NOW()
     WHERE user_id = $1`,
    [userId],
  );
  await pool.query(`UPDATE users SET has_active_tithe = FALSE, updated_at = NOW() WHERE id = $1`, [
    userId,
  ]);
  return { message: "Tithe cancelled. Your enhanced happiness regeneration has ended." };
}

/** Called by game tick: deduct weekly tithes */
export async function processTithes(): Promise<{ processed: number; failed: number }> {
  const dueR = await pool.query<{ user_id: number; weekly_amount: string }>(
    `SELECT user_id, weekly_amount::text
     FROM church_tithes
     WHERE is_active = TRUE AND next_deduction_at <= NOW()
     LIMIT 500`,
  );

  let processed = 0;
  let failed = 0;

  for (const tithe of dueR.rows) {
    try {
      await withTransaction(async (client) => {
        const user = await getUserRow(client, tithe.user_id);
        const amount = BigInt(tithe.weekly_amount);

        if (user.money < amount) {
          // Cancel tithe if can't afford
          await client.query(
            `UPDATE church_tithes SET is_active = FALSE, updated_at = NOW()
             WHERE user_id = $1`,
            [tithe.user_id],
          );
          await client.query(
            `UPDATE users SET has_active_tithe = FALSE, updated_at = NOW()
             WHERE id = $1`,
            [tithe.user_id],
          );
          return;
        }

        await deductMoney(client, tithe.user_id, amount, "Church tithe — weekly deduction");

        await client.query(
          `UPDATE church_tithes
           SET total_donated    = total_donated + $2,
               next_deduction_at = NOW() + INTERVAL '7 days',
               updated_at       = NOW()
           WHERE user_id = $1`,
          [tithe.user_id, amount.toString()],
        );

        // Also contribute to charity pool
        await client.query(
          `UPDATE church_charity_pool
           SET total_donated = total_donated + $1, updated_at = NOW()
           WHERE id = 1`,
          [amount.toString()],
        );
      });
      processed++;
    } catch {
      failed++;
    }
  }

  return { processed, failed };
}

// ─────────────────────────────────────────────────────────────
// 5. DIVINE INTERVENTION (jail prayer)
// ─────────────────────────────────────────────────────────────

/**
 * prayForRelease — Pay bail to get out of jail
 *
 * Bail cost = 25% of the equivalent dollar value of remaining jail time
 * Formula: remaining_seconds * BAIL_RATE_PER_SECOND
 * Base rate: $1,000 per minute of jail time remaining
 * Success chance: 25% fixed (one chance only per jail sentence)
 *
 * Can be paid by ANYONE for ANY player (bail bondsman mechanic)
 */
/**
 * prayForRelease — Church Divine Intervention (gang members only)
 *
 * A gang member pays the church to attempt divine intervention
 * for their jailed gang mate.
 *
 * Cost:    25% of bail amount (discounted — church discount)
 * Chance:  25% success
 * Rules:
 *   - Must be in SAME GANG as the prisoner
 *   - Cannot bail yourself (use jail bail for that)
 *   - One attempt per sentence per gang
 *   - Fail = money lost, prisoner stays
 *   - Federal jail = blocked
 *
 * Bail amount = $1,000 per minute remaining (min $10,000)
 */
export async function prayForRelease(
  payerId: number,
  prisonerId: number,
): Promise<{
  succeeded: boolean;
  message: string;
  walletMoney: string;
  bailAmount: string;
}> {
  if (payerId === prisonerId) {
    throw new ValidationError(
      "You cannot pray for your own release. Ask a gang member, or post bail at the jail.",
    );
  }

  return withTransaction(async (client) => {
    const payer = await getUserRow(client, payerId);
    const prisoner = await getUserRow(client, prisonerId);

    // Must be in same gang
    const gangR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM gang_members gm1
       JOIN gang_members gm2 ON gm1.gang_id = gm2.gang_id
       WHERE gm1.user_id = $1 AND gm2.user_id = $2`,
      [payerId, prisonerId],
    );
    if ((gangR.rows[0]?.count ?? 0) === 0) {
      throw new ValidationError(
        "You must be in the same gang as the prisoner to pray at the church for them.",
      );
    }

    // Prisoner must be in jail (not federal)
    if (!prisoner.jail_until || new Date(prisoner.jail_until) <= new Date()) {
      throw new ValidationError("This player is not in jail.");
    }
    if (prisoner.federal_jail_until && new Date(prisoner.federal_jail_until) > new Date()) {
      throw new ValidationError("Federal crimes are beyond the Church's reach.");
    }

    // One attempt per sentence per gang
    const attemptR = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM church_jail_prayers
       WHERE user_id = $1
         AND created_at > NOW() - INTERVAL '24 hours'`,
      [prisonerId],
    );
    if (parseInt(attemptR.rows[0]?.count ?? "0", 10) > 0) {
      throw new ValidationError(
        "The church has already been petitioned for this prisoner's sentence.",
      );
    }

    // Calculate bail amount: $1,000 per minute remaining (min $10,000)
    const remainingSecs = Math.ceil((new Date(prisoner.jail_until).getTime() - Date.now()) / 1000);
    const remainingMins = Math.max(1, Math.ceil(remainingSecs / 60));
    const bailRate = 1_000n;
    const fullBail = BigInt(remainingMins) * bailRate;
    const minBail = 10_000n;
    const bail = fullBail < minBail ? minBail : fullBail;

    // Church discount: 25% of bail amount
    const cost = BigInt(Math.ceil(Number(bail) * 0.25));

    if (payer.money < cost) {
      throw new InsufficientFundsError(Number(payer.money), Number(cost));
    }

    const walletMoney = await deductMoney(
      client,
      payerId,
      cost,
      `Church bail for \${(prisoner as unknown as { username: string }).username} (25% of $\${bail.toLocaleString()} bail)`,
    );

    // 25% chance of success
    const succeeded = Math.random() < 0.25;

    await client.query(
      `INSERT INTO church_jail_prayers
         (user_id, amount_paid, succeeded, attempt_number, cooldown_until)
       VALUES ($1, $2, $3, 1, NOW() + INTERVAL '365 days')`,
      [prisonerId, cost.toString(), succeeded],
    );

    if (succeeded) {
      await client.query(`UPDATE users SET jail_until = NULL, updated_at = NOW() WHERE id = $1`, [
        prisonerId,
      ]);
    }

    logger.info("[Church] Gang bail attempt", {
      payerId,
      prisonerId,
      cost: cost.toString(),
      succeeded,
    });

    return {
      succeeded,
      message: succeeded
        ? "Father Matthias intervened! The gates swing open. Your gang mate is free!"
        : "The Lord was not moved by your offering. The sentence stands. The money is lost.",
      walletMoney: walletMoney.toString(),
      bailAmount: cost.toString(),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 6. CHARITY FUND
// ─────────────────────────────────────────────────────────────

/**
 * donateToCharity — Tiered daily charity fund
 *
 * Minimum donation: $1,000
 * Tiers (cumulative daily pool, resets at midnight UTC):
 *   $10M  → +2 Job Points per crime for 24h
 *   $25M  → +5 Job Points per crime for 24h
 *   $50M  → +10% Job Income for 24h
 *   $100M → +30% Job Income for 24h
 *   $200M → +7 Job Points & +50% Job Income for 24h
 *
 * Each tier active for 24h from when it was first triggered that day.
 * Pool resets every UTC midnight.
 */
export async function donateToCharity(
  userId: number,
  amount: number,
): Promise<{
  totalPool: string;
  currentTier: number;
  nextTierAt: string | null;
  nextTierName: string | null;
  percentToNext: number;
  tiersUnlocked: number[];
  walletMoney: string;
}> {
  if (amount < 1_000) throw new ValidationError("Minimum donation is $1,000");

  // CHURCH DAY BONUS: Double charity donations on Sundays
  // const effectiveAmount = isChurchDay() ? amount * 2 : amount;
  // Note: player pays original amount, but pool gets credited double

  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);
    const amountBig = BigInt(amount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    const effectiveBig = isChurchDay() ? amountBig * 2n : amountBig;
    const walletMoney = await deductMoney(
      client,
      userId,
      amountBig,
      `Church charity donation${isChurchDay() ? " (Church Day 2x bonus!)" : ""}`,
    );

    await client.query(`INSERT INTO church_charity_donations (user_id, amount) VALUES ($1, $2)`, [
      userId,
      effectiveBig.toString(),
    ]);

    // Get or reset today's pool (resets at UTC midnight)
    const poolR = await client.query<{
      total_donated: string;
      last_reset_at: string | null;
      current_tier: number;
    }>(
      `UPDATE church_charity_pool
       SET total_donated = CASE
             WHEN last_triggered_at::date < CURRENT_DATE OR last_triggered_at IS NULL
             THEN $1
             ELSE total_donated + $1
           END,
           last_triggered_at = CASE
             WHEN last_triggered_at::date < CURRENT_DATE OR last_triggered_at IS NULL
             THEN NOW()
             ELSE last_triggered_at
           END,
           updated_at = NOW()
       WHERE id = 1
       RETURNING total_donated::text, last_triggered_at::text AS last_reset_at,
                 times_triggered AS current_tier`,
      [amountBig.toString()],
    );

    const total = BigInt(poolR.rows[0]!.total_donated);

    // Check which tiers are now unlocked
    const newlyUnlocked: number[] = [];
    for (let i = 0; i < CHARITY_TIERS.length; i++) {
      const tier = CHARITY_TIERS[i]!;
      if (total >= tier.threshold) {
        newlyUnlocked.push(i + 1);
      }
    }

    // Find next tier
    const nextTierIdx = CHARITY_TIERS.findIndex((t) => total < t.threshold);
    const nextTier = nextTierIdx >= 0 ? CHARITY_TIERS[nextTierIdx] : null;
    const prevTier = nextTierIdx > 0 ? CHARITY_TIERS[nextTierIdx - 1] : null;
    const baseAmount = prevTier?.threshold ?? 0n;
    const pctToNext = nextTier
      ? Number(((total - baseAmount) * 100n) / (nextTier.threshold - baseAmount))
      : 100;

    if (newlyUnlocked.length > 0) {
      logger.info("[Church] Charity tier(s) unlocked", {
        userId,
        tiers: newlyUnlocked,
        total: total.toString(),
      });
    }

    return {
      totalPool: total.toString(),
      currentTier: newlyUnlocked.length,
      nextTierAt: nextTier ? nextTier.threshold.toString() : null,
      nextTierName: nextTier ? nextTier.label : null,
      percentToNext: Math.min(100, pctToNext),
      tiersUnlocked: newlyUnlocked,
      walletMoney: walletMoney.toString(),
    };
  });
}

export async function getCharityStatus(): Promise<{
  totalPool: string;
  threshold: string;
  percentFull: number;
  buffActive: boolean;
  buffExpires: string | null;
  topDonors: unknown[];
}> {
  const [poolR, donorsR] = await Promise.all([
    pool.query(
      `SELECT total_donated::text, threshold::text,
              current_buff_name, current_buff_expires
       FROM church_charity_pool WHERE id = 1`,
    ),
    pool.query(
      `SELECT u.username, SUM(d.amount)::text AS total
       FROM church_charity_donations d
       JOIN users u ON u.id = d.user_id
       WHERE d.created_at > NOW() - INTERVAL '30 days'
       GROUP BY u.username
       ORDER BY SUM(d.amount) DESC
       LIMIT 10`,
    ),
  ]);

  const row = poolR.rows[0]!;
  const total = BigInt(row.total_donated);
  const threshold = BigInt(row.threshold);
  const buffActive = !!(
    row.current_buff_expires && new Date(row.current_buff_expires) > new Date()
  );

  return {
    totalPool: total.toString(),
    threshold: threshold.toString(),
    percentFull: Number((total * 100n) / threshold),
    buffActive,
    buffExpires: buffActive ? row.current_buff_expires : null,
    topDonors: donorsR.rows,
  };
}

// ─────────────────────────────────────────────────────────────
// 7. ABSOLUTION (bounty reduction)
// ─────────────────────────────────────────────────────────────

/**
 * seekAbsolution — Bounty/Headhunt reduction via church payment
 *
 * Currently wired to the headhunt system.
 * Pays 25% of headhunt total_cost for a 25% chance to reveal
 * the anonymous placer. Bounty reduction handled in headhuntService.
 *
 * Full absolution (bounty reduction) will be wired when
 * headhunt system is fully integrated post-launch.
 */
export async function seekAbsolution(_userId: number): Promise<{ message: string }> {
  // Absolution is now handled via /church/reveal/:headhuntId
  // This endpoint is a placeholder until full headhunt-church integration
  throw new ValidationError(
    "Absolution is handled via the Investigation service. " +
      "Use /church/reveal/:headhuntId to investigate who placed a headhunt on you.",
  );
}

// ─────────────────────────────────────────────────────────────
// 8. RING SHOP
// ─────────────────────────────────────────────────────────────

export async function getRings(): Promise<unknown[]> {
  const r = await pool.query(
    `SELECT id, name, slug, cost::text, rarity, icon_color, sort_order
     FROM ring_types ORDER BY sort_order`,
  );
  return r.rows;
}

// ─────────────────────────────────────────────────────────────
// 9. MARRIAGE PROPOSAL
// ─────────────────────────────────────────────────────────────

export async function proposeMarriage(
  proposerId: number,
  recipientUsername: string,
  ringSlug: string,
  message?: string,
): Promise<{ proposal: unknown; message: string }> {
  return withTransaction(async (client) => {
    const proposer = await getUserRow(client, proposerId);

    // Check proposer not already married
    const existingMarriage = await getActiveMarriage(client, proposerId);
    if (existingMarriage) {
      throw new ValidationError("You are already married. Divorce first.");
    }

    // Check proposer not engaged
    const engagedR = await client.query<{ engaged_to: number | null }>(
      `SELECT engaged_to FROM users WHERE id = $1 LIMIT 1`,
      [proposerId],
    );
    if (engagedR.rows[0]?.engaged_to) {
      throw new ValidationError(
        "You are already engaged. Complete your ceremony or end the engagement first.",
      );
    }

    // Check proposal rejection cooldown (1 day)
    const cooldownR = await client.query<{ can_propose_at: string }>(
      `SELECT can_propose_at FROM proposal_rejection_cooldowns
       WHERE proposer_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [proposerId],
    );
    if (cooldownR.rows[0] && new Date(cooldownR.rows[0].can_propose_at) > new Date()) {
      const hours = Math.ceil(
        (new Date(cooldownR.rows[0].can_propose_at).getTime() - Date.now()) / 3600000,
      );
      throw new ValidationError(
        `You must wait ${hours}h before proposing again (cooldown after rejection).`,
      );
    }

    // Check proposer not in divorce cooldown
    const remarryCooldownR = await client.query<{ can_remarry_at: string }>(
      `SELECT can_remarry_at FROM divorce_cooldowns
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [proposerId],
    );
    if (
      remarryCooldownR.rows[0] &&
      new Date(remarryCooldownR.rows[0].can_remarry_at) > new Date()
    ) {
      const days = Math.ceil(
        (new Date(remarryCooldownR.rows[0].can_remarry_at).getTime() - Date.now()) / 86400000,
      );
      throw new ValidationError(`You must wait ${days} more day(s) before proposing again.`);
    }

    // Find recipient
    const recipR = await client.query<{ id: number; username: string }>(
      `SELECT id, username FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [recipientUsername],
    );
    if (!recipR.rows[0]) throw new NotFoundError("Player");
    const recipient = recipR.rows[0];

    if (recipient.id === proposerId) {
      throw new ValidationError("You cannot propose to yourself.");
    }

    // Check recipient not already married
    const recipMarriage = await getActiveMarriage(client, recipient.id);
    if (recipMarriage) {
      throw new ValidationError(`${recipient.username} is already married.`);
    }

    // Check recipient not engaged
    const recipEngagedR = await client.query<{ engaged_to: number | null }>(
      `SELECT engaged_to FROM users WHERE id = $1 LIMIT 1`,
      [recipient.id],
    );
    if (recipEngagedR.rows[0]?.engaged_to) {
      throw new ValidationError(`${recipient.username} is already engaged.`);
    }

    // Check no pending proposal between these two
    const pendingR = await client.query(
      `SELECT id FROM marriage_proposals
       WHERE proposer_id = $1 AND recipient_id = $2
         AND status = 'pending' AND expires_at > NOW() LIMIT 1`,
      [proposerId, recipient.id],
    );
    if (pendingR.rows[0]) {
      throw new ValidationError("You already have a pending proposal to this player.");
    }

    // Get ring type
    const ringR = await client.query<{ id: number; name: string; cost: string }>(
      `SELECT id, name, cost::text FROM ring_types WHERE slug = $1 LIMIT 1`,
      [ringSlug],
    );
    if (!ringR.rows[0]) throw new ValidationError("Invalid ring type.");
    const ring = ringR.rows[0];

    // Deduct ring cost from proposer
    const ringCost = BigInt(ring.cost);
    if (proposer.money < ringCost) {
      throw new InsufficientFundsError(Number(proposer.money), Number(ringCost));
    }
    await deductMoney(client, proposerId, ringCost, `${ring.name} — marriage proposal`);

    const expiresAt = new Date(Date.now() + PROPOSAL_EXPIRY_DAYS * 86400_000);

    const r = await client.query(
      `INSERT INTO marriage_proposals
         (proposer_id, recipient_id, ring_type_id, message, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [proposerId, recipient.id, ring.id, message ?? null, expiresAt],
    );

    logger.info("[Church] Proposal sent", {
      proposerId,
      recipientId: recipient.id,
      ring: ringSlug,
    });

    // Notify recipient
    const recipFirebaseR = await client.query<{ firebase_uid: string }>(
      `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`,
      [recipient.id],
    );
    if (recipFirebaseR.rows[0]) {
      void notifyUser(recipient.id, recipFirebaseR.rows[0]?.firebase_uid ?? "", {
        type: "proposal_received",
        title: "Marriage Proposal",
        message: `${proposer.username} proposed to you!`,
        link: "/church",
      });
    }

    return {
      proposal: r.rows[0],
      message: `${proposer.username} proposed to ${recipient.username} with a ${ring.name}! They have 7 days to respond.`,
    };
  });
}

export async function respondToProposal(
  recipientId: number,
  proposalId: number,
  response: "accepted" | "rejected" | "delayed",
): Promise<{ message: string }> {
  return withTransaction(async (client) => {
    const proposalR = await client.query<{
      id: number;
      proposer_id: number;
      recipient_id: number;
      ring_type_id: number;
      status: string;
      expires_at: string;
    }>(
      `SELECT * FROM marriage_proposals
       WHERE id = $1 AND recipient_id = $2
         AND status = 'pending' AND expires_at > NOW()
       FOR UPDATE`,
      [proposalId, recipientId],
    );

    if (!proposalR.rows[0]) {
      throw new NotFoundError("Proposal not found or already expired");
    }

    const proposal = proposalR.rows[0];

    if (response === "delayed") {
      // Extend expiry by 7 more days
      const newExpiry = new Date(Date.now() + PROPOSAL_EXPIRY_DAYS * 86400_000);
      await client.query(`UPDATE marriage_proposals SET expires_at = $2 WHERE id = $1`, [
        proposalId,
        newExpiry,
      ]);
      return { message: "Proposal delayed. You have 7 more days to decide." };
    }

    await client.query(
      `UPDATE marriage_proposals
       SET status = $2, responded_at = NOW()
       WHERE id = $1`,
      [proposalId, response],
    );

    // Get proposer firebase uid for notifications
    const proposerFbR = await client.query<{ firebase_uid: string; username: string }>(
      `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
      [proposal.proposer_id],
    );
    // Recipient name lookup — not needed after notification refactor
    // const recipientFbR = await client.query(...)
    // const recipientName = recipientFbR.rows[0]?.username ?? "your partner";
    const proposerFb = proposerFbR.rows[0];

    if (response === "rejected") {
      // Refund ring cost to proposer
      const ringR = await client.query<{ cost: string; name: string }>(
        `SELECT cost::text, name FROM ring_types WHERE id = $1`,
        [proposal.ring_type_id],
      );
      if (ringR.rows[0]) {
        await creditMoney(
          client,
          proposal.proposer_id,
          BigInt(ringR.rows[0].cost),
          `${ringR.rows[0].name} returned — proposal rejected`,
        );
      }
      // Set 1-day cooldown on proposer
      await client.query(
        `INSERT INTO proposal_rejection_cooldowns (proposer_id)
         VALUES ($1)`,
        [proposal.proposer_id],
      );

      if (proposerFb) {
        void notifyUser(proposal.proposer_id, proposerFb?.firebase_uid ?? "", {
          type: "proposal_rejected",
          title: "Proposal Rejected",
          message: "Your proposal was rejected. Ring refunded.",
          link: "/church",
        });
      }
      return {
        message: "Proposal rejected. The ring has been returned. Proposer has a 1-day cooldown.",
      };
    }

    if (response === ("delayed" as string)) {
      if (proposerFb) {
        void notifyUser(proposal.proposer_id, proposerFb?.firebase_uid ?? "", {
          type: "proposal_delayed",
          title: "Proposal Delayed",
          message: "Your proposal response has been delayed.",
          link: "/church",
        });
      }
    }

    if (response === "accepted") {
      // Set both as engaged
      await client.query(`UPDATE users SET engaged_to = $2 WHERE id = $1`, [
        proposal.proposer_id,
        recipientId,
      ]);
      await client.query(`UPDATE users SET engaged_to = $2 WHERE id = $1`, [
        recipientId,
        proposal.proposer_id,
      ]);

      if (proposerFb) {
        void notifyUser(proposal.proposer_id, proposerFb?.firebase_uid ?? "", {
          type: "proposal_accepted",
          title: "Proposal Accepted!",
          message: "Your proposal was accepted! Visit The Pillar for the ceremony.",
          link: "/church",
        });
      }
    }

    return {
      message:
        "Proposal accepted! You are now engaged. Visit the church together to complete the ceremony.",
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 10. WEDDING CEREMONY
// ─────────────────────────────────────────────────────────────

export async function completeCeremony(
  userId: number,
  proposalId: number,
  donation: number,
): Promise<{ marriage: unknown; message: string; walletMoney: string }> {
  if (donation < WEDDING_DONATION_MIN || donation > WEDDING_DONATION_MAX) {
    throw new ValidationError(
      `Wedding donation must be between $${WEDDING_DONATION_MIN.toLocaleString()} ` +
        `and $${WEDDING_DONATION_MAX.toLocaleString()}`,
    );
  }

  return withTransaction(async (client) => {
    // Load accepted proposal
    const proposalR = await client.query<{
      id: number;
      proposer_id: number;
      recipient_id: number;
      ring_type_id: number;
      status: string;
    }>(
      `SELECT * FROM marriage_proposals
       WHERE id = $1 AND status = 'accepted'
         AND (proposer_id = $2 OR recipient_id = $2)
       FOR UPDATE`,
      [proposalId, userId],
    );

    if (!proposalR.rows[0]) {
      throw new NotFoundError("Accepted proposal not found");
    }

    const proposal = proposalR.rows[0];
    const p1 = proposal.proposer_id;
    const p2 = proposal.recipient_id;
    const donorId = userId;

    // Check both not already married
    for (const pid of [p1, p2]) {
      const m = await getActiveMarriage(client, pid);
      if (m) throw new ValidationError("One of you is already married.");
    }

    // Deduct donation from the ceremony initiator
    // Both players can optionally donate via a separate endpoint after ceremony
    const user = await getUserRow(client, donorId);
    const donationBig = BigInt(donation);
    if (user.money < donationBig) {
      throw new InsufficientFundsError(Number(user.money), donation);
    }

    const walletMoney = await deductMoney(
      client,
      donorId,
      donationBig,
      "Wedding donation to the Church",
    );

    // Donate to charity pool as well
    await client.query(
      `UPDATE church_charity_pool
       SET total_donated = total_donated + $1, updated_at = NOW()
       WHERE id = 1`,
      [donationBig.toString()],
    );

    const churchDay = isChurchDay();
    const blessingExpires = new Date();
    blessingExpires.setUTCDate(blessingExpires.getUTCDate() + (30 - blessingExpires.getUTCDay()));
    blessingExpires.setUTCHours(23, 59, 59, 999);

    const marriageR = await client.query(
      `INSERT INTO marriages
         (player1_id, player2_id, proposal_id, ring_type_id,
          wedding_donation, donated_by, is_church_day_wedding,
          blessing_last_renewed, blessing_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, NOW(), $8)
       RETURNING *`,
      [
        p1,
        p2,
        proposalId,
        proposal.ring_type_id,
        donationBig.toString(),
        donorId,
        churchDay,
        blessingExpires,
      ],
    );

    // Mark proposal as used
    await client.query(`UPDATE marriage_proposals SET status = 'cancelled' WHERE id = $1`, [
      proposalId,
    ]);

    // Ring name lookup removed — not needed in ceremony response

    // Clear engaged status (now married)
    await client.query(`UPDATE users SET engaged_to = NULL WHERE id = ANY($1::int[])`, [[p1, p2]]);

    logger.info("[Church] Wedding ceremony", {
      p1,
      p2,
      donation,
      churchDay,
    });

    // Notify both players
    const [p1FbR, p2FbR] = await Promise.all([
      client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
        [p1],
      ),
      client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
        [p2],
      ),
    ]);
    // Ring name lookup — not needed after notification refactor
    // const ringNameR = await client.query(...)
    // const ringName = ringNameR.rows[0]?.name ?? "ring";

    if (p1FbR.rows[0] && p2FbR.rows[0]) {
      void notifyUser(p1, p1FbR.rows[0]?.firebase_uid ?? "", {
        type: "ceremony_completed",
        title: "Wedding Complete!",
        message: "You are now married! Congratulations!",
        link: "/church",
      });
      void notifyUser(p2, p2FbR.rows[0]?.firebase_uid ?? "", {
        type: "ceremony_completed",
        title: "Wedding Complete!",
        message: "You are now married! Congratulations!",
        link: "/church",
      });
    }

    return {
      marriage: marriageR.rows[0],
      walletMoney: walletMoney.toString(),
      message: churchDay
        ? `Blessed union! A Church Day wedding — may your love endure. Gift: $${donation.toLocaleString()}.`
        : `Married! Your union has been blessed. Wedding gift: $${donation.toLocaleString()}.`,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 11. MONTHLY BLESSING RENEWAL
// ─────────────────────────────────────────────────────────────

export async function renewBlessing(userId: number): Promise<{
  message: string;
  bothVisited: boolean;
  expires: string | null;
}> {
  return withTransaction(async (client) => {
    const marriage = await getActiveMarriage(client, userId);
    if (!marriage) {
      throw new ValidationError("You are not married. Find a partner first.");
    }

    // spouseId computed at usage site below

    const todayUTC = new Date().toISOString().slice(0, 10);

    // Check if we already logged this visit today
    await client.query<{ visited_today: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM marriages
         WHERE (player1_id = $1 OR player2_id = $1)
           AND status = 'active'
       ) AS visited_today`,
      [userId, todayUTC],
    );

    // Use a simpler "blessing visit" tracking
    // We track via a blessing_visits table concept
    // For now track in a JSON field or use marriages.blessing_last_renewed
    // Mark this player as visited today
    await client.query(
      `UPDATE marriages
       SET blessing_last_renewed = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [marriage.id],
    );

    // Check if spouse also visited today
    // We use a simple approach: if both last_renewed is today, both visited
    const spouseVisitR = await client.query<{ visited: boolean }>(
      `SELECT (blessing_last_renewed::date = CURRENT_DATE) AS visited
       FROM marriages WHERE id = $1`,
      [marriage.id],
    );

    const spouseVisited = spouseVisitR.rows[0]?.visited ?? false;

    if (spouseVisited) {
      // Both visited — grant blessing for next month
      const nextMonth = new Date();
      nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
      nextMonth.setUTCDate(1);
      nextMonth.setUTCHours(0, 0, 0, 0);

      await client.query(
        `UPDATE marriages
         SET blessing_expires_at = $2, updated_at = NOW()
         WHERE id = $1`,
        [marriage.id, nextMonth],
      );

      return {
        message:
          "Sacred Union renewed! Both of you have visited the Church. Your blessing is active for another month.",
        bothVisited: true,
        expires: nextMonth.toISOString(),
      };
    }

    return {
      message:
        "You have visited the Church. Your spouse must also visit today to renew the Sacred Union blessing.",
      bothVisited: false,
      expires: null,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 12. DIVORCE
// ─────────────────────────────────────────────────────────────

/**
 * fileDivorce — File a divorce proposal
 * Creates a 24-hour window for the spouse to accept or reject.
 *
 * Accept  → Settlement (no money, 1-day cooldown both)
 * Reject  → One-sided divorce (filer loses donation)
 * Ignore  → One-sided divorce after 24h (auto-processed by game tick)
 */
export async function fileDivorce(userId: number): Promise<{
  message: string;
  expiresAt: string;
  spouseName: string;
}> {
  return withTransaction(async (client) => {
    const marriage = await getActiveMarriage(client, userId);
    if (!marriage) throw new ValidationError("You are not married.");

    const spouseId = marriage.player1_id === userId ? marriage.player2_id : marriage.player1_id;

    // Check if already a pending proposal
    const existingR = await client.query(
      `SELECT id FROM divorce_proposals
       WHERE marriage_id = $1 AND status = 'pending' AND expires_at > NOW() LIMIT 1`,
      [marriage.id],
    );
    if (existingR.rows[0]) {
      throw new ValidationError(
        "A divorce proposal is already pending. Your spouse has 24 hours to respond.",
      );
    }

    const spouseR = await client.query<{ username: string; firebase_uid: string }>(
      `SELECT username, firebase_uid FROM users WHERE id = $1 LIMIT 1`,
      [spouseId],
    );
    const spouse = spouseR.rows[0]!;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // Create divorce proposal
    await client.query(
      `INSERT INTO divorce_proposals
         (marriage_id, filer_id, spouse_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [marriage.id, userId, spouseId, expiresAt],
    );

    // Notify spouse — they have 24h to respond
    const filerR = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    void notifyUser(spouseId, spouse.firebase_uid, {
      type: "divorced",
      title: "⚖️ Divorce Proposed",
      message: `${filerR.rows[0]?.username ?? "Your spouse"} has filed for divorce. You have 24 hours to accept (settlement) or reject (they pay the price).`,
      link: "/church",
      metadata: { marriageId: marriage.id, expiresAt: expiresAt.toISOString() },
    });

    logger.info("[Church] Divorce proposed", {
      userId,
      spouseId,
      marriageId: marriage.id,
      expiresAt,
    });

    return {
      message: `Divorce proposal sent to ${spouse.username}. They have 24 hours to accept or reject.`,
      expiresAt: expiresAt.toISOString(),
      spouseName: spouse.username,
    };
  });
}

/**
 * respondToDivorce — Spouse accepts or rejects the divorce proposal
 *
 * Accept  → Settlement: both agree, no money back, 1-day cooldown both
 * Reject  → One-sided divorce: filer loses donation, innocent gets it, 7-day filer cooldown
 */
export async function respondToDivorce(
  spouseId: number,
  response: "accept" | "reject",
): Promise<{
  message: string;
  payoutAmount?: string;
  payoutTo?: string;
}> {
  return withTransaction(async (client) => {
    // Find pending proposal for this spouse
    const proposalR = await client.query<{
      id: number;
      marriage_id: number;
      filer_id: number;
      expires_at: string;
    }>(
      `SELECT id, marriage_id, filer_id, expires_at
       FROM divorce_proposals
       WHERE spouse_id = $1 AND status = 'pending' AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [spouseId],
    );
    if (!proposalR.rows[0]) {
      throw new ValidationError("No pending divorce proposal found.");
    }
    const proposal = proposalR.rows[0];

    // Get marriage
    const marriageR = await client.query<{
      id: number;
      player1_id: number;
      player2_id: number;
      wedding_donation: string;
      wedding_date: string;
    }>(
      `SELECT id, player1_id, player2_id, wedding_donation::text
       FROM marriages WHERE id = $1 FOR UPDATE`,
      [proposal.marriage_id],
    );
    if (!marriageR.rows[0]) throw new NotFoundError("Marriage");
    const marriage = marriageR.rows[0];
    const donation = BigInt(marriage.wedding_donation);
    const filerId = proposal.filer_id;

    // Mark proposal responded
    await client.query(
      `UPDATE divorce_proposals
       SET status = $2, responded_at = NOW()
       WHERE id = $1`,
      [proposal.id, response === "accept" ? "accepted" : "rejected"],
    );

    // Clear engaged status
    await client.query(
      `UPDATE users SET engaged_to = NULL
       WHERE id = ANY($1::int[])`,
      [[filerId, spouseId]],
    );

    if (response === "accept") {
      // SETTLEMENT — no money back, 1-day cooldown both
      await client.query(
        `UPDATE marriages
         SET status = 'divorced', divorced_by = NULL,
             divorce_date = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [marriage.id],
      );

      const cooldown = new Date(Date.now() + 86_400_000); // 1 day
      for (const pid of [filerId, spouseId]) {
        await client.query(
          `INSERT INTO divorce_cooldowns (user_id, marriage_id, can_remarry_at)
           VALUES ($1, $2, $3)`,
          [pid, marriage.id, cooldown],
        );
      }

      // Notify filer
      const filerFbR = await client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1`,
        [filerId],
      );
      const spouseNameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1`,
        [spouseId],
      );
      if (filerFbR.rows[0]) {
        void notifyUser(filerId, filerFbR.rows[0].firebase_uid, {
          type: "divorced",
          title: "⚖️ Settlement Accepted",
          message: `${spouseNameR.rows[0]?.username ?? "Your spouse"} accepted the settlement. Marriage dissolved. 1-day cooldown.`,
          link: "/church",
        });
      }

      logger.info("[Church] Settlement accepted", { filerId, spouseId, marriageId: marriage.id });

      return {
        message:
          "Settlement accepted. Marriage dissolved by mutual agreement. No funds returned. 1-day cooldown for both.",
      };
    } else {
      // ONE-SIDED DIVORCE — filer loses donation, spouse gets it
      const lastSeenR = await client.query<{ last_seen_at: string | null }>(
        `SELECT last_seen_at FROM users WHERE id = $1 LIMIT 1`,
        [spouseId],
      );
      const lastSeen = lastSeenR.rows[0]?.last_seen_at;
      const thirtyDays = 30 * 24 * 60 * 60 * 1000;
      const isActive = lastSeen && Date.now() - new Date(lastSeen).getTime() < thirtyDays;

      if (donation > 0n && isActive) {
        await client.query(
          `UPDATE users SET money = money + $2, updated_at = NOW() WHERE id = $1`,
          [spouseId, donation.toString()],
        );
      }

      await client.query(
        `UPDATE marriages
         SET status = 'divorced', divorced_by = $2,
             divorce_date = NOW(),
             divorce_payout_to = $3,
             divorce_payout_amount = $4,
             updated_at = NOW()
         WHERE id = $1`,
        [marriage.id, filerId, spouseId, donation.toString()],
      );

      // 7-day cooldown for filer only
      const filerCooldown = new Date(Date.now() + 7 * 86_400_000);
      await client.query(
        `INSERT INTO divorce_cooldowns (user_id, marriage_id, can_remarry_at)
         VALUES ($1, $2, $3)`,
        [filerId, marriage.id, filerCooldown],
      );

      // Notify filer
      const filerFbR = await client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1`,
        [filerId],
      );
      const spouseNameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1`,
        [spouseId],
      );
      if (filerFbR.rows[0]) {
        void notifyUser(filerId, filerFbR.rows[0].firebase_uid, {
          type: "divorced",
          title: "💔 Divorce Rejected",
          message: `${spouseNameR.rows[0]?.username ?? "Your spouse"} rejected the settlement. One-sided divorce processed. You lost $${donation.toLocaleString()}.`,
          link: "/church",
        });
      }

      logger.info("[Church] Divorce rejected → one-sided", {
        filerId,
        spouseId,
        donation: donation.toString(),
      });

      return {
        message: `Divorce processed. ${isActive ? `$${donation.toLocaleString()} transferred to your spouse.` : "Spouse inactive — funds kept by the church."}`,
        payoutAmount: donation.toString(),
        payoutTo: spouseId.toString(),
      };
    }
  });
}

/**
 * processExpiredDivorceProposals — game tick
 * Any pending proposal older than 24h → auto one-sided divorce
 */
export async function processExpiredDivorceProposals(): Promise<{ processed: number }> {
  const r = await pool.query<{
    id: number;
    marriage_id: number;
    filer_id: number;
    spouse_id: number;
  }>(
    `UPDATE divorce_proposals SET status = 'expired'
     WHERE status = 'pending' AND expires_at <= NOW()
     RETURNING id, marriage_id, filer_id, spouse_id`,
  );

  let processed = 0;
  for (const row of r.rows) {
    try {
      // Auto-process as one-sided divorce (filer loses donation)
      await withTransaction(async (client) => {
        const mR = await client.query<{
          id: number;
          player1_id: number;
          player2_id: number;
          wedding_donation: string;
          wedding_date: string;
        }>(
          `SELECT id, player1_id, player2_id, wedding_donation::text
           FROM marriages WHERE id = $1 AND status = 'active' FOR UPDATE`,
          [row.marriage_id],
        );
        if (!mR.rows[0]) return;
        const m = mR.rows[0];
        const donation = BigInt(m.wedding_donation);
        const spouseId = row.spouse_id;

        // Check spouse activity
        const lsR = await client.query<{ last_seen_at: string | null }>(
          `SELECT last_seen_at FROM users WHERE id = $1`,
          [spouseId],
        );
        const isActive =
          lsR.rows[0]?.last_seen_at &&
          Date.now() - new Date(lsR.rows[0].last_seen_at).getTime() < 30 * 86_400_000;

        if (donation > 0n && isActive) {
          await client.query(`UPDATE users SET money = money + $2 WHERE id = $1`, [
            spouseId,
            donation.toString(),
          ]);
        }

        await client.query(
          `UPDATE marriages SET status = 'divorced',
             divorced_by = $2, divorce_date = NOW(), updated_at = NOW()
           WHERE id = $1`,
          [m.id, row.filer_id],
        );

        await client.query(`UPDATE users SET engaged_to = NULL WHERE id = ANY($1::int[])`, [
          [row.filer_id, spouseId],
        ]);

        const filerCooldown = new Date(Date.now() + 7 * 86_400_000);
        await client.query(
          `INSERT INTO divorce_cooldowns (user_id, marriage_id, can_remarry_at)
           VALUES ($1, $2, $3)`,
          [row.filer_id, m.id, filerCooldown],
        );

        // Notify both
        const [filerFbR, spouseFbR] = await Promise.all([
          client.query<{ firebase_uid: string }>(`SELECT firebase_uid FROM users WHERE id = $1`, [
            row.filer_id,
          ]),
          client.query<{ firebase_uid: string }>(`SELECT firebase_uid FROM users WHERE id = $1`, [
            spouseId,
          ]),
        ]);

        if (filerFbR.rows[0]) {
          void notifyUser(row.filer_id, filerFbR.rows[0].firebase_uid, {
            type: "divorced",
            title: "💔 Divorce Finalized",
            message:
              "Your spouse did not respond within 24 hours. Divorce processed automatically.",
            link: "/church",
          });
        }
        if (spouseFbR.rows[0]) {
          void notifyUser(spouseId, spouseFbR.rows[0].firebase_uid, {
            type: "divorced",
            title: "💔 Divorce Finalized",
            message:
              "You did not respond to the divorce proposal. It has been processed automatically.",
            link: "/church",
          });
        }
      });
      processed++;
    } catch {
      /* non-fatal */
    }
  }

  if (processed > 0) {
    logger.info("[Church] Expired divorce proposals processed", { count: processed });
  }
  return { processed };
}

export async function checkHoneymoon(userId: number): Promise<{
  eligible: boolean;
  completed: boolean;
  bothInHawaii: boolean;
  spouseInHawaii: boolean;
  message: string;
  monthlyActive?: boolean;
}> {
  const marriage = await pool
    .query<{
      id: number;
      player1_id: number;
      player2_id: number;
      honeymoon_completed: boolean;
      honeymoon_completed_at: string | null;
    }>(
      `SELECT id, player1_id, player2_id, honeymoon_completed, honeymoon_completed_at
     FROM marriages
     WHERE (player1_id = $1 OR player2_id = $1) AND status = 'active' LIMIT 1`,
      [userId],
    )
    .then((r) => r.rows[0]);

  if (!marriage) {
    return {
      eligible: false,
      completed: false,
      bothInHawaii: false,
      spouseInHawaii: false,
      message: "You are not married.",
    };
  }

  const spouseId = marriage.player1_id === userId ? marriage.player2_id : marriage.player1_id;

  // Check if both are in Hawaii
  const travelR = await pool.query<{ id: number; current_city: string }>(
    `SELECT id, current_city FROM users
     WHERE id = ANY($1::int[])`,
    [[userId, spouseId]],
  );

  const myCity = travelR.rows.find((r) => r.id === userId)?.current_city ?? "undercity";
  const spouseCity = travelR.rows.find((r) => r.id === spouseId)?.current_city ?? "undercity";

  const meInHawaii = myCity.toLowerCase().includes("hawaii");
  const spouseInHawaii = spouseCity.toLowerCase().includes("hawaii");
  const bothInHawaii = meInHawaii && spouseInHawaii;

  // First honeymoon
  if (!marriage.honeymoon_completed && bothInHawaii) {
    await pool.query(
      `UPDATE marriages
       SET honeymoon_completed    = TRUE,
           honeymoon_completed_at = NOW(),
           updated_at             = NOW()
       WHERE id = $1`,
      [marriage.id],
    );

    logger.info("[Church] Honeymoon completed (first time)", {
      marriageId: marriage.id,
      userId,
      spouseId,
    });

    return {
      eligible: true,
      completed: true,
      bothInHawaii: true,
      spouseInHawaii: true,
      message: "🌺 Honeymoon in Paradise! First honeymoon merit unlocked for both of you!",
    };
  }

  // Monthly renewal: both in Hawaii same UTC day → +5% XP
  if (marriage.honeymoon_completed && bothInHawaii) {
    const today = new Date().toISOString().slice(0, 10);
    const lastCompleted = marriage.honeymoon_completed_at?.slice(0, 10);

    if (lastCompleted !== today) {
      await pool.query(
        `UPDATE marriages
         SET honeymoon_completed_at = NOW(),
             updated_at             = NOW()
         WHERE id = $1`,
        [marriage.id],
      );

      logger.info("[Church] Honeymoon monthly renewal", {
        marriageId: marriage.id,
        userId,
        spouseId,
      });

      return {
        eligible: true,
        completed: true,
        bothInHawaii: true,
        spouseInHawaii: true,
        monthlyActive: true,
        message: "🌺 Monthly honeymoon renewal! Both of you get +5% XP for 30 days.",
      };
    }

    return {
      eligible: true,
      completed: true,
      bothInHawaii: true,
      spouseInHawaii: true,
      monthlyActive: false,
      message: "Already renewed this month. Come back next month!",
    };
  }

  // Not both in Hawaii
  if (!meInHawaii) {
    return {
      eligible: marriage.honeymoon_completed,
      completed: marriage.honeymoon_completed,
      bothInHawaii: false,
      spouseInHawaii,
      message: spouseInHawaii
        ? "Your spouse is in Hawaii! Travel there to complete your honeymoon."
        : "Both of you need to travel to Hawaii. Visit the Honeymoon page there.",
    };
  }

  return {
    eligible: true,
    completed: marriage.honeymoon_completed,
    bothInHawaii: false,
    spouseInHawaii: false,
    message: "You are in Hawaii! Your spouse needs to travel here too.",
  };
}

// ─────────────────────────────────────────────────────────────
// 14. PUBLIC MARRIAGE RECORDS
// ─────────────────────────────────────────────────────────────

export async function getMarriageRecords(
  limit = 20,
  offset = 0,
): Promise<{ records: unknown[]; total: number }> {
  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM marriages`),
    pool.query(`SELECT * FROM church_marriage_records LIMIT $1 OFFSET $2`, [limit, offset]),
  ]);

  return {
    records: rowsR.rows,
    total: countR.rows[0]?.total ?? 0,
  };
}

export async function getMarriageById(marriageId: number): Promise<unknown> {
  const r = await pool.query(`SELECT * FROM church_marriage_records WHERE marriage_id = $1`, [
    marriageId,
  ]);
  if (!r.rows[0]) throw new NotFoundError("Marriage record");
  return r.rows[0];
}

// ─────────────────────────────────────────────────────────────
// 15. HANDLE DEATH/BAN — transfer donations to survivor
// Called by admin ban system when permanently banning a user
// ─────────────────────────────────────────────────────────────

export async function handlePlayerDeath(
  deceasedUserId: number,
): Promise<{ survivorPaid: boolean; amount: string }> {
  return withTransaction(async (client) => {
    // Find active marriage
    const marriageR = await client.query<{
      id: number;
      player1_id: number;
      player2_id: number;
      wedding_donation: string;
      wedding_date: string;
    }>(
      `SELECT id, player1_id, player2_id, wedding_donation::text
       FROM marriages
       WHERE (player1_id = $1 OR player2_id = $1)
         AND status = 'active'
       LIMIT 1`,
      [deceasedUserId],
    );

    if (!marriageR.rows[0]) return { survivorPaid: false, amount: "0" };

    const marriage = marriageR.rows[0];
    const survivorId =
      marriage.player1_id === deceasedUserId ? marriage.player2_id : marriage.player1_id;

    const donation = BigInt(marriage.wedding_donation);

    // Survivor receives full donation (both players contributed)
    if (donation > 0n) {
      await creditMoney(
        client,
        survivorId,
        donation,
        "Marriage settlement — your spouse has passed away",
      );

      logger.info("[Church] Death settlement paid to survivor", {
        deceasedUserId,
        survivorId,
        amount: donation.toString(),
      });
    }

    // Calculate days of marriage to carry forward for merits
    const daysMarried = Math.floor(
      (Date.now() - new Date(marriage.wedding_date).getTime()) / 86_400_000,
    );

    // Mark marriage as widowed
    await client.query(
      `UPDATE marriages
       SET status     = 'widowed',
           updated_at = NOW()
       WHERE id = $1`,
      [marriage.id],
    );

    // Set mourning period (1 day) + carry over marriage days for merits
    const mourningUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await client.query(
      `UPDATE users
       SET mourning_until         = $2,
           carried_marriage_days  = carried_marriage_days + $3,
           updated_at             = NOW()
       WHERE id = $1`,
      [survivorId, mourningUntil, daysMarried],
    );

    logger.info("[Church] Carried marriage days for merit", {
      survivorId,
      daysMarried,
    });

    return { survivorPaid: donation > 0n, amount: donation.toString() };
  });
}

// ─────────────────────────────────────────────────────────────
// 16. GANG SUNDAY MASS
// All gang members attend on same Sunday → +10% crime income for week
// Absent members can be forgiven by majority vote
// ─────────────────────────────────────────────────────────────

export async function attendSundayMass(userId: number): Promise<{
  message: string;
  gangId: number | null;
  attendedCount: number;
  totalMembers: number;
  buffActivated: boolean;
}> {
  if (!isChurchDay()) {
    throw new ValidationError("Sunday Mass only happens on Sundays (UTC). Come back then.");
  }

  return withTransaction(async (client) => {
    // Find gang
    const gangR = await client.query<{ gang_id: number; member_count: number }>(
      `SELECT gm.gang_id,
              (SELECT COUNT(*)::int FROM gang_members WHERE gang_id = gm.gang_id) AS member_count
       FROM gang_members gm WHERE gm.user_id = $1 LIMIT 1`,
      [userId],
    );

    if (!gangR.rows[0]) {
      throw new ValidationError("You must be in a gang to attend Sunday Mass.");
    }

    const { gang_id, member_count } = gangR.rows[0];

    // Record attendance
    await client.query(
      `INSERT INTO gang_sunday_mass (gang_id, user_id, sunday_date)
       VALUES ($1, $2, CURRENT_DATE)
       ON CONFLICT (gang_id, user_id, sunday_date) DO NOTHING`,
      [gang_id, userId],
    );

    // Count today's attendance (including forgiven)
    const attendR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM gang_sunday_mass
       WHERE gang_id = $1 AND sunday_date = CURRENT_DATE`,
      [gang_id],
    );
    const attendedCount = attendR.rows[0]?.count ?? 0;

    // Check if 90%+ attendance achieved
    const threshold = Math.ceil(member_count * 0.9);
    const buffActivated = attendedCount >= threshold;

    if (buffActivated) {
      // Check if buff already granted this week
      const weekStart = new Date();
      weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay());
      const weekStartStr = weekStart.toISOString().slice(0, 10);
      const weekEnd = new Date(weekStart);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);

      await client.query(
        `INSERT INTO gang_weekly_buffs
           (gang_id, buff_type, buff_value, week_start, week_end)
         VALUES ($1, 'crime_income_bonus', 0.10, $2::date, $3::date)
         ON CONFLICT (gang_id, buff_type, week_start) DO NOTHING`,
        [gang_id, weekStartStr, weekEnd.toISOString().slice(0, 10)],
      );

      logger.info("[Church] Gang Sunday Mass complete — buff activated", {
        gang_id,
        attendedCount,
        member_count,
      });
    }

    return {
      message: buffActivated
        ? `🙏 Sunday Mass complete! All ${attendedCount}/${member_count} members attended. +10% crime income this week!`
        : `You attended Sunday Mass. ${attendedCount}/${member_count} members so far. Need ${threshold} for the blessing.`,
      gangId: gang_id,
      attendedCount,
      totalMembers: member_count,
      buffActivated,
    };
  });
}

export async function forgiveMassAbsence(
  leaderId: number,
  targetUserId: number,
): Promise<{ message: string }> {
  if (!isChurchDay()) {
    throw new ValidationError("Can only forgive absences on Sundays.");
  }

  return withTransaction(async (client) => {
    // Verify leader is in same gang and has leader/co-leader role
    const leaderR = await client.query<{ gang_id: number; role: string }>(
      `SELECT gang_id, role FROM gang_members WHERE user_id = $1 LIMIT 1`,
      [leaderId],
    );
    if (!leaderR.rows[0]) throw new ValidationError("You are not in a gang.");
    const { gang_id, role } = leaderR.rows[0];

    if (role !== "leader" && role !== "co-leader") {
      throw new ValidationError("Only gang leaders can forgive absences.");
    }

    // Verify target is in same gang
    const targetR = await client.query<{ user_id: number }>(
      `SELECT user_id FROM gang_members WHERE user_id = $1 AND gang_id = $2 LIMIT 1`,
      [targetUserId, gang_id],
    );
    if (!targetR.rows[0]) throw new ValidationError("This player is not in your gang.");

    // Mark as forgiven (insert attendance record with forgiven flag)
    await client.query(
      `INSERT INTO gang_sunday_mass (gang_id, user_id, sunday_date, forgiven, forgiven_by)
       VALUES ($1, $2, CURRENT_DATE, TRUE, $3)
       ON CONFLICT (gang_id, user_id, sunday_date)
       DO UPDATE SET forgiven = TRUE, forgiven_by = $3`,
      [gang_id, targetUserId, leaderId],
    );

    logger.info("[Church] Gang member absence forgiven", {
      leaderId,
      targetUserId,
      gang_id,
    });

    return { message: "Absence forgiven. Their spirit was with us." };
  });
}

export async function getSundayMassStatus(userId: number): Promise<{
  isChurchDay: boolean;
  inGang: boolean;
  attended: boolean;
  gangId: number | null;
  attendedCount: number;
  totalMembers: number;
  threshold: number;
  buffActive: boolean;
}> {
  const today = new Date().toISOString().slice(0, 10);

  const gangR = await pool.query<{ gang_id: number }>(
    `SELECT gang_id FROM gang_members WHERE user_id = $1 LIMIT 1`,
    [userId],
  );

  if (!gangR.rows[0]) {
    return {
      isChurchDay: isChurchDay(),
      inGang: false,
      attended: false,
      gangId: null,
      attendedCount: 0,
      totalMembers: 0,
      threshold: 0,
      buffActive: false,
    };
  }

  const gang_id = gangR.rows[0].gang_id;

  const [memberR, attendR, myAttendR, buffR] = await Promise.all([
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM gang_members WHERE gang_id = $1`,
      [gang_id],
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM gang_sunday_mass
       WHERE gang_id = $1 AND sunday_date = $2::date`,
      [gang_id, today],
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM gang_sunday_mass
       WHERE gang_id = $1 AND user_id = $2 AND sunday_date = $3::date`,
      [gang_id, userId, today],
    ),
    pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM gang_weekly_buffs
       WHERE gang_id = $1 AND buff_type = 'crime_income_bonus'
         AND week_end >= CURRENT_DATE`,
      [gang_id],
    ),
  ]);

  const totalMembers = memberR.rows[0]?.count ?? 0;
  const attendedCount = attendR.rows[0]?.count ?? 0;
  const threshold = Math.ceil(totalMembers * 0.9);

  return {
    isChurchDay: isChurchDay(),
    inGang: true,
    attended: (myAttendR.rows[0]?.count ?? 0) > 0,
    gangId: gang_id,
    attendedCount,
    totalMembers,
    threshold,
    buffActive: (buffR.rows[0]?.count ?? 0) > 0,
  };
}

// ─────────────────────────────────────────────────────────────
// 17. SETTLEMENT — Mutual divorce agreement
// Both players agree → no money back → 1 day cooldown
// ─────────────────────────────────────────────────────────────

export async function agreeToSettlement(userId: number): Promise<{
  message: string;
  bothAgreed: boolean;
  cooldownUntil?: string;
}> {
  return withTransaction(async (client) => {
    const marriage = await getActiveMarriage(client, userId);
    if (!marriage) throw new ValidationError("You are not married.");

    const spouseId = marriage.player1_id === userId ? marriage.player2_id : marriage.player1_id;

    // Get or create settlement record
    let settlementR = await client.query<{
      id: number;
      player1_agreed: boolean;
      player2_agreed: boolean;
    }>(
      `SELECT id, player1_agreed, player2_agreed FROM marriage_settlements
       WHERE marriage_id = $1 LIMIT 1`,
      [marriage.id],
    );

    if (!settlementR.rows[0]) {
      settlementR = await client.query(
        `INSERT INTO marriage_settlements (marriage_id) VALUES ($1) RETURNING *`,
        [marriage.id],
      );
    }

    const settlement = settlementR.rows[0];
    const isPlayer1 = marriage.player1_id === userId;
    const colToSet = isPlayer1 ? "player1_agreed" : "player2_agreed";
    const timeCol = isPlayer1 ? "player1_agreed_at" : "player2_agreed_at";

    await client.query(
      `UPDATE marriage_settlements
       SET ${colToSet} = TRUE, ${timeCol} = NOW()
       WHERE id = $1`,
      [settlement.id],
    );

    const bothAgreed = isPlayer1 ? settlement.player2_agreed : settlement.player1_agreed;

    if (bothAgreed) {
      // Complete settlement — no money returned, 1-day cooldown
      await client.query(
        `UPDATE marriages
         SET status        = 'divorced',
             divorced_by   = $2,
             divorce_date  = NOW(),
             updated_at    = NOW()
         WHERE id = $1`,
        [marriage.id, userId],
      );

      await client.query(`UPDATE marriage_settlements SET completed_at = NOW() WHERE id = $1`, [
        settlement.id,
      ]);

      // 1-day cooldown for BOTH players
      const cooldown = new Date(Date.now() + 86_400_000);
      for (const pid of [userId, spouseId]) {
        await client.query(
          `INSERT INTO divorce_cooldowns (user_id, marriage_id, can_remarry_at)
           VALUES ($1, $2, $3)`,
          [pid, marriage.id, cooldown],
        );
      }

      // Notify spouse
      const spouseFbR = await client.query<{ firebase_uid: string }>(
        `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`,
        [spouseId],
      );
      const filerNameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      );
      if (spouseFbR.rows[0] && filerNameR.rows[0]) {
        void notifyUser(spouseId, spouseFbR.rows[0]?.firebase_uid ?? "", {
          type: "divorced",
          title: "Settlement Accepted",
          message: "Your marriage has been dissolved by mutual agreement.",
          link: "/church",
        });
      }

      logger.info("[Church] Settlement completed", { userId, spouseId, marriageId: marriage.id });

      return {
        message:
          "Settlement agreed. Marriage dissolved by mutual consent. No funds returned. 1-day cooldown before remarrying.",
        bothAgreed: true,
        cooldownUntil: cooldown.toISOString(),
      };
    }

    // Notify spouse that you've agreed
    const spouseFbR = await client.query<{ firebase_uid: string; username: string }>(
      `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
      [spouseId],
    );
    if (spouseFbR.rows[0]) {
      void notifyUser(spouseId, spouseFbR.rows[0].firebase_uid, {
        type: "system",
        title: "⚖️ Settlement Proposed",
        message:
          "Your spouse has agreed to a settlement. Visit the church to agree and dissolve the marriage.",
        link: "/church",
      });
    }

    return {
      message: "You have agreed to settlement. Waiting for your spouse to agree.",
      bothAgreed: false,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 18. VETERAN SUPPORT PROGRAM
// Veterans (>31 days) can sponsor a newbie's (<31 days) marriage
// Pay for ring + minimum donation
// ─────────────────────────────────────────────────────────────

export async function sponsorMarriage(
  veteranId: number,
  newbieUsername: string,
  ringSlug: string,
  donationAmount: number,
): Promise<{
  message: string;
  walletMoney: string;
}> {
  return withTransaction(async (client) => {
    // Verify veteran status (>31 days old)
    const vetR = await client.query<{
      id: number;
      username: string;
      money: string;
      created_at: string;
    }>(
      `SELECT id, username, money::text, created_at
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [veteranId],
    );
    if (!vetR.rows[0]) throw new NotFoundError("User");
    const vet = vetR.rows[0];

    const accountAge = Date.now() - new Date(vet.created_at).getTime();
    const thirtyOneDays = 31 * 24 * 60 * 60 * 1000;
    if (accountAge < thirtyOneDays) {
      throw new ValidationError(
        "You must have an account older than 31 days to be a veteran sponsor.",
      );
    }

    // Find newbie
    const newbieR = await client.query<{
      id: number;
      username: string;
      created_at: string;
    }>(
      `SELECT id, username, created_at FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [newbieUsername],
    );
    if (!newbieR.rows[0]) throw new NotFoundError("Player");
    const newbie = newbieR.rows[0];

    const newbieAge = Date.now() - new Date(newbie.created_at).getTime();
    if (newbieAge >= thirtyOneDays) {
      throw new ValidationError(`${newbie.username} is not a newbie (account older than 31 days).`);
    }

    // Get ring cost
    const ringR = await client.query<{ id: number; cost: string; name: string }>(
      `SELECT id, cost::text, name FROM ring_types WHERE slug = $1 LIMIT 1`,
      [ringSlug],
    );
    if (!ringR.rows[0]) throw new ValidationError("Invalid ring type.");
    const ring = ringR.rows[0];
    const ringCost = BigInt(ring.cost);

    // Donation minimum $10,000
    if (donationAmount < 10_000) {
      throw new ValidationError("Minimum sponsorship donation is $10,000.");
    }
    const donBig = BigInt(donationAmount);
    const totalCost = ringCost + donBig;

    if (BigInt(vet.money) < totalCost) {
      throw new ValidationError(
        `Total cost: $${totalCost.toLocaleString()} (ring $${ringCost.toLocaleString()} + donation $${donBig.toLocaleString()}). You have $${vet.money}.`,
      );
    }

    // Deduct from veteran
    const afterR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [veteranId, totalCost.toString()],
    );

    await client.query(
      `INSERT INTO bank_transactions
         (user_id, type, amount, balance_before, balance_after, description)
       VALUES ($1, 'item_use', $2, $3, $4, $5)`,
      [
        veteranId,
        totalCost.toString(),
        vet.money,
        afterR.rows[0]!.money,
        `Veteran sponsorship: ${ring.name} + $${donationAmount.toLocaleString()} for ${newbie.username}`,
      ],
    );

    logger.info("[Church] Veteran sponsorship", {
      veteranId,
      newbieId: newbie.id,
      ring: ringSlug,
      donation: donationAmount,
    });

    return {
      message: `You sponsored ${newbie.username}'s marriage with a ${ring.name} and $${donationAmount.toLocaleString()} donation. You're a true veteran.`,
      walletMoney: afterR.rows[0]!.money,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 19. SOLO BLESSING FOR WIDOWED PLAYERS
// If spouse dies (real life), widowed player gets permanent solo blessing
// Same as marriage blessing: +10% crime, +5% XP
// ─────────────────────────────────────────────────────────────

export async function activateSoloBlessing(userId: number): Promise<{ message: string }> {
  return withTransaction(async (client) => {
    // Check if widowed
    const marriageR = await client.query<{ status: string }>(
      `SELECT status FROM marriages
       WHERE (player1_id = $1 OR player2_id = $1)
         AND status = 'widowed'
       LIMIT 1`,
      [userId],
    );
    if (!marriageR.rows[0]) {
      throw new ValidationError("Solo blessing is only available for widowed players.");
    }

    const blessingExpires = new Date();
    blessingExpires.setUTCMonth(blessingExpires.getUTCMonth() + 1);
    blessingExpires.setUTCDate(1);

    await client.query(
      `UPDATE users
       SET solo_blessing_active     = TRUE,
           solo_blessing_expires_at = $2,
           updated_at               = NOW()
       WHERE id = $1`,
      [userId, blessingExpires],
    );

    logger.info("[Church] Solo blessing activated", { userId });

    return {
      message: "Solo Sacred Union blessing activated. +10% crime rewards, +5% XP. Renews monthly.",
    };
  });
}

export async function renewSoloBlessing(
  userId: number,
): Promise<{ message: string; expires: string }> {
  const userR = await pool.query<{
    solo_blessing_active: boolean;
  }>(`SELECT solo_blessing_active FROM users WHERE id = $1 LIMIT 1`, [userId]);
  if (!userR.rows[0]?.solo_blessing_active) {
    throw new ValidationError("You don't have an active solo blessing.");
  }

  const newExpiry = new Date();
  newExpiry.setUTCMonth(newExpiry.getUTCMonth() + 1);
  newExpiry.setUTCDate(1);

  await pool.query(
    `UPDATE users
     SET solo_blessing_expires_at = $2, updated_at = NOW()
     WHERE id = $1`,
    [userId, newExpiry],
  );

  return {
    message: "Solo blessing renewed for another month.",
    expires: newExpiry.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────
// 20. WEDDING ANNIVERSARY — 1 week Citizen status for both
// Called by game tick daily
// ─────────────────────────────────────────────────────────────

export async function processAnniversaries(): Promise<{ celebrated: number }> {
  // Find marriages where today is the anniversary
  const today = new Date();
  const month = today.getUTCMonth() + 1; // 1-12
  const day = today.getUTCDate();

  const r = await pool.query<{
    id: number;
    player1_id: number;
    player2_id: number;
  }>(
    `SELECT id, player1_id, player2_id FROM marriages
     WHERE status = 'active'
       AND EXTRACT(MONTH FROM wedding_date) = $1
       AND EXTRACT(DAY FROM wedding_date) = $2
       AND wedding_date < NOW() - INTERVAL '1 year'`,
    [month, day],
  );

  let celebrated = 0;

  for (const marriage of r.rows) {
    // Grant 1 week of Citizen status to both
    for (const pid of [marriage.player1_id, marriage.player2_id]) {
      await pool.query(
        `UPDATE users
         SET user_tier       = CASE WHEN user_tier = 'player' THEN 'citizen' ELSE user_tier END,
             tier_expires_at = GREATEST(
               COALESCE(tier_expires_at, NOW()),
               NOW()
             ) + INTERVAL '7 days',
             updated_at      = NOW()
         WHERE id = $1 AND user_tier != 'contributor'`,
        [pid],
      );
    }
    celebrated++;

    logger.info("[Church] Anniversary celebrated", {
      marriageId: marriage.id,
      player1: marriage.player1_id,
      player2: marriage.player2_id,
    });
  }

  if (celebrated > 0) {
    logger.info("[Church] Anniversaries processed", { count: celebrated });
  }

  return { celebrated };
}
