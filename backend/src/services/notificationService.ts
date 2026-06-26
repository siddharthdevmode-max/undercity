/**
 * notificationService.ts
 *
 * Handles persistent notifications (DB inbox) + real-time delivery (socket).
 *
 * Usage:
 *   await notify(userId, firebaseUid, { type, title, message, link, metadata })
 *
 * The notification is:
 *   1. Saved to DB (persistent inbox, survives disconnect)
 *   2. Pushed via socket if user is online (instant)
 */

import { pool }        from "../config/database";
import { SafeNotify }  from "../config/socket";
import { logger }      from "../utils/logger";

// ─────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────

export type NotificationType =
  | "proposal_received"
  | "proposal_accepted"
  | "proposal_rejected"
  | "proposal_delayed"
  | "ceremony_completed"
  | "blessing_renewed"
  | "blessing_expiring"
  | "blessing_expired"
  | "vault_matured"
  | "overseas_matured"
  | "charity_triggered"
  | "attacked"
  | "divorced"
  | "tithe_failed"
  | "tithe_deducted"
  | "headhunt_placed"
  | "headhunt_claimed"
  | "headhunt_expired"
  | "headhunt_survived"
  | "friend_added"
  | "system";

export interface CreateNotification {
  type:      NotificationType;
  title:     string;
  message:   string;
  link?:     string;
  metadata?: Record<string, unknown>;
}

export interface Notification {
  id:         number;
  user_id:    number;
  type:       NotificationType;
  title:      string;
  message:    string;
  link:       string | null;
  metadata:   Record<string, unknown>;
  read_at:    string | null;
  created_at: string;
}

// ─────────────────────────────────────────────────────────────
// CORE NOTIFY FUNCTION
// ─────────────────────────────────────────────────────────────

/**
 * Send a notification to a user.
 * Saves to DB and pushes via socket if online.
 *
 * @param userId     - DB user ID
 * @param firebaseUid - Firebase UID (for socket room)
 * @param data       - notification content
 */
export async function notify(
  userId:      number,
  firebaseUid: string,
  data:        CreateNotification
): Promise<void> {
  try {
    // 1. Save to DB
    const r = await pool.query<{ id: number }>(
      `INSERT INTO notifications
         (user_id, type, title, message, link, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        userId,
        data.type,
        data.title,
        data.message,
        data.link   ?? null,
        JSON.stringify(data.metadata ?? {}),
      ]
    );

    // 2. Push via socket if user is online
    SafeNotify.toUser(firebaseUid, "notification", {
      id:         r.rows[0]?.id,
      type:       data.type,
      title:      data.title,
      message:    data.message,
      link:       data.link    ?? null,
      metadata:   data.metadata ?? {},
      created_at: new Date().toISOString(),
    });

    // 3. Also push unread count update
    const countR = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM notifications
       WHERE user_id = $1 AND read_at IS NULL`,
      [userId]
    );
    SafeNotify.toUser(firebaseUid, "notifications:count", {
      unread: parseInt(countR.rows[0]?.count ?? "0", 10),
    });

  } catch (err) {
    // Non-fatal — never let notification failure break the main flow
    logger.warn("[Notifications] Failed to send notification", {
      userId,
      type:  data.type,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Send to multiple users at once (e.g. charity threshold)
 */
export async function notifyMany(
  users: { userId: number; firebaseUid: string }[],
  data:  CreateNotification
): Promise<void> {
  await Promise.allSettled(
    users.map((u) => notify(u.userId, u.firebaseUid, data))
  );
}

/**
 * Broadcast to ALL online users via socket only (no DB save)
 * Used for server-wide events like charity buff triggered
 */
export function broadcastNotification(data: Omit<CreateNotification, "type"> & {
  type: "charity_triggered" | "system";
}): void {
  SafeNotify.broadcast("notification", {
    type:       data.type,
    title:      data.title,
    message:    data.message,
    link:       data.link    ?? null,
    metadata:   data.metadata ?? {},
    created_at: new Date().toISOString(),
  });
}

// ─────────────────────────────────────────────────────────────
// INBOX QUERIES
// ─────────────────────────────────────────────────────────────

export async function getNotifications(
  userId: number,
  limit   = 30,
  offset  = 0
): Promise<{ notifications: Notification[]; unread: number; total: number }> {
  const [rowsR, countR, unreadR] = await Promise.all([
    pool.query<Notification>(
      `SELECT id, user_id, type, title, message, link,
              metadata, read_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    ),
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM notifications WHERE user_id = $1`,
      [userId]
    ),
    pool.query<{ unread: number }>(
      `SELECT COUNT(*)::int AS unread
       FROM notifications
       WHERE user_id = $1 AND read_at IS NULL`,
      [userId]
    ),
  ]);

  return {
    notifications: rowsR.rows,
    unread:        unreadR.rows[0]?.unread ?? 0,
    total:         countR.rows[0]?.total  ?? 0,
  };
}

export async function markAllRead(userId: number): Promise<void> {
  await pool.query(
    `UPDATE notifications
     SET read_at = NOW()
     WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
}

export async function markRead(
  userId:         number,
  notificationId: number
): Promise<void> {
  await pool.query(
    `UPDATE notifications
     SET read_at = NOW()
     WHERE id = $1 AND user_id = $2 AND read_at IS NULL`,
    [notificationId, userId]
  );
}

export async function getUnreadCount(userId: number): Promise<number> {
  const r = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM notifications
     WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  return r.rows[0]?.count ?? 0;
}

export async function deleteNotification(
  userId:         number,
  notificationId: number
): Promise<void> {
  await pool.query(
    `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
    [notificationId, userId]
  );
}

// ─────────────────────────────────────────────────────────────
// TYPED NOTIFICATION HELPERS
// ─────────────────────────────────────────────────────────────

export const Notifications = {

  proposalReceived(
    recipient: { userId: number; firebaseUid: string },
    proposer:  { username: string },
    ring:      { name: string }
  ) {
    return notify(recipient.userId, recipient.firebaseUid, {
      type:    "proposal_received",
      title:   "💍 Marriage Proposal",
      message: `${proposer.username} proposed to you with a ${ring.name}!`,
      link:    "/church",
      metadata: { proposerUsername: proposer.username, ringName: ring.name },
    });
  },

  proposalAccepted(
    proposer:  { userId: number; firebaseUid: string },
    recipient: { username: string }
  ) {
    return notify(proposer.userId, proposer.firebaseUid, {
      type:    "proposal_accepted",
      title:   "💍 Proposal Accepted!",
      message: `${recipient.username} accepted your proposal! Visit the church to complete the ceremony.`,
      link:    "/church",
      metadata: { recipientUsername: recipient.username },
    });
  },

  proposalRejected(
    proposer:  { userId: number; firebaseUid: string },
    recipient: { username: string }
  ) {
    return notify(proposer.userId, proposer.firebaseUid, {
      type:    "proposal_rejected",
      title:   "💔 Proposal Rejected",
      message: `${recipient.username} declined your proposal. Your ring has been refunded.`,
      link:    "/church",
      metadata: { recipientUsername: recipient.username },
    });
  },

  proposalDelayed(
    proposer:  { userId: number; firebaseUid: string },
    recipient: { username: string }
  ) {
    return notify(proposer.userId, proposer.firebaseUid, {
      type:    "proposal_delayed",
      title:   "⏳ Proposal Delayed",
      message: `${recipient.username} needs more time to decide. Your proposal has been extended 7 days.`,
      link:    "/church",
      metadata: { recipientUsername: recipient.username },
    });
  },

  ceremonyCompleted(
    player: { userId: number; firebaseUid: string },
    spouse: { username: string },
    ring:   { name: string }
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "ceremony_completed",
      title:   "🎊 Married!",
      message: `You are now married to ${spouse.username}! Sacred Union blessing is active.`,
      link:    "/church",
      metadata: { spouseUsername: spouse.username, ringName: ring.name },
    });
  },

  blessingRenewed(
    player: { userId: number; firebaseUid: string },
    spouse: { username: string }
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "blessing_renewed",
      title:   "✨ Blessing Renewed",
      message: `Sacred Union with ${spouse.username} renewed for another month. +10% crime rewards, +5% XP.`,
      link:    "/church",
      metadata: { spouseUsername: spouse.username },
    });
  },

  blessingExpiring(
    player: { userId: number; firebaseUid: string },
    spouse: { username: string },
    daysLeft: number
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "blessing_expiring",
      title:   "⚠️ Blessing Expiring Soon",
      message: `Your Sacred Union with ${spouse.username} expires in ${daysLeft} days. Both must visit church to renew.`,
      link:    "/church",
      metadata: { spouseUsername: spouse.username, daysLeft },
    });
  },

  vaultMatured(
    player:  { userId: number; firebaseUid: string },
    deposit: { amount: string; payout: string }
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "vault_matured",
      title:   "🏦 Vault Deposit Ready",
      message: `Your vault deposit of $${Number(deposit.amount).toLocaleString()} has matured. Claim $${Number(deposit.payout).toLocaleString()} now.`,
      link:    "/bank",
      metadata: { amount: deposit.amount, payout: deposit.payout },
    });
  },

  overseasMatured(
    player:   { userId: number; firebaseUid: string },
    deposit:  { amount: string; payout: string },
    bankName: string
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "overseas_matured",
      title:   "🌍 Overseas Deposit Ready",
      message: `Your deposit at ${bankName} has matured. Claim $${Number(deposit.payout).toLocaleString()} now.`,
      link:    "/bank",
      metadata: { amount: deposit.amount, payout: deposit.payout, bankName },
    });
  },

  charityTriggered(totalDonated: string) {
    broadcastNotification({
      type:    "charity_triggered",
      title:   "🎉 Divine Providence!",
      message: `The Church charity fund reached its goal! All players receive Divine Providence buff for 48 hours.`,
      link:    "/church",
      metadata: { totalDonated },
    });
  },

  attacked(
    victim:   { userId: number; firebaseUid: string },
    attacker: { username: string },
    result:   string,
    stolen:   number
  ) {
    const msg = result === "hospitalized"
      ? `You were hospitalized by ${attacker.username}!`
      : stolen > 0
      ? `${attacker.username} mugged you for $${stolen.toLocaleString()}!`
      : `${attacker.username} attacked you!`;

    return notify(victim.userId, victim.firebaseUid, {
      type:    "attacked",
      title:   "⚔️ You Were Attacked",
      message: msg,
      link:    "/attack",
      metadata: { attackerUsername: attacker.username, result, stolen },
    });
  },

  divorced(
    spouse:   { userId: number; firebaseUid: string },
    filer:    { username: string },
    payout:   string
  ) {
    return notify(spouse.userId, spouse.firebaseUid, {
      type:    "divorced",
      title:   "💔 Divorce Filed",
      message: `${filer.username} filed for divorce. You received $${Number(payout).toLocaleString()} as settlement.`,
      link:    "/church",
      metadata: { filerUsername: filer.username, payout },
    });
  },

  titheFailed(
    player: { userId: number; firebaseUid: string },
    amount: string
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "tithe_failed",
      title:   "⚠️ Tithe Payment Failed",
      message: `Could not deduct $${Number(amount).toLocaleString()} tithe — insufficient funds. Tithe cancelled.`,
      link:    "/church",
      metadata: { amount },
    });
  },

  titheDeducted(
    player: { userId: number; firebaseUid: string },
    amount: string
  ) {
    return notify(player.userId, player.firebaseUid, {
      type:    "tithe_deducted",
      title:   "🙏 Tithe Deducted",
      message: `Weekly tithe of $${Number(amount).toLocaleString()} donated to the Church.`,
      link:    "/church",
      metadata: { amount },
    });
  },

  headhuntPlaced(
    target:     { userId: number; firebaseUid: string },
    placer:     { name: string; isAnonymous: boolean },
    headhunt:   { amount: string; colour: string }
  ) {
    const who = placer.isAnonymous ? "Anonymous" : placer.name;
    return notify(target.userId, target.firebaseUid, {
      type:    "headhunt_placed",
      title:   "🎯 Headhunt Placed On You",
      message: `${who} placed a $${Number(headhunt.amount).toLocaleString()} headhunt on you.`,
      link:    "/headhunt",
      metadata: { placerName: who, amount: headhunt.amount, colour: headhunt.colour },
    });
  },

  headhuntClaimed(
    claimer: { userId: number; firebaseUid: string },
    target:  { username: string },
    payout:  string
  ) {
    return notify(claimer.userId, claimer.firebaseUid, {
      type:    "headhunt_claimed",
      title:   "💰 Headhunt Claimed!",
      message: `You claimed a $${Number(payout).toLocaleString()} headhunt on ${target.username}!`,
      link:    "/headhunt",
      metadata: { targetUsername: target.username, payout },
    });
  },

  headhuntPlacerNotified(
    placer:  { userId: number; firebaseUid: string },
    target:  { username: string }
  ) {
    return notify(placer.userId, placer.firebaseUid, {
      type:    "headhunt_claimed",
      title:   "🎯 Your Target Was Claimed",
      message: `Your headhunt on ${target.username} has been claimed.`,
      link:    "/headhunt",
      metadata: { targetUsername: target.username },
    });
  },

  headhuntTargetClaimed(
    target:  { userId: number; firebaseUid: string },
    payout:  string
  ) {
    return notify(target.userId, target.firebaseUid, {
      type:    "headhunt_claimed",
      title:   "💀 Headhunt Claimed Against You",
      message: `A $${Number(payout).toLocaleString()} headhunt on you was claimed. You survived but the hunter got paid.`,
      link:    "/headhunt",
      metadata: { payout },
    });
  },

  headhuntExpiredPlacer(
    placer:  { userId: number; firebaseUid: string },
    target:  { username: string }
  ) {
    return notify(placer.userId, placer.firebaseUid, {
      type:    "headhunt_expired",
      title:   "⏰ Headhunt Expired",
      message: `Your headhunt on ${target.username} expired unclaimed. No refund.`,
      link:    "/headhunt",
      metadata: { targetUsername: target.username },
    });
  },

  headhuntSurvived(
    target: { userId: number; firebaseUid: string }
  ) {
    return notify(target.userId, target.firebaseUid, {
      type:    "headhunt_survived",
      title:   "✅ You Survived a Headhunt",
      message: "A headhunt on you has expired unclaimed. You survived.",
      link:    "/headhunt",
      metadata: {},
    });
  },

  friendAdded(
    user:   { userId: number; firebaseUid: string },
    friend: { username: string }
  ) {
    return notify(user.userId, user.firebaseUid, {
      type:    "friend_added",
      title:   "👤 Friend Added",
      message: `${friend.username} added to your friends list.`,
      link:    "/friends",
      metadata: { friendUsername: friend.username },
    });
  },

};
