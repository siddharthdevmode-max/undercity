/**
 * jailRoutes.ts
 *
 * GET  /jail/status              → jail status for current user
 * GET  /jail/status/:username    → jail status for any player
 * POST /jail/bail                → post bail (self)
 * POST /jail/bail/:username      → post bail for another player
 */

import { Router }              from "express";
import { verifyFirebaseToken }  from "../middleware/firebaseAuth";
import { checkBanStatus }       from "../middleware/banCheck";
import { bankLimiter }          from "../middleware/rateLimiter";
import { noCache }              from "../middleware/cacheHeaders";
import { idempotencyCheck }     from "../middleware/idempotency";
import { asyncHandler }         from "../utils/asyncHandler";
import { pool }                 from "../config/database";
import { NotFoundError }        from "../utils/errors";
import { postBail }             from "../services/attackService";

const router = Router();
router.use(verifyFirebaseToken, checkBanStatus, noCache);

async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid]
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

async function resolveByUsername(username: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
    [username]
  );
  if (!r.rows[0]) throw new NotFoundError("Player");
  return r.rows[0].id;
}

// GET /jail/status — own jail status
router.get("/status", asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const r = await pool.query(
    `SELECT jail_until, federal_jail_until, hospital_until
     FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const user = r.rows[0] as {
    jail_until: string | null;
    federal_jail_until: string | null;
    hospital_until: string | null;
  };

  const now = Date.now();
  const jailRemaining = user.jail_until
    ? Math.max(0, Math.ceil((new Date(user.jail_until).getTime() - now) / 1000))
    : 0;
  const fedRemaining = user.federal_jail_until
    ? Math.max(0, Math.ceil((new Date(user.federal_jail_until).getTime() - now) / 1000))
    : 0;

  // Bail cost: $1,000/min remaining (min $10K)
  const bailAmount = jailRemaining > 0
    ? Math.max(10000, Math.ceil(jailRemaining / 60) * 1000)
    : 0;

  res.json({
    inJail:        jailRemaining > 0,
    inFederalJail: fedRemaining > 0,
    jailRemaining,
    federalJailRemaining: fedRemaining,
    bailAmount:    bailAmount.toString(),
    bailAvailable: jailRemaining > 0 && fedRemaining === 0,
    selfBailLocked: true,  // unlocks with education system
  });
}));

// GET /jail/status/:username — check another player's jail
router.get("/status/:username", asyncHandler(async (req, res) => {
  const username = req.params["username"]!;
  const targetId = await resolveByUsername(username);

  const r = await pool.query(
    `SELECT jail_until, federal_jail_until
     FROM users WHERE id = $1 LIMIT 1`,
    [targetId]
  );
  const user = r.rows[0] as {
    jail_until: string | null;
    federal_jail_until: string | null;
  };

  const now = Date.now();
  const jailRemaining = user.jail_until
    ? Math.max(0, Math.ceil((new Date(user.jail_until).getTime() - now) / 1000))
    : 0;
  const fedRemaining = user.federal_jail_until
    ? Math.max(0, Math.ceil((new Date(user.federal_jail_until).getTime() - now) / 1000))
    : 0;

  const bailAmount = jailRemaining > 0
    ? Math.max(10000, Math.ceil(jailRemaining / 60) * 1000)
    : 0;

  res.json({
    username,
    inJail:        jailRemaining > 0,
    inFederalJail: fedRemaining > 0,
    jailRemaining,
    federalJailRemaining: fedRemaining,
    bailAmount:    bailAmount.toString(),
    bailAvailable: jailRemaining > 0 && fedRemaining === 0,
    selfBailLocked: true,  // unlocks with education system
  });
}));

// POST /jail/bail — self-bail LOCKED
// Will unlock via education system in future update
router.post("/bail", bankLimiter, asyncHandler(async (_req, res) => {
  res.status(403).json({
    error: "SELF_BAIL_LOCKED",
    message: "Self-bail is not yet available. A friend or gang member must bail you out.",
    hint: "Ask someone to visit /jail/bail/:username to post your bail.",
  });
}));

// POST /jail/bail/:username — bail another player
router.post("/bail/:username", bankLimiter, idempotencyCheck, asyncHandler(async (req, res) => {
  const userId   = await resolveUserId(req.firebaseUser!.uid);
  const username = req.params["username"]!;
  const targetId = await resolveByUsername(username);
  const result   = await postBail(userId, targetId);
  res.json(result);
}));

export default router;
