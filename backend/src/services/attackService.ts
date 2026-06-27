import { randomInt } from "crypto";
import { pool, withTransaction } from "../config/database";
import { ValidationError, NotFoundError } from "../utils/errors";
import { Notifications }          from "./notificationService";
import { claimHeadhunt }           from "./headhuntService";

const NERVE_COST               = 5;
const NEWBIE_PROTECTION_LEVEL  = 5;
const MUG_PCT                  = 0.15;

function calcOutcome(
  attStr: number, attSpd: number, attDex: number,
  tgtStr: number, tgtSpd: number, tgtDef: number
): { win: boolean; attackerHpLoss: number; targetHpLoss: number } {
  const atkPower = attStr * 0.5 + attDex * 0.3 + attSpd * 0.2;
  const defPower = tgtStr * 0.3 + tgtSpd * 0.2 + tgtDef * 0.5;

  const baseDmg = Math.max(5, randomInt(10, 31));
  const atkDmg  = Math.max(1, Math.floor(baseDmg * (atkPower / Math.max(1, defPower)) * 0.8));
  const defDmg  = Math.max(1, Math.floor(baseDmg * (defPower / Math.max(1, atkPower)) * 0.6));

  const atkHp = 100 + attStr;
  const defHp = 100 + tgtStr;
  const win   = atkDmg > defDmg * 1.2;

  return {
    win,
    attackerHpLoss: Math.min(defHp, defDmg),
    targetHpLoss:   Math.min(atkHp, atkDmg),
  };
}

export async function searchTarget(
  userId: number
): Promise<{ id: number; username: string; level: number }> {
  const userR = await pool.query<{ id: number; level: number }>(
    `SELECT id, level FROM users
     WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId]
  );
  if (userR.rows.length === 0) throw new NotFoundError("User");
  const user = userR.rows[0]!;

  const minLevel = Math.max(1, user.level - 5);
  const maxLevel = user.level + 5;

  const result = await pool.query<{ id: number; username: string; level: number }>(
    `SELECT id, username, level FROM users
     WHERE id != $1
       AND deleted_at IS NULL
       AND level BETWEEN $2 AND $3
       AND is_hard_banned = FALSE
     ORDER BY RANDOM() LIMIT 1`,
    [userId, minLevel, maxLevel]
  );

  if (result.rows.length === 0) {
    throw new ValidationError("No targets found in your range");
  }
  return result.rows[0]!;
}

export async function attack(
  attackerId: number,
  targetId:   number
): Promise<{
  result:         string;
  attackerHpLoss: number;
  targetHpLoss:   number;
  moneyStolen:    number;
  attacker:       { money: number; nerve: number; life: number };
  target:         { username: string; money: number; life: number };
}> {
  if (attackerId === targetId) {
    throw new ValidationError("You cannot attack yourself");
  }

  return withTransaction(async (client) => {
    const [attR, tgtR] = await Promise.all([
      client.query(
        `SELECT id, username, level, money, nerve, life, max_life,
                strength, speed, defense, dexterity
         FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [attackerId]
      ),
      client.query(
        `SELECT id, username, level, money, life, max_life,
                strength, speed, defense, dexterity
         FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [targetId]
      ),
    ]);

    if (attR.rows.length === 0) throw new NotFoundError("Attacker");
    if (tgtR.rows.length === 0) throw new NotFoundError("Target");

    const att = attR.rows[0]!;
    const tgt = tgtR.rows[0]!;

    if (
      att.level <= NEWBIE_PROTECTION_LEVEL ||
      tgt.level <= NEWBIE_PROTECTION_LEVEL
    ) {
      throw new ValidationError(
        "New players (level 5 and below) are protected from attacks"
      );
    }

    if (att.nerve < NERVE_COST) {
      throw new ValidationError(
        `Need ${NERVE_COST} nerve to attack. You have ${att.nerve}.`
      );
    }

    const { win, attackerHpLoss, targetHpLoss } = calcOutcome(
      att.strength, att.speed, att.dexterity,
      tgt.strength, tgt.speed, tgt.defense
    );

    let result:      string = "target_win";
    let moneyStolen: number = 0;

    if (win) {
      moneyStolen = Math.min(Math.floor(tgt.money * MUG_PCT), tgt.money);
      result = moneyStolen > 0 ? "mugged" : "attacker_win";
    }

    const attNewLife = Math.max(0, att.life - attackerHpLoss);
    const tgtNewLife = Math.max(0, tgt.life - targetHpLoss);

    await client.query(
      `UPDATE users
       SET money = money - $2, life = $3, updated_at = NOW()
       WHERE id = $1`,
      [targetId, moneyStolen, tgtNewLife]
    );

    await client.query(
      `UPDATE users
       SET money = money + $2, life = $3, nerve = nerve - $4, updated_at = NOW()
       WHERE id = $1`,
      [attackerId, moneyStolen, attNewLife, NERVE_COST]
    );

    if (tgtNewLife <= 0) {
      const hospitalSeconds = randomInt(300, 901);
      await client.query(
        `UPDATE users
         SET hospital_until = NOW() + $2::interval,
             life           = 1
         WHERE id = $1`,
        [targetId, `${hospitalSeconds} seconds`]
      );
      result = "hospitalized";

      // Claim highest headhunt on target (if any) — fully non-fatal
      try {
        await claimHeadhunt(attackerId, targetId, client);
      } catch { /* headhunt claim never blocks attack result */ }
    }

    await client.query(
      `INSERT INTO pvp_attacks
         (attacker_id, target_id, result, attacker_hp,
          target_hp, money_stolen, attacker_nerve)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [attackerId, targetId, result, attackerHpLoss,
       targetHpLoss, moneyStolen, NERVE_COST]
    );

    const [attFinal, tgtFinal] = await Promise.all([
      client.query(
        `SELECT money, nerve, life FROM users WHERE id = $1 LIMIT 1`,
        [attackerId]
      ),
      client.query(
        `SELECT username, money, life FROM users WHERE id = $1 LIMIT 1`,
        [targetId]
      ),
    ]);

    // Notify victim (non-fatal — never break attack if notification fails)
    try {
      const victimFbR = await client.query<{ firebase_uid: string }>(
        `SELECT firebase_uid FROM users WHERE id = $1 LIMIT 1`, [targetId]
      );
      const attackerNameR = await client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`, [attackerId]
      );
      if (victimFbR.rows[0] && attackerNameR.rows[0]) {
        void Notifications.attacked(
          { userId: targetId, firebaseUid: victimFbR.rows[0].firebase_uid },
          { username: attackerNameR.rows[0].username },
          result,
          moneyStolen
        );
      }
    } catch { /* notification failure never blocks attack */ }

    return {
      result,
      attackerHpLoss,
      targetHpLoss,
      moneyStolen,
      attacker: attFinal.rows[0]!,
      target:   tgtFinal.rows[0]!,
    };
  });
}

export async function getAttackLog(
  userId: number,
  limit  = 20
): Promise<unknown[]> {
  const result = await pool.query(
    `SELECT pa.*, u.username AS target_name
     FROM pvp_attacks pa
     JOIN users u ON u.id = pa.target_id
     WHERE pa.attacker_id = $1
     ORDER BY pa.created_at DESC LIMIT $2`,
    [userId, limit]
  );
  return result.rows;
}

// ─────────────────────────────────────────────────────────────
// JAIL BAIL — Anyone can bail anyone (full price, guaranteed)
// ─────────────────────────────────────────────────────────────

/**
 * postBail — Pay full bail amount to release a player from jail
 *
 * Cost:    100% of bail amount ($1,000 per minute remaining, min $10K)
 * Chance:  100% guaranteed release
 * Rules:
 *   - Anyone can bail anyone (including self)
 *   - Full bail amount required
 *   - Federal jail = blocked
 *   - Guaranteed release on payment
 */
export async function postBail(
  payerId:    number,
  prisonerId: number
): Promise<{
  message:     string;
  walletMoney: string;
  bailAmount:  string;
}> {
  return withTransaction(async (client) => {
    const payer    = await client.query<{ id: number; money: string }>(
      `SELECT id, money::text FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [payerId]
    );
    if (!payer.rows[0]) throw new NotFoundError("User");

    const prisoner = await client.query<{
      id: number; username: string;
      jail_until: string | null; federal_jail_until: string | null;
    }>(
      `SELECT id, username, jail_until, federal_jail_until
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [prisonerId]
    );
    if (!prisoner.rows[0]) throw new NotFoundError("Player");

    const p = prisoner.rows[0];

    if (!p.jail_until || new Date(p.jail_until) <= new Date()) {
      throw new ValidationError(
        payerId === prisonerId
          ? "You are not in jail."
          : `${p.username} is not in jail.`
      );
    }
    if (p.federal_jail_until && new Date(p.federal_jail_until) > new Date()) {
      throw new ValidationError("Federal sentences cannot be bailed out.");
    }

    // Calculate bail based on crime tier + remaining time
    // Tier 1: $500/min | Tier 2: $1K/min | Tier 3: $2K/min
    // Tier 4: $5K/min  | Tier 5: $10K/min | Federal: not bailable
    // We detect tier from the original jail_min_seconds range
    const remainingSecs = Math.ceil(
      (new Date(p.jail_until).getTime() - Date.now()) / 1000
    );
    const remainingMins = Math.max(1, Math.ceil(remainingSecs / 60));

    // Estimate tier from remaining sentence length (longer = higher tier)
    // Tier 1: up to 3h | Tier 2: up to 12h | Tier 3: up to 32h
    // Tier 4: up to 7d  | Tier 5: over 7d
    const totalMins = remainingMins;
    const ratePerMin =
      totalMins <= 180   ? 500n    :  // Tier 1 (~3h max)
      totalMins <= 720   ? 1_000n  :  // Tier 2 (~12h max)
      totalMins <= 1_920 ? 2_000n  :  // Tier 3 (~32h max)
      totalMins <= 10_080 ? 5_000n :  // Tier 4 (~7d max)
      10_000n;                         // Tier 5 (federal-level)

    const minBail = 10_000n;
    const rawBail = BigInt(remainingMins) * ratePerMin;
    const bail    = rawBail < minBail ? minBail : rawBail;
    const payerMoney    = BigInt(payer.rows[0].money);

    if (payerMoney < bail) {
      throw new ValidationError(
        `Bail is $${bail.toLocaleString()}. You have $${payerMoney.toLocaleString()}.`
      );
    }

    // Deduct full bail from payer
    const afterR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [payerId, bail.toString()]
    );

    await client.query(
      `INSERT INTO bank_transactions
         (user_id, type, amount, balance_before, balance_after, description)
       VALUES ($1, 'item_use', $2, $3, $4, $5)`,
      [payerId, bail.toString(), payerMoney.toString(), afterR.rows[0]!.money,
       `Bail posted for ${payerId === prisonerId ? "self" : p.username}`]
    );

    // Release prisoner (guaranteed)
    await client.query(
      `UPDATE users SET jail_until = NULL, updated_at = NOW() WHERE id = $1`,
      [prisonerId]
    );

    return {
      message: payerId === prisonerId
        ? `Bail posted. You are free! Cost: $${bail.toLocaleString()}`
        : `Bail posted for ${p.username}. They are free! Cost: $${bail.toLocaleString()}`,
      walletMoney: afterR.rows[0]!.money,
      bailAmount:  bail.toString(),
    };
  });
}
