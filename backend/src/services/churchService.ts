/**
 * churchService.ts
 *
 * Handles all Church mechanics:
 *   1. Confession          — trust score boost (24h cooldown)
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
import { PoolClient }            from "pg";
import {
  ValidationError,
  NotFoundError,
  InsufficientFundsError,
} from "../utils/errors";
import { logger }        from "../utils/logger";
import { Notifications } from "./notificationService";

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

const CONFESSION_COST_MIN      = 5_000;
const CONFESSION_TRUST_GAIN    = 3;        // trust points per confession
const CONFESSION_COOLDOWN_H    = 24;

const ATTACK_REVEAL_COST       = 25_000;
const ATTACK_REVEAL_CHANCE     = 0.65;     // 65% chance of successful reveal

const TITHE_MIN                = 1_000;
const TITHE_HAPPINESS_MULT     = 1.5;

const JAIL_PRAYER_COST         = 10_000;
const JAIL_PRAYER_BASE_CHANCE  = 0.05;    // 5%
const JAIL_PRAYER_CHANCE_STEP  = 0.02;    // +2% per fail
const JAIL_PRAYER_MAX_CHANCE   = 0.25;    // 25% cap
const JAIL_PRAYER_COOLDOWN_MIN = 10;      // 10 minute cooldown

const CHARITY_THRESHOLD        = 100_000_000n; // $100M
const CHARITY_BUFF_HOURS       = 48;

const ABSOLUTION_FEE_PCT       = 0.25;    // pay 25% of bounty
const ABSOLUTION_REDUCTION_PCT = 0.50;    // bounty cut by 50%

const WEDDING_DONATION_MIN     = 10_000;
const WEDDING_DONATION_MAX     = 1_000_000_000;
const DIVORCE_COOLDOWN_DAYS    = 7;
const MOURNING_PERIOD_DAYS     = 1;
const PROPOSAL_EXPIRY_DAYS     = 7;

const BLESSING_CRIME_BONUS     = 0.10;    // +10% crime rewards
const BLESSING_XP_BONUS        = 0.05;    // +5% XP

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function isChurchDay(): boolean {
  // Church Day = every Sunday (UTC)
  return new Date().getUTCDay() === 0;
}

async function getUserRow(
  client: PoolClient,
  userId: number
): Promise<{
  id: number; username: string; money: bigint;
  jail_until: string | null; federal_jail_until: string | null;
  hospital_until: string | null; trust_score: number;
  happiness: number; mourning_until: string | null;
}> {
  const r = await client.query<{
    id: number; username: string; money: string;
    jail_until: string | null; federal_jail_until: string | null;
    hospital_until: string | null; trust_score: number;
    happiness: number; mourning_until: string | null;
  }>(
    `SELECT id, username, money::text, jail_until, federal_jail_until,
            hospital_until, trust_score, happiness, mourning_until
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId]
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return { ...r.rows[0], money: BigInt(r.rows[0].money) };
}

async function getActiveMarriage(
  client: PoolClient,
  userId: number
): Promise<{
  id: number; player1_id: number; player2_id: number;
  wedding_donation: bigint; ring_type_id: number;
  blessing_last_renewed: string | null;
  status: string;
} | null> {
  const r = await client.query<{
    id: number; player1_id: number; player2_id: number;
    wedding_donation: string; ring_type_id: number;
    blessing_last_renewed: string | null;
    status: string;
  }>(
    `SELECT id, player1_id, player2_id, wedding_donation::text,
            ring_type_id, blessing_last_renewed, status
     FROM marriages
     WHERE (player1_id = $1 OR player2_id = $1)
       AND status = 'active' LIMIT 1`,
    [userId]
  );
  if (!r.rows[0]) return null;
  return { ...r.rows[0], wedding_donation: BigInt(r.rows[0].wedding_donation) };
}

async function deductMoney(
  client: PoolClient,
  userId: number,
  amount: bigint,
  description: string
): Promise<bigint> {
  const r = await client.query<{ money: string }>(
    `UPDATE users SET money = money - $2, updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING money::text AS money`,
    [userId, amount.toString()]
  );
  if (!r.rows[0]) throw new NotFoundError("User");

  await client.query(
    `INSERT INTO bank_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, 'item_use', $2, $2 + $3::bigint, $3::bigint, $4)`,
    [userId, amount.toString(),
     r.rows[0].money,
     description]
  );

  return BigInt(r.rows[0].money);
}

async function creditMoney(
  client: PoolClient,
  userId: number,
  amount: bigint,
  description: string
): Promise<bigint> {
  const r = await client.query<{ money: string }>(
    `UPDATE users SET money = money + $2, updated_at = NOW()
     WHERE id = $1
     RETURNING money::text AS money`,
    [userId, amount.toString()]
  );
  if (!r.rows[0]) throw new NotFoundError("User");

  await client.query(
    `INSERT INTO bank_transactions
       (user_id, type, amount, balance_before, balance_after, description)
     VALUES ($1, 'admin_adjust', $2, $3::bigint - $2::bigint, $3::bigint, $4)`,
    [userId, amount.toString(), r.rows[0].money, description]
  );

  return BigInt(r.rows[0].money);
}

// ─────────────────────────────────────────────────────────────
// 1. CHURCH STATUS
// ─────────────────────────────────────────────────────────────

export async function getChurchStatus(userId: number): Promise<{
  isChurchDay:       boolean;
  nextChurchDay:     string;
  marriage:          unknown | null;
  pendingProposals:  unknown[];
  sentProposals:     unknown[];
  activeTithe:       unknown | null;
  charityPool:       unknown;
  confesssionCooldown: string | null;
  jailPrayerCooldown: string | null;
  rings:             unknown[];
}> {
  const now = new Date();

  // Next Sunday calculation
  const daysUntilSunday = (7 - now.getUTCDay()) % 7 || 7;
  const nextSunday = new Date(now);
  nextSunday.setUTCDate(now.getUTCDate() + daysUntilSunday);
  nextSunday.setUTCHours(0, 0, 0, 0);

  const [
    marriageR, proposalsR, sentR,
    titheR, poolR, confessionR,
    prayerR, ringsR,
  ] = await Promise.all([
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
      [userId]
    ),
    pool.query(
      `SELECT mp.*, rt.name AS ring_name, rt.slug AS ring_slug,
              u.username AS proposer_name
       FROM marriage_proposals mp
       JOIN ring_types rt ON rt.id = mp.ring_type_id
       JOIN users u ON u.id = mp.proposer_id
       WHERE mp.recipient_id = $1 AND mp.status = 'pending'
         AND mp.expires_at > NOW()`,
      [userId]
    ),
    pool.query(
      `SELECT mp.*, rt.name AS ring_name, rt.slug AS ring_slug,
              u.username AS recipient_name
       FROM marriage_proposals mp
       JOIN ring_types rt ON rt.id = mp.ring_type_id
       JOIN users u ON u.id = mp.recipient_id
       WHERE mp.proposer_id = $1 AND mp.status = 'pending'
         AND mp.expires_at > NOW()`,
      [userId]
    ),
    pool.query(
      `SELECT * FROM church_tithes WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
      [userId]
    ),
    pool.query(`SELECT * FROM church_charity_pool WHERE id = 1`),
    pool.query(
      `SELECT cooldown_until FROM church_confessions
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    ),
    pool.query(
      `SELECT cooldown_until, attempt_number FROM church_jail_prayers
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    ),
    pool.query(
      `SELECT * FROM ring_types ORDER BY sort_order`
    ),
  ]);

  const confCooldown = confessionR.rows[0]?.cooldown_until;
  const confActive   = confCooldown && new Date(confCooldown) > now;

  const prayerCooldown = prayerR.rows[0]?.cooldown_until;
  const prayerActive   = prayerCooldown && new Date(prayerCooldown) > now;

  return {
    isChurchDay:          isChurchDay(),
    nextChurchDay:        nextSunday.toISOString(),
    marriage:             marriageR.rows[0] ?? null,
    pendingProposals:     proposalsR.rows,
    sentProposals:        sentR.rows,
    activeTithe:          titheR.rows[0] ?? null,
    charityPool:          poolR.rows[0],
    confesssionCooldown:  confActive ? confCooldown : null,
    jailPrayerCooldown:   prayerActive ? prayerCooldown : null,
    rings:                ringsR.rows,
  };
}

// ─────────────────────────────────────────────────────────────
// 2. CONFESSION
// ─────────────────────────────────────────────────────────────

export async function confess(
  userId: number,
  amount: number
): Promise<{ trustGained: number; cooldownUntil: string; walletMoney: string }> {
  if (amount < CONFESSION_COST_MIN) {
    throw new ValidationError(
      `Minimum confession donation is $${CONFESSION_COST_MIN.toLocaleString()}`
    );
  }

  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);

    // Check cooldown
    const cooldownR = await client.query<{ cooldown_until: string }>(
      `SELECT cooldown_until FROM church_confessions
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    if (cooldownR.rows[0] && new Date(cooldownR.rows[0].cooldown_until) > new Date()) {
      const remaining = Math.ceil(
        (new Date(cooldownR.rows[0].cooldown_until).getTime() - Date.now()) / 3600000
      );
      throw new ValidationError(
        `You may confess again in ${remaining}h. The Lord requires patience.`
      );
    }

    const amountBig = BigInt(amount);
    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    const walletMoney = await deductMoney(
      client, userId, amountBig, "Church confession donation"
    );

    // Scale trust gain slightly with donation (bonus for generosity)
    const bonusTrust   = amount >= 100_000 ? 2 : amount >= 10_000 ? 1 : 0;
    const trustGained  = CONFESSION_TRUST_GAIN + bonusTrust;
    const cooldownUntil = new Date(
      Date.now() + CONFESSION_COOLDOWN_H * 3600_000
    );

    // Apply trust gain (capped at 100)
    await client.query(
      `UPDATE users
       SET trust_score       = LEAST(trust_score + $2, 100),
           last_confession_at = NOW(),
           updated_at         = NOW()
       WHERE id = $1`,
      [userId, trustGained]
    );

    await client.query(
      `INSERT INTO church_confessions
         (user_id, amount_paid, trust_gained, cooldown_until)
       VALUES ($1, $2, $3, $4)`,
      [userId, amountBig.toString(), trustGained, cooldownUntil]
    );

    logger.info("[Church] Confession", {
      userId, amount, trustGained,
    });

    return {
      trustGained,
      cooldownUntil: cooldownUntil.toISOString(),
      walletMoney:   walletMoney.toString(),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 3. ANONYMOUS ATTACK REVEAL
// ─────────────────────────────────────────────────────────────

export async function revealAttacker(
  userId:   number,
  attackId: number
): Promise<{
  revealed:      boolean;
  attackerName:  string | null;
  walletMoney:   string;
}> {
  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);

    // Verify attack exists and user was the target
    const attackR = await client.query<{
      id: number; attacker_id: number; target_id: number;
    }>(
      `SELECT id, attacker_id, target_id FROM pvp_attacks
       WHERE id = $1 AND target_id = $2 LIMIT 1`,
      [attackId, userId]
    );

    if (!attackR.rows[0]) {
      throw new NotFoundError("Attack record not found or you were not the target");
    }

    // Check if already revealed
    const existingR = await client.query(
      `SELECT id, revealed, attacker_name FROM church_attack_reveals
       WHERE user_id = $1 AND attack_id = $2 LIMIT 1`,
      [userId, attackId]
    );
    if (existingR.rows[0]) {
      return {
        revealed:     existingR.rows[0].revealed as boolean,
        attackerName: existingR.rows[0].attacker_name as string | null,
        walletMoney:  user.money.toString(),
      };
    }

    const costBig = BigInt(ATTACK_REVEAL_COST);
    if (user.money < costBig) {
      throw new InsufficientFundsError(Number(user.money), ATTACK_REVEAL_COST);
    }

    const walletMoney = await deductMoney(
      client, userId, costBig, "Church investigation fee"
    );

    // Random chance reveal
    const revealed = Math.random() < ATTACK_REVEAL_CHANCE;
    let attackerName: string | null = null;

    if (revealed) {
      const nameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`,
        [attackR.rows[0].attacker_id]
      );
      attackerName = nameR.rows[0]?.username ?? null;
    }

    await client.query(
      `INSERT INTO church_attack_reveals
         (user_id, attack_id, amount_paid, revealed, attacker_id, attacker_name)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, attackId, costBig.toString(), revealed,
       revealed ? attackR.rows[0].attacker_id : null,
       attackerName]
    );

    logger.info("[Church] Attack reveal", { userId, attackId, revealed });

    return { revealed, attackerName, walletMoney: walletMoney.toString() };
  });
}

// ─────────────────────────────────────────────────────────────
// 4. TITHE
// ─────────────────────────────────────────────────────────────

export async function setupTithe(
  userId:       number,
  weeklyAmount: number
): Promise<{ tithe: unknown; message: string }> {
  if (weeklyAmount < TITHE_MIN) {
    throw new ValidationError(
      `Minimum tithe is $${TITHE_MIN.toLocaleString()} per week`
    );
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
      [userId, amountBig.toString()]
    );

    // Mark user as having active tithe
    await client.query(
      `UPDATE users SET has_active_tithe = TRUE, updated_at = NOW() WHERE id = $1`,
      [userId]
    );

    logger.info("[Church] Tithe setup", { userId, weeklyAmount });

    return {
      tithe:   r.rows[0],
      message: `Tithe of $${weeklyAmount.toLocaleString()}/week established. You receive 1.5x happiness regeneration.`,
    };
  });
}

export async function cancelTithe(userId: number): Promise<{ message: string }> {
  await pool.query(
    `UPDATE church_tithes SET is_active = FALSE, updated_at = NOW()
     WHERE user_id = $1`,
    [userId]
  );
  await pool.query(
    `UPDATE users SET has_active_tithe = FALSE, updated_at = NOW() WHERE id = $1`,
    [userId]
  );
  return { message: "Tithe cancelled. Your enhanced happiness regeneration has ended." };
}

/** Called by game tick: deduct weekly tithes */
export async function processTithes(): Promise<{ processed: number; failed: number }> {
  const dueR = await pool.query<{ user_id: number; weekly_amount: string }>(
    `SELECT user_id, weekly_amount::text
     FROM church_tithes
     WHERE is_active = TRUE AND next_deduction_at <= NOW()
     LIMIT 500`
  );

  let processed = 0;
  let failed    = 0;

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
            [tithe.user_id]
          );
          await client.query(
            `UPDATE users SET has_active_tithe = FALSE, updated_at = NOW()
             WHERE id = $1`,
            [tithe.user_id]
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
          [tithe.user_id, amount.toString()]
        );

        // Also contribute to charity pool
        await client.query(
          `UPDATE church_charity_pool
           SET total_donated = total_donated + $1, updated_at = NOW()
           WHERE id = 1`,
          [amount.toString()]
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

export async function prayForRelease(userId: number): Promise<{
  succeeded:   boolean;
  message:     string;
  walletMoney: string;
  nextChance:  number;
}> {
  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);

    // Must be in jail (not federal, not hospital)
    if (!user.jail_until || new Date(user.jail_until) <= new Date()) {
      throw new ValidationError("You are not in jail. The Lord rewards the penitent, not the free.");
    }
    if (user.federal_jail_until && new Date(user.federal_jail_until) > new Date()) {
      throw new ValidationError(
        "Federal crimes are beyond the Church's reach. Serve your time."
      );
    }

    // Check cooldown
    const cooldownR = await client.query<{
      cooldown_until: string; attempt_number: number;
    }>(
      `SELECT cooldown_until, attempt_number FROM church_jail_prayers
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    if (cooldownR.rows[0] && new Date(cooldownR.rows[0].cooldown_until) > new Date()) {
      const remaining = Math.ceil(
        (new Date(cooldownR.rows[0].cooldown_until).getTime() - Date.now()) / 60000
      );
      throw new ValidationError(`You must wait ${remaining} more minutes before praying again.`);
    }

    const costBig = BigInt(JAIL_PRAYER_COST);
    if (user.money < costBig) {
      throw new InsufficientFundsError(Number(user.money), JAIL_PRAYER_COST);
    }

    // Calculate chance based on previous failures today
    const failsR = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM church_jail_prayers
       WHERE user_id = $1
         AND succeeded = FALSE
         AND created_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    );
    const fails       = parseInt(failsR.rows[0]?.count ?? "0", 10);
    const attemptNum  = fails + 1;
    const chance      = Math.min(
      JAIL_PRAYER_MAX_CHANCE,
      JAIL_PRAYER_BASE_CHANCE + fails * JAIL_PRAYER_CHANCE_STEP
    );

    const walletMoney = await deductMoney(
      client, userId, costBig, "Divine intervention prayer"
    );

    const succeeded   = Math.random() < chance;
    const cooldownUntil = new Date(Date.now() + JAIL_PRAYER_COOLDOWN_MIN * 60_000);

    await client.query(
      `INSERT INTO church_jail_prayers
         (user_id, amount_paid, succeeded, attempt_number, cooldown_until)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, costBig.toString(), succeeded, attemptNum, cooldownUntil]
    );

    if (succeeded) {
      await client.query(
        `UPDATE users SET jail_until = NULL, updated_at = NOW() WHERE id = $1`,
        [userId]
      );
    }

    const nextChance = Math.min(
      JAIL_PRAYER_MAX_CHANCE,
      JAIL_PRAYER_BASE_CHANCE + (succeeded ? 0 : attemptNum) * JAIL_PRAYER_CHANCE_STEP
    );

    logger.info("[Church] Jail prayer", { userId, succeeded, chance, attemptNum });

    return {
      succeeded,
      message: succeeded
        ? "A miracle! The gates swing open. You are free."
        : `Your prayer was not answered. Have faith — your chances improve with each attempt. (${Math.round(nextChance * 100)}% next)`,
      walletMoney: walletMoney.toString(),
      nextChance:  Math.round(nextChance * 100),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 6. CHARITY FUND
// ─────────────────────────────────────────────────────────────

export async function donateToCharity(
  userId: number,
  amount: number
): Promise<{
  totalPool:       string;
  threshold:       string;
  percentFull:     number;
  buffTriggered:   boolean;
  walletMoney:     string;
}> {
  if (amount <= 0) throw new ValidationError("Amount must be positive");

  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);
    const amountBig = BigInt(amount);

    if (user.money < amountBig) {
      throw new InsufficientFundsError(Number(user.money), amount);
    }

    const walletMoney = await deductMoney(
      client, userId, amountBig, "Church charity donation"
    );

    await client.query(
      `INSERT INTO church_charity_donations (user_id, amount) VALUES ($1, $2)`,
      [userId, amountBig.toString()]
    );

    const poolR = await client.query<{
      total_donated:         string;
      threshold:             string;
      times_triggered:       number;
      last_triggered_at:     string | null;
      current_buff_expires:  string | null;
    }>(
      `UPDATE church_charity_pool
       SET total_donated = total_donated + $1, updated_at = NOW()
       WHERE id = 1
       RETURNING total_donated::text, threshold::text,
                 times_triggered, last_triggered_at, current_buff_expires`,
      [amountBig.toString()]
    );

    const pool_row  = poolR.rows[0]!;
    const total     = BigInt(pool_row.total_donated);
    const threshold = BigInt(pool_row.threshold);
    let buffTriggered = false;

    if (total >= threshold) {
      const buffExpires = new Date(Date.now() + CHARITY_BUFF_HOURS * 3600_000);
      await client.query(
        `UPDATE church_charity_pool
         SET total_donated       = 0,
             times_triggered     = times_triggered + 1,
             last_triggered_at   = NOW(),
             current_buff_name   = 'Divine Providence',
             current_buff_expires = $1,
             updated_at          = NOW()
         WHERE id = 1`,
        [buffExpires]
      );
      buffTriggered = true;

      logger.info("[Church] Charity threshold reached — buff triggered", {
        totalDonated: total.toString(),
        triggeredBy:  userId,
      });
    }

    const currentTotal = buffTriggered ? 0n : total;
    const pct = Number((currentTotal * 100n) / threshold);

    return {
      totalPool:     currentTotal.toString(),
      threshold:     threshold.toString(),
      percentFull:   pct,
      buffTriggered,
      walletMoney:   walletMoney.toString(),
    };
  });
}

export async function getCharityStatus(): Promise<{
  totalPool:       string;
  threshold:       string;
  percentFull:     number;
  buffActive:      boolean;
  buffExpires:     string | null;
  topDonors:       unknown[];
}> {
  const [poolR, donorsR] = await Promise.all([
    pool.query(
      `SELECT total_donated::text, threshold::text,
              current_buff_name, current_buff_expires
       FROM church_charity_pool WHERE id = 1`
    ),
    pool.query(
      `SELECT u.username, SUM(d.amount)::text AS total
       FROM church_charity_donations d
       JOIN users u ON u.id = d.user_id
       WHERE d.created_at > NOW() - INTERVAL '30 days'
       GROUP BY u.username
       ORDER BY SUM(d.amount) DESC
       LIMIT 10`
    ),
  ]);

  const row       = poolR.rows[0]!;
  const total     = BigInt(row.total_donated);
  const threshold = BigInt(row.threshold);
  const buffActive = !!(row.current_buff_expires &&
    new Date(row.current_buff_expires) > new Date());

  return {
    totalPool:   total.toString(),
    threshold:   threshold.toString(),
    percentFull: Number((total * 100n) / threshold),
    buffActive,
    buffExpires: buffActive ? row.current_buff_expires : null,
    topDonors:   donorsR.rows,
  };
}

// ─────────────────────────────────────────────────────────────
// 7. ABSOLUTION (bounty reduction)
// ─────────────────────────────────────────────────────────────

export async function seekAbsolution(
  userId: number
): Promise<{
  amountPaid:   string;
  bountyBefore: string;
  bountyAfter:  string;
  walletMoney:  string;
}> {
  return withTransaction(async (client) => {
    const user = await getUserRow(client, userId);

    // Check if user has an active bounty
    // Note: bounty system not built yet — placeholder query
    const bountyR = await client.query<{
      id: number; amount: string;
    }>(
      `SELECT id, amount::text FROM bounties
       WHERE target_id = $1 AND status = 'active'
       ORDER BY amount DESC LIMIT 1`,
      [userId]
    ).catch(() => ({ rows: [] as { id: number; amount: string }[] }));

    if (!bountyR.rows[0]) {
      throw new ValidationError("You have no active bounty. The Lord forgives you already.");
    }

    const bountyAmount = BigInt(bountyR.rows[0].amount);
    const feePct       = ABSOLUTION_FEE_PCT;
    const fee          = BigInt(Math.ceil(Number(bountyAmount) * feePct));
    const reduction    = BigInt(Math.floor(Number(bountyAmount) * ABSOLUTION_REDUCTION_PCT));
    const newBounty    = bountyAmount - reduction;

    if (user.money < fee) {
      throw new InsufficientFundsError(Number(user.money), Number(fee));
    }

    const walletMoney = await deductMoney(
      client, userId, fee, `Absolution fee (25% of $${bountyAmount.toLocaleString()} bounty)`
    );

    // Reduce bounty
    await client.query(
      `UPDATE bounties SET amount = $2, updated_at = NOW() WHERE id = $1`,
      [bountyR.rows[0].id, newBounty.toString()]
    ).catch(() => {});

    await client.query(
      `INSERT INTO church_absolutions
         (user_id, bounty_id, amount_paid, bounty_reduced_by)
       VALUES ($1, $2, $3, $4)`,
      [userId, bountyR.rows[0].id, fee.toString(), reduction.toString()]
    );

    logger.info("[Church] Absolution", { userId, fee: fee.toString(), reduction: reduction.toString() });

    return {
      amountPaid:   fee.toString(),
      bountyBefore: bountyAmount.toString(),
      bountyAfter:  newBounty.toString(),
      walletMoney:  walletMoney.toString(),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 8. RING SHOP
// ─────────────────────────────────────────────────────────────

export async function getRings(): Promise<unknown[]> {
  const r = await pool.query(
    `SELECT id, name, slug, cost::text, rarity, icon_color, sort_order
     FROM ring_types ORDER BY sort_order`
  );
  return r.rows;
}

// ─────────────────────────────────────────────────────────────
// 9. MARRIAGE PROPOSAL
// ─────────────────────────────────────────────────────────────

export async function proposeMarriage(
  proposerId:  number,
  recipientUsername: string,
  ringSlug:    string,
  message?:    string
): Promise<{ proposal: unknown; message: string }> {
  return withTransaction(async (client) => {
    const proposer = await getUserRow(client, proposerId);

    // Check proposer not already married
    const existingMarriage = await getActiveMarriage(client, proposerId);
    if (existingMarriage) {
      throw new ValidationError("You are already married. Divorce first.");
    }

    // Check proposer not in divorce cooldown
    const cooldownR = await client.query<{ can_remarry_at: string }>(
      `SELECT can_remarry_at FROM divorce_cooldowns
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [proposerId]
    );
    if (cooldownR.rows[0] && new Date(cooldownR.rows[0].can_remarry_at) > new Date()) {
      const days = Math.ceil(
        (new Date(cooldownR.rows[0].can_remarry_at).getTime() - Date.now()) / 86400000
      );
      throw new ValidationError(
        `You must wait ${days} more day(s) before proposing again.`
      );
    }

    // Find recipient
    const recipR = await client.query<{ id: number; username: string }>(
      `SELECT id, username FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [recipientUsername]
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

    // Check no pending proposal between these two
    const pendingR = await client.query(
      `SELECT id FROM marriage_proposals
       WHERE proposer_id = $1 AND recipient_id = $2
         AND status = 'pending' AND expires_at > NOW() LIMIT 1`,
      [proposerId, recipient.id]
    );
    if (pendingR.rows[0]) {
      throw new ValidationError("You already have a pending proposal to this player.");
    }

    // Get ring type
    const ringR = await client.query<{ id: number; name: string; cost: string }>(
      `SELECT id, name, cost::text FROM ring_types WHERE slug = $1 LIMIT 1`,
      [ringSlug]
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
      [proposerId, recipient.id, ring.id, message ?? null, expiresAt]
    );

    logger.info("[Church] Proposal sent", {
      proposerId, recipientId: recipient.id, ring: ringSlug,
    });

    // Notify recipient
    const recipFirebaseR = await client.query<{ firebase_uid: string }>(
      `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`,
      [recipient.id]
    );
    if (recipFirebaseR.rows[0]) {
      void Notifications.proposalReceived(
        { userId: recipient.id, firebaseUid: recipFirebaseR.rows[0].firebase_uid },
        { username: proposer.username },
        { name: ring.name }
      );
    }

    return {
      proposal: r.rows[0],
      message:  `${proposer.username} proposed to ${recipient.username} with a ${ring.name}! They have 7 days to respond.`,
    };
  });
}

export async function respondToProposal(
  recipientId: number,
  proposalId:  number,
  response:    "accepted" | "rejected" | "delayed"
): Promise<{ message: string }> {
  return withTransaction(async (client) => {
    const proposalR = await client.query<{
      id: number; proposer_id: number; recipient_id: number;
      ring_type_id: number; status: string; expires_at: string;
    }>(
      `SELECT * FROM marriage_proposals
       WHERE id = $1 AND recipient_id = $2
         AND status = 'pending' AND expires_at > NOW()
       FOR UPDATE`,
      [proposalId, recipientId]
    );

    if (!proposalR.rows[0]) {
      throw new NotFoundError("Proposal not found or already expired");
    }

    const proposal = proposalR.rows[0];

    if (response === "delayed") {
      // Extend expiry by 7 more days
      const newExpiry = new Date(Date.now() + PROPOSAL_EXPIRY_DAYS * 86400_000);
      await client.query(
        `UPDATE marriage_proposals SET expires_at = $2 WHERE id = $1`,
        [proposalId, newExpiry]
      );
      return { message: "Proposal delayed. You have 7 more days to decide." };
    }

    await client.query(
      `UPDATE marriage_proposals
       SET status = $2, responded_at = NOW()
       WHERE id = $1`,
      [proposalId, response]
    );

    // Get proposer firebase uid for notifications
    const proposerFbR = await client.query<{ firebase_uid: string; username: string }>(
      `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`,
      [proposal.proposer_id]
    );
    const recipientFbR = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`,
      [recipientId]
    );
    const proposerFb   = proposerFbR.rows[0];
    const recipientName = recipientFbR.rows[0]?.username ?? "your partner";

    if (response === "rejected") {
      // Refund ring cost to proposer
      const ringR = await client.query<{ cost: string; name: string }>(
        `SELECT cost::text, name FROM ring_types WHERE id = $1`,
        [proposal.ring_type_id]
      );
      if (ringR.rows[0]) {
        await creditMoney(
          client, proposal.proposer_id, BigInt(ringR.rows[0].cost),
          `${ringR.rows[0].name} returned — proposal rejected`
        );
      }
      if (proposerFb) {
        void Notifications.proposalRejected(
          { userId: proposal.proposer_id, firebaseUid: proposerFb.firebase_uid },
          { username: recipientName }
        );
      }
      return { message: "Proposal rejected. The ring has been returned." };
    }

    if (response === "delayed" as string) {
      if (proposerFb) {
        void Notifications.proposalDelayed(
          { userId: proposal.proposer_id, firebaseUid: proposerFb.firebase_uid },
          { username: recipientName }
        );
      }
    }

    if (response === "accepted") {
      if (proposerFb) {
        void Notifications.proposalAccepted(
          { userId: proposal.proposer_id, firebaseUid: proposerFb.firebase_uid },
          { username: recipientName }
        );
      }
    }

    return { message: "Proposal accepted! Visit the church together to complete the ceremony." };
  });
}

// ─────────────────────────────────────────────────────────────
// 10. WEDDING CEREMONY
// ─────────────────────────────────────────────────────────────

export async function completeCeremony(
  userId:     number,
  proposalId: number,
  donation:   number
): Promise<{ marriage: unknown; message: string; walletMoney: string }> {
  if (donation < WEDDING_DONATION_MIN || donation > WEDDING_DONATION_MAX) {
    throw new ValidationError(
      `Wedding donation must be between $${WEDDING_DONATION_MIN.toLocaleString()} ` +
      `and $${WEDDING_DONATION_MAX.toLocaleString()}`
    );
  }

  return withTransaction(async (client) => {
    // Load accepted proposal
    const proposalR = await client.query<{
      id: number; proposer_id: number; recipient_id: number;
      ring_type_id: number; status: string;
    }>(
      `SELECT * FROM marriage_proposals
       WHERE id = $1 AND status = 'accepted'
         AND (proposer_id = $2 OR recipient_id = $2)
       FOR UPDATE`,
      [proposalId, userId]
    );

    if (!proposalR.rows[0]) {
      throw new NotFoundError("Accepted proposal not found");
    }

    const proposal  = proposalR.rows[0];
    const p1        = proposal.proposer_id;
    const p2        = proposal.recipient_id;
    const donorId   = userId;

    // Check both not already married
    for (const pid of [p1, p2]) {
      const m = await getActiveMarriage(client, pid);
      if (m) throw new ValidationError("One of you is already married.");
    }

    // Deduct donation
    const user = await getUserRow(client, donorId);
    const donationBig = BigInt(donation);
    if (user.money < donationBig) {
      throw new InsufficientFundsError(Number(user.money), donation);
    }

    const walletMoney = await deductMoney(
      client, donorId, donationBig, "Wedding donation to the Church"
    );

    // Donate to charity pool as well
    await client.query(
      `UPDATE church_charity_pool
       SET total_donated = total_donated + $1, updated_at = NOW()
       WHERE id = 1`,
      [donationBig.toString()]
    );

    const churchDay = isChurchDay();
    const blessingExpires = new Date();
    blessingExpires.setUTCDate(
      blessingExpires.getUTCDate() + (30 - blessingExpires.getUTCDay())
    );
    blessingExpires.setUTCHours(23, 59, 59, 999);

    const marriageR = await client.query(
      `INSERT INTO marriages
         (player1_id, player2_id, proposal_id, ring_type_id,
          wedding_donation, donated_by, is_church_day_wedding,
          blessing_last_renewed, blessing_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, NOW(), $8)
       RETURNING *`,
      [p1, p2, proposalId, proposal.ring_type_id,
       donationBig.toString(), donorId,
       churchDay, blessingExpires]
    );

    // Mark proposal as used
    await client.query(
      `UPDATE marriage_proposals SET status = 'cancelled' WHERE id = $1`,
      [proposalId]
    );

    const ringR = await client.query<{ name: string }>(
      `SELECT name FROM ring_types WHERE id = $1`,
      [proposal.ring_type_id]
    );

    logger.info("[Church] Wedding ceremony", {
      p1, p2, donation, churchDay,
    });

    // Notify both players
    const [p1FbR, p2FbR] = await Promise.all([
      client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`, [p1]
      ),
      client.query<{ firebase_uid: string; username: string }>(
        `SELECT firebase_uid, username FROM users WHERE id = $1 LIMIT 1`, [p2]
      ),
    ]);
    const ringNameR = await client.query<{ name: string }>(
      `SELECT name FROM ring_types WHERE id = $1 LIMIT 1`, [proposal.ring_type_id]
    );
    const ringName = ringNameR.rows[0]?.name ?? "ring";

    if (p1FbR.rows[0] && p2FbR.rows[0]) {
      void Notifications.ceremonyCompleted(
        { userId: p1, firebaseUid: p1FbR.rows[0].firebase_uid },
        { username: p2FbR.rows[0].username }, { name: ringName }
      );
      void Notifications.ceremonyCompleted(
        { userId: p2, firebaseUid: p2FbR.rows[0].firebase_uid },
        { username: p1FbR.rows[0].username }, { name: ringName }
      );
    }

    return {
      marriage:    marriageR.rows[0],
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
  message:   string;
  bothVisited: boolean;
  expires:   string | null;
}> {
  return withTransaction(async (client) => {
    const marriage = await getActiveMarriage(client, userId);
    if (!marriage) {
      throw new ValidationError("You are not married. Find a partner first.");
    }

    const spouseId  = marriage.player1_id === userId
      ? marriage.player2_id
      : marriage.player1_id;

    const todayUTC = new Date().toISOString().slice(0, 10);

    // Check if we already logged this visit today
    const visitR = await client.query<{ visited_today: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM church_confessions
         WHERE user_id = $1
           AND created_at::date = $2::date
       ) AS visited_today`,
      [userId, todayUTC]
    );

    // Use a simpler "blessing visit" tracking
    // We track via a blessing_visits table concept
    // For now track in a JSON field or use marriages.blessing_last_renewed
    // Mark this player as visited today
    await client.query(
      `UPDATE marriages
       SET blessing_last_renewed = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [marriage.id]
    );

    // Check if spouse also visited today
    // We use a simple approach: if both last_renewed is today, both visited
    const spouseVisitR = await client.query<{ visited: boolean }>(
      `SELECT (blessing_last_renewed::date = CURRENT_DATE) AS visited
       FROM marriages WHERE id = $1`,
      [marriage.id]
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
        [marriage.id, nextMonth]
      );

      return {
        message:     "Sacred Union renewed! Both of you have visited the Church. Your blessing is active for another month.",
        bothVisited: true,
        expires:     nextMonth.toISOString(),
      };
    }

    return {
      message:     "You have visited the Church. Your spouse must also visit today to renew the Sacred Union blessing.",
      bothVisited: false,
      expires:     null,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 12. DIVORCE
// ─────────────────────────────────────────────────────────────

export async function fileDivorce(
  userId: number
): Promise<{
  message:      string;
  payoutTo:     string;
  payoutAmount: string;
}> {
  return withTransaction(async (client) => {
    const marriage = await getActiveMarriage(client, userId);
    if (!marriage) {
      throw new ValidationError("You are not married.");
    }

    const spouseId = marriage.player1_id === userId
      ? marriage.player2_id
      : marriage.player1_id;

    // Get spouse username
    const spouseR = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`,
      [spouseId]
    );
    const spouseName = spouseR.rows[0]?.username ?? "your spouse";

    const donation     = marriage.wedding_donation;

    // Pay donation to spouse
    if (donation > 0n) {
      await creditMoney(
        client, spouseId, donation,
        `Divorce settlement from ${(await getUserRow(client, userId)).username}`
      );
    }

    // Mark marriage as divorced
    await client.query(
      `UPDATE marriages
       SET status              = 'divorced',
           divorced_by         = $2,
           divorce_date        = NOW(),
           divorce_payout_to   = $3,
           divorce_payout_amount = $4,
           updated_at          = NOW()
       WHERE id = $1`,
      [marriage.id, userId, spouseId, donation.toString()]
    );

    // Add divorce cooldown for the filer only
    const canRemarryAt = new Date(Date.now() + DIVORCE_COOLDOWN_DAYS * 86400_000);
    await client.query(
      `INSERT INTO divorce_cooldowns (user_id, marriage_id, can_remarry_at)
       VALUES ($1, $2, $3)`,
      [userId, marriage.id, canRemarryAt]
    );

    logger.info("[Church] Divorce filed", {
      userId, spouseId,
      donation: donation.toString(),
    });

    // Notify the innocent spouse
    const spouseFbR = await client.query<{ firebase_uid: string }>(
      `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`, [spouseId]
    );
    const filerNameR = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`, [userId]
    );
    if (spouseFbR.rows[0] && filerNameR.rows[0]) {
      void Notifications.divorced(
        { userId: spouseId, firebaseUid: spouseFbR.rows[0].firebase_uid },
        { username: filerNameR.rows[0].username },
        donation.toString()
      );
    }

    return {
      message:      `Divorced from ${spouseName}. The wedding gift of $${donation.toLocaleString()} has been transferred to them.`,
      payoutTo:     spouseName,
      payoutAmount: donation.toString(),
    };
  });
}

// ─────────────────────────────────────────────────────────────
// 13. HONEYMOON MERIT TRACKING
// ─────────────────────────────────────────────────────────────

export async function checkHoneymoon(userId: number): Promise<{
  eligible:  boolean;
  completed: boolean;
  message:   string;
}> {
  const marriage = await pool.query(
    `SELECT id, player1_id, player2_id, honeymoon_completed
     FROM marriages
     WHERE (player1_id = $1 OR player2_id = $1) AND status = 'active' LIMIT 1`,
    [userId]
  ).then((r) => r.rows[0]);

  if (!marriage) {
    return { eligible: false, completed: false, message: "You are not married." };
  }

  if (marriage.honeymoon_completed) {
    return { eligible: false, completed: true, message: "Honeymoon already completed! The merit is yours." };
  }

  const spouseId = marriage.player1_id === userId
    ? marriage.player2_id : marriage.player1_id;

  // Check if both are in Hawaii (city_id TBD when travel system is built)
  // For now, check travel status for both players
  const travelR = await pool.query<{ user_id: number; current_city: string }>(
    `SELECT id AS user_id, current_city FROM users
     WHERE id = ANY($1::int[])
       AND current_city = 'hawaii'`,
    [[userId, spouseId]]
  );

  const bothInHawaii = travelR.rows.length === 2;

  if (bothInHawaii) {
    await pool.query(
      `UPDATE marriages
       SET honeymoon_completed    = TRUE,
           honeymoon_completed_at = NOW(),
           updated_at             = NOW()
       WHERE id = $1`,
      [marriage.id]
    );

    logger.info("[Church] Honeymoon completed", {
      marriageId: marriage.id, userId, spouseId,
    });

    return {
      eligible:  true,
      completed: true,
      message:   "Honeymoon in Paradise! Both of you are in Hawaii. Merit unlocked!",
    };
  }

  return {
    eligible:  true,
    completed: false,
    message:   "Both you and your spouse need to visit Hawaii to complete your honeymoon.",
  };
}

// ─────────────────────────────────────────────────────────────
// 14. PUBLIC MARRIAGE RECORDS
// ─────────────────────────────────────────────────────────────

export async function getMarriageRecords(
  limit  = 20,
  offset = 0
): Promise<{ records: unknown[]; total: number }> {
  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM marriages`
    ),
    pool.query(
      `SELECT * FROM church_marriage_records LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
  ]);

  return {
    records: rowsR.rows,
    total:   countR.rows[0]?.total ?? 0,
  };
}

export async function getMarriageById(
  marriageId: number
): Promise<unknown> {
  const r = await pool.query(
    `SELECT * FROM church_marriage_records WHERE marriage_id = $1`,
    [marriageId]
  );
  if (!r.rows[0]) throw new NotFoundError("Marriage record");
  return r.rows[0];
}
