/**
 * ceremonyService.ts
 *
 * Handles the real-time wedding ceremony flow:
 *
 * FLOW:
 *   1. Both players online + witnesses online
 *   2. Ceremony starts (vows exchange via chat)
 *   3. Both players "kiss" (confirm action)
 *   4. Reception begins (timer starts based on ring)
 *   5. During reception: chat, trivia, coin flip, witness donations
 *   6. Reception ends → album sealed → marriage blessing activated
 *
 * STATES:
 *   proposal_accepted → ceremony_ready → ceremony_active →
 *   reception_active → completed
 */

import { pool, withTransaction } from "../config/database";
import { PoolClient }            from "pg";
import {
  ValidationError,
  NotFoundError,
} from "../utils/errors";
import { logger }        from "../utils/logger";
import { SafeNotify }    from "../config/socket";
import { Notifications } from "./notificationService";

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export interface CeremonyState {
  marriageId:        number;
  status:            "waiting" | "ceremony" | "reception" | "completed";
  player1Ready:      boolean;
  player2Ready:      boolean;
  player1Name:       string;
  player2Name:       string;
  ringName:          string;
  receptionMinutes:  number;
  receptionEndsAt:   string | null;
  witnessCount:      number;
  maxWitnesses:      number;
  chatMessages:      ChatMessage[];
  donations:         number;
}

export interface ChatMessage {
  id:        number;
  userId:    number;
  username:  string;
  message:   string;
  type:      "vow" | "chat" | "system" | "toast";
  timestamp: string;
}

export interface TriviaQuestion {
  id:         number;
  question:   string;
  submittedBy: string;
  answers:    { userId: number; username: string; answer: string }[];
}

export interface CoinFlipResult {
  id:       number;
  player1:  string;
  player2:  string;
  bet:      number;
  winner:   string;
  side:     "heads" | "tails";
}

// ─────────────────────────────────────────────────────────────
// WITNESS MANAGEMENT
// ─────────────────────────────────────────────────────────────

export async function inviteWitness(
  userId:    number,
  marriageId: number,
  witnessUsername: string,
  side:      "player1" | "player2"
): Promise<{ message: string }> {
  return withTransaction(async (client) => {
    // Verify marriage exists and user is part of it
    const marriageR = await client.query<{
      id: number; player1_id: number; player2_id: number;
      ring_type_id: number; status: string;
    }>(
      `SELECT id, player1_id, player2_id, ring_type_id, status
       FROM marriages WHERE id = $1 LIMIT 1`,
      [marriageId]
    );
    if (!marriageR.rows[0]) throw new NotFoundError("Marriage");
    const marriage = marriageR.rows[0];

    if (marriage.player1_id !== userId && marriage.player2_id !== userId) {
      throw new ValidationError("You are not part of this marriage.");
    }

    // Get witness limits from ring
    const ringR = await client.query<{ max_witnesses_per_side: number }>(
      `SELECT max_witnesses_per_side FROM ring_types WHERE id = $1`,
      [marriage.ring_type_id]
    );
    const maxPerSide = ringR.rows[0]?.max_witnesses_per_side ?? 5;

    // Count current witnesses on this side
    const countR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM wedding_witnesses
       WHERE marriage_id = $1 AND side = $2`,
      [marriageId, side]
    );
    if ((countR.rows[0]?.count ?? 0) >= maxPerSide) {
      throw new ValidationError(
        `Maximum ${maxPerSide} witnesses per side for this ring tier.`
      );
    }

    // Find witness
    const witnessR = await client.query<{ id: number; username: string; firebase_uid: string }>(
      `SELECT id, username, firebase_uid FROM users
       WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
      [witnessUsername]
    );
    if (!witnessR.rows[0]) throw new NotFoundError("Player");
    const witness = witnessR.rows[0];

    if (witness.id === marriage.player1_id || witness.id === marriage.player2_id) {
      throw new ValidationError("The couple cannot be their own witnesses.");
    }

    // Check not already invited
    const existR = await client.query(
      `SELECT id FROM wedding_witnesses
       WHERE marriage_id = $1 AND witness_id = $2 LIMIT 1`,
      [marriageId, witness.id]
    );
    if (existR.rows[0]) {
      throw new ValidationError(`${witness.username} is already invited.`);
    }

    await client.query(
      `INSERT INTO wedding_witnesses (marriage_id, witness_id, side)
       VALUES ($1, $2, $3)`,
      [marriageId, witness.id, side]
    );

    // Notify witness
    void Notifications.proposalReceived(
      { userId: witness.id, firebaseUid: witness.firebase_uid },
      { username: "Wedding Invitation" },
      { name: "You're invited as a witness!" }
    );

    logger.info("[Ceremony] Witness invited", {
      marriageId, witnessId: witness.id, side,
    });

    return { message: `${witness.username} invited as a witness.` };
  });
}

export async function acceptWitnessInvite(
  witnessId: number,
  marriageId: number
): Promise<{ message: string }> {
  const r = await pool.query(
    `UPDATE wedding_witnesses
     SET status = 'accepted', accepted_at = NOW()
     WHERE marriage_id = $1 AND witness_id = $2 AND status = 'pending'
     RETURNING id`,
    [marriageId, witnessId]
  );
  if (!r.rows[0]) throw new NotFoundError("Invitation");
  return { message: "Witness invitation accepted." };
}

export async function declineWitnessInvite(
  witnessId: number,
  marriageId: number
): Promise<{ message: string }> {
  await pool.query(
    `UPDATE wedding_witnesses
     SET status = 'declined'
     WHERE marriage_id = $1 AND witness_id = $2 AND status = 'pending'`,
    [marriageId, witnessId]
  );
  return { message: "Witness invitation declined." };
}

export async function getWitnesses(
  marriageId: number
): Promise<{
  player1Side: Array<{ id: number; username: string; status: string }>;
  player2Side: Array<{ id: number; username: string; status: string }>;
  maxPerSide:  number;
}> {
  const [witnessR, ringR] = await Promise.all([
    pool.query<{
      witness_id: number; username: string; status: string; side: string;
    }>(
      `SELECT ww.witness_id, u.username, ww.status, ww.side
       FROM wedding_witnesses ww
       JOIN users u ON u.id = ww.witness_id
       WHERE ww.marriage_id = $1
       ORDER BY ww.created_at`,
      [marriageId]
    ),
    pool.query<{ max_witnesses_per_side: number }>(
      `SELECT rt.max_witnesses_per_side
       FROM marriages m
       JOIN ring_types rt ON rt.id = m.ring_type_id
       WHERE m.id = $1`,
      [marriageId]
    ),
  ]);

  const all = witnessR.rows;
  return {
    player1Side: all
      .filter(w => w.side === "player1")
      .map(w => ({ id: w.witness_id, username: w.username, status: w.status })),
    player2Side: all
      .filter(w => w.side === "player2")
      .map(w => ({ id: w.witness_id, username: w.username, status: w.status })),
    maxPerSide: ringR.rows[0]?.max_witnesses_per_side ?? 5,
  };
}

// ─────────────────────────────────────────────────────────────
// CEREMONY FLOW
// ─────────────────────────────────────────────────────────────

/**
 * startCeremony — Both players signal ready, ceremony begins
 * Called by each player when they're online and ready
 */
export async function signalReady(
  userId:     number,
  marriageId: number
): Promise<CeremonyState> {
  return withTransaction(async (client) => {
    const marriage = await client.query<{
      id: number; player1_id: number; player2_id: number;
      ring_type_id: number; status: string;
      wedding_donation: string;
    }>(
      `SELECT * FROM marriages WHERE id = $1 FOR UPDATE`,
      [marriageId]
    );
    if (!marriage.rows[0]) throw new NotFoundError("Marriage");
    const m = marriage.rows[0];

    if (m.status !== "active") {
      throw new ValidationError("This marriage ceremony has already been completed.");
    }

    if (m.player1_id !== userId && m.player2_id !== userId) {
      throw new ValidationError("You are not part of this marriage.");
    }

    // Get or create album
    let albumR = await client.query<{ id: number }>(
      `SELECT id FROM marriage_albums WHERE marriage_id = $1`,
      [marriageId]
    );
    if (!albumR.rows[0]) {
      albumR = await client.query(
        `INSERT INTO marriage_albums (marriage_id) VALUES ($1) RETURNING id`,
        [marriageId]
      );
    }

    // Get ring info
    const ringR = await client.query<{
      name: string; reception_minutes: number; max_witnesses_per_side: number;
    }>(
      `SELECT name, reception_minutes, max_witnesses_per_side
       FROM ring_types WHERE id = $1`,
      [m.ring_type_id]
    );
    const ring = ringR.rows[0]!;

    // Get names
    const [p1R, p2R] = await Promise.all([
      client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1`, [m.player1_id]
      ),
      client.query<{ username: string }>(
        `SELECT username FROM users WHERE id = $1`, [m.player2_id]
      ),
    ]);

    // Count witnesses
    const witnessCountR = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM wedding_witnesses
       WHERE marriage_id = $1 AND status IN ('accepted', 'attended')`,
      [marriageId]
    );

    const state: CeremonyState = {
      marriageId:       m.id,
      status:           "waiting",
      player1Ready:     m.player1_id === userId,
      player2Ready:     m.player2_id === userId,
      player1Name:      p1R.rows[0]?.username ?? "Player 1",
      player2Name:      p2R.rows[0]?.username ?? "Player 2",
      ringName:         ring.name,
      receptionMinutes: ring.reception_minutes,
      receptionEndsAt:  null,
      witnessCount:     witnessCountR.rows[0]?.count ?? 0,
      maxWitnesses:     ring.max_witnesses_per_side * 2,
      chatMessages:     [],
      donations:        0,
    };

    // Broadcast to wedding room
    SafeNotify.toGame(`wedding:${marriageId}`, {
      type:    "ready",
      userId,
      state,
    });

    return state;
  });
}

// ─────────────────────────────────────────────────────────────
// RECEPTION CHAT
// ─────────────────────────────────────────────────────────────

export async function sendCeremonyMessage(
  userId:     number,
  marriageId: number,
  message:    string,
  type:       "vow" | "chat" | "toast" = "chat"
): Promise<{ message: string; chatMessage: ChatMessage }> {
  if (!message.trim() || message.length > 500) {
    throw new ValidationError("Message must be 1-500 characters.");
  }

  // Get username
  const userR = await pool.query<{ username: string }>(
    `SELECT username FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );

  const chatMsg: ChatMessage = {
    id:        Date.now(),
    userId,
    username:  userR.rows[0]?.username ?? "Unknown",
    message:   message.trim(),
    type,
    timestamp: new Date().toISOString(),
  };

  // Append to album chat log
  await pool.query(
    `UPDATE marriage_albums
     SET chat_log = chat_log || $2::jsonb,
         updated_at = NOW()
     WHERE marriage_id = $1`,
    [marriageId, JSON.stringify(chatMsg)]
  );

  // Broadcast to wedding room
  SafeNotify.toGame(`wedding:${marriageId}`, {
    type:        "chat",
    chatMessage: chatMsg,
  });

  return {
    message:     "Message sent",
    chatMessage: chatMsg,
  };
}

// ─────────────────────────────────────────────────────────────
// RECEPTION GAMES
// ─────────────────────────────────────────────────────────────

/**
 * submitTrivia — A witness submits a trivia question about the couple
 */
export async function submitTrivia(
  userId:     number,
  marriageId: number,
  question:   string
): Promise<{ message: string }> {
  if (!question.trim() || question.length > 300) {
    throw new ValidationError("Question must be 1-300 characters.");
  }

  const userR = await pool.query<{ username: string }>(
    `SELECT username FROM users WHERE id = $1`, [userId]
  );

  const trivia: TriviaQuestion = {
    id:          Date.now(),
    question:    question.trim(),
    submittedBy: userR.rows[0]?.username ?? "Unknown",
    answers:     [],
  };

  await pool.query(
    `UPDATE marriage_albums
     SET trivia_qa = trivia_qa || $2::jsonb,
         updated_at = NOW()
     WHERE marriage_id = $1`,
    [marriageId, JSON.stringify(trivia)]
  );

  SafeNotify.toGame(`wedding:${marriageId}`, {
    type:    "trivia_new",
    trivia,
  });

  return { message: "Trivia question submitted!" };
}

/**
 * coinFlip — Hypothetical bet between two witnesses
 */
export async function coinFlip(
  marriageId:  number,
  player1Name: string,
  player2Name: string,
  betAmount:   number
): Promise<CoinFlipResult> {
  const side: "heads" | "tails" = Math.random() < 0.5 ? "heads" : "tails";
  const winner = side === "heads" ? player1Name : player2Name;

  const result: CoinFlipResult = {
    id:      Date.now(),
    player1: player1Name,
    player2: player2Name,
    bet:     betAmount,
    winner,
    side,
  };

  await pool.query(
    `UPDATE marriage_albums
     SET coin_results = coin_results || $2::jsonb,
         updated_at = NOW()
     WHERE marriage_id = $1`,
    [marriageId, JSON.stringify(result)]
  );

  SafeNotify.toGame(`wedding:${marriageId}`, {
    type:   "coin_flip",
    result,
  });

  return result;
}

// ─────────────────────────────────────────────────────────────
// WITNESS DONATIONS
// ─────────────────────────────────────────────────────────────

/**
 * witnessDonate — Witness donates money during reception
 * 50% goes to each married player (split equally)
 */
export async function witnessDonate(
  witnessId:  number,
  marriageId: number,
  amount:     number
): Promise<{
  message:     string;
  walletMoney: string;
}> {
  if (amount < 1) throw new ValidationError("Minimum donation is $1");

  return withTransaction(async (client) => {
    // Verify witness is part of this wedding
    const wwR = await client.query(
      `SELECT id FROM wedding_witnesses
       WHERE marriage_id = $1 AND witness_id = $2 LIMIT 1`,
      [marriageId, witnessId]
    );
    if (!wwR.rows[0]) {
      throw new ValidationError("You are not a witness at this wedding.");
    }

    // Get witness wallet
    const witnessR = await client.query<{ money: string }>(
      `SELECT money::text FROM users WHERE id = $1 LIMIT 1`,
      [witnessId]
    );
    const witnessMoney = BigInt(witnessR.rows[0]?.money ?? "0");
    const amountBig    = BigInt(amount);

    if (witnessMoney < amountBig) {
      throw new ValidationError("Insufficient funds for this donation.");
    }

    // Deduct from witness
    const afterR = await client.query<{ money: string }>(
      `UPDATE users SET money = money - $2, updated_at = NOW()
       WHERE id = $1 RETURNING money::text AS money`,
      [witnessId, amountBig.toString()]
    );

    // Get married couple
    const marriageR = await client.query<{
      player1_id: number; player2_id: number;
    }>(
      `SELECT player1_id, player2_id FROM marriages WHERE id = $1`,
      [marriageId]
    );
    const m = marriageR.rows[0]!;

    // Split 50/50 to couple
    const half1 = amountBig / 2n;
    const half2 = amountBig - half1;

    await client.query(
      `UPDATE users SET money = money + $2, updated_at = NOW() WHERE id = $1`,
      [m.player1_id, half1.toString()]
    );
    await client.query(
      `UPDATE users SET money = money + $2, updated_at = NOW() WHERE id = $1`,
      [m.player2_id, half2.toString()]
    );

    // Track donation in witness record
    await client.query(
      `UPDATE wedding_witnesses
       SET donation = donation + $3
       WHERE marriage_id = $1 AND witness_id = $2`,
      [marriageId, witnessId, amountBig.toString()]
    );

    // Update album total
    await client.query(
      `UPDATE marriage_albums
       SET total_donated = total_donated + $2, updated_at = NOW()
       WHERE marriage_id = $1`,
      [marriageId, amountBig.toString()]
    );

    // Broadcast
    const userR = await client.query<{ username: string }>(
      `SELECT username FROM users WHERE id = $1`, [witnessId]
    );
    SafeNotify.toGame(`wedding:${marriageId}`, {
      type:     "donation",
      from:     userR.rows[0]?.username ?? "A witness",
      amount:   amount,
    });

    logger.info("[Ceremony] Witness donation", {
      witnessId, marriageId, amount,
    });

    return {
      message:     `Donated $${amount.toLocaleString()} to the newlyweds!`,
      walletMoney: afterR.rows[0]!.money,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// MARRIAGE ALBUM
// ─────────────────────────────────────────────────────────────

export async function getMarriageAlbum(
  marriageId: number,
  userId:     number  // must be player1 or player2
): Promise<{
  album:      unknown;
  witnesses:  unknown[];
  marriage:   unknown;
} | null> {
  const [albumR, witnessR, marriageR] = await Promise.all([
    pool.query(
      `SELECT * FROM marriage_albums WHERE marriage_id = $1`,
      [marriageId]
    ),
    pool.query(
      `SELECT ww.witness_id, u.username, ww.side, ww.status, ww.donation::text,
              ww.attended
       FROM wedding_witnesses ww
       JOIN users u ON u.id = ww.witness_id
       WHERE ww.marriage_id = $1
       ORDER BY ww.side, ww.created_at`,
      [marriageId]
    ),
    pool.query(
      `SELECT m.*, rt.name AS ring_name, rt.slug AS ring_slug,
              rt.reception_minutes,
              u1.username AS player1_name, u2.username AS player2_name
       FROM marriages m
       JOIN ring_types rt ON rt.id = m.ring_type_id
       JOIN users u1 ON u1.id = m.player1_id
       JOIN users u2 ON u2.id = m.player2_id
       WHERE m.id = $1`,
      [marriageId]
    ),
  ]);

  if (!albumR.rows[0]) return null;

  // Only the married couple can view their album
  const marriage = marriageR.rows[0] as { player1_id?: number; player2_id?: number } | undefined;
  if (marriage && marriage.player1_id !== userId && marriage.player2_id !== userId) {
    throw new (await import("../utils/errors")).ValidationError(
      "Only the married couple can view their wedding album."
    );
  }

  return {
    album:     albumR.rows[0],
    witnesses: witnessR.rows,
    marriage:  marriageR.rows[0],
  };
}

/**
 * Start reception — called when both players confirm "kiss"
 */
export async function startReception(
  marriageId: number
): Promise<{
  receptionEndsAt: string;
  minutes:         number;
}> {
  const ringR = await pool.query<{ reception_minutes: number }>(
    `SELECT rt.reception_minutes
     FROM marriages m
     JOIN ring_types rt ON rt.id = m.ring_type_id
     WHERE m.id = $1`,
    [marriageId]
  );
  const minutes = ringR.rows[0]?.reception_minutes ?? 2;
  const endsAt  = new Date(Date.now() + minutes * 60_000);

  await pool.query(
    `UPDATE marriage_albums
     SET reception_started_at = NOW(),
         reception_ended_at   = $2,
         updated_at           = NOW()
     WHERE marriage_id = $1`,
    [marriageId, endsAt]
  );

  // Mark all accepted witnesses as attended
  await pool.query(
    `UPDATE wedding_witnesses
     SET attended = TRUE, status = 'attended'
     WHERE marriage_id = $1 AND status = 'accepted'`,
    [marriageId]
  );

  // Update album witness list
  const witnessR = await pool.query(
    `SELECT u.username FROM wedding_witnesses ww
     JOIN users u ON u.id = ww.witness_id
     WHERE ww.marriage_id = $1 AND ww.attended = TRUE`,
    [marriageId]
  );
  await pool.query(
    `UPDATE marriage_albums
     SET witness_list = $2::jsonb
     WHERE marriage_id = $1`,
    [marriageId, JSON.stringify(witnessR.rows.map(r => r.username))]
  );

  SafeNotify.toGame(`wedding:${marriageId}`, {
    type:    "reception_started",
    endsAt:  endsAt.toISOString(),
    minutes,
  });

  logger.info("[Ceremony] Reception started", { marriageId, minutes });

  return {
    receptionEndsAt: endsAt.toISOString(),
    minutes,
  };
}
