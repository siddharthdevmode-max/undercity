/**
 * churchRoutes.ts
 *
 * GET  /church/status                     → full church state for user
 * GET  /church/rings                      → ring shop
 * GET  /church/records                    → public marriage records
 * GET  /church/records/:id                → single marriage record
 * GET  /church/charity                    → charity pool status
 *
 * POST /church/confess                    → confession (trust boost)
 * POST /church/reveal-attacker            → attack reveal
 * POST /church/tithe                      → setup tithe
 * DELETE /church/tithe                    → cancel tithe
 * POST /church/pray                       → divine intervention (jail)
 * POST /church/charity/donate             → donate to charity pool
 * POST /church/absolution                 → bounty reduction
 *
 * POST /church/propose                    → marriage proposal
 * POST /church/proposal/:id/respond       → accept/reject/delay proposal
 * POST /church/ceremony/:proposalId       → complete wedding ceremony
 * POST /church/blessing/renew             → monthly blessing renewal
 * POST /church/divorce                    → file for divorce
 * GET  /church/honeymoon                  → check honeymoon status
 */

import { Router }             from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { checkBanStatus }      from "../middleware/banCheck";
import { bankLimiter }         from "../middleware/rateLimiter";
import { noCache }             from "../middleware/cacheHeaders";
import { idempotencyCheck }    from "../middleware/idempotency";
import { asyncHandler }        from "../utils/asyncHandler";
import { validate }            from "../middleware/validate";
import { pool }                from "../config/database";
import { NotFoundError }       from "../utils/errors";
import { getPagination, buildPaginatedResponse } from "../utils/pagination";
import { z }                   from "zod";

import {
  getChurchStatus,
  confess,
  revealAttacker,
  setupTithe,
  cancelTithe,
  prayForRelease,
  donateToCharity,
  getCharityStatus,
  seekAbsolution,
  getRings,
  proposeMarriage,
  respondToProposal,
  completeCeremony,
  renewBlessing,
  fileDivorce,
  checkHoneymoon,
  getMarriageRecords,
  getMarriageById,
} from "../services/churchService";

const router = Router();
router.use(noCache);

// Applied per-route — public endpoints skip auth

// ─── Helper ─────────────────────────────────────────────────
async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid]
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

// ─── Schemas ─────────────────────────────────────────────────
const confessSchema = z.object({
  body: z.object({ amount: z.coerce.number().int().min(5000) }),
});

const revealSchema = z.object({
  body: z.object({ attackId: z.coerce.number().int().positive() }),
});

const titheSchema = z.object({
  body: z.object({ weeklyAmount: z.coerce.number().int().min(1000) }),
});

const praySchema = z.object({
  body: z.object({}),
});

const charityDonateSchema = z.object({
  body: z.object({ amount: z.coerce.number().int().min(1) }),
});

const proposeSchema = z.object({
  body: z.object({
    recipientUsername: z.string().min(3).max(20),
    ringSlug:          z.enum(["plastic","silver","gold","diamond","platinum","ruby"]),
    message:           z.string().max(300).optional(),
  }),
});

const respondSchema = z.object({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body:   z.object({
    response: z.enum(["accepted","rejected","delayed"]),
  }),
});

const ceremonySchema = z.object({
  params: z.object({ proposalId: z.coerce.number().int().positive() }),
  body:   z.object({
    donation: z.coerce.number().int().min(10000).max(1000000000),
  }),
});

// ─────────────────────────────────────────────────────────────
// READ ENDPOINTS
// ─────────────────────────────────────────────────────────────

router.get("/status", verifyFirebaseToken, checkBanStatus, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const status = await getChurchStatus(userId);
  res.json(status);
}));

router.get("/rings", asyncHandler(async (_req, res) => {
  const rings = await getRings();
  res.json({ rings });
}));

router.get("/charity", asyncHandler(async (_req, res) => {
  const status = await getCharityStatus();
  res.json(status);
}));

router.get("/records", asyncHandler(async (req, res) => {
  const { limit, offset, page } = getPagination(req);
  const { records, total } = await getMarriageRecords(limit, offset);
  res.json(buildPaginatedResponse(records, total, { page, limit, offset }));
}));

router.get("/records/:id", asyncHandler(async (req, res) => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) throw new NotFoundError("Marriage record");
  const record = await getMarriageById(id);
  res.json({ record });
}));

router.get("/honeymoon", verifyFirebaseToken, checkBanStatus, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await checkHoneymoon(userId);
  res.json(result);
}));

// ─────────────────────────────────────────────────────────────
// CHURCH SERVICES
// ─────────────────────────────────────────────────────────────

router.post(
  "/confess",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(confessSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { amount } = req.body as { amount: number };
    const result = await confess(userId, amount);
    res.json(result);
  })
);

router.post(
  "/reveal-attacker",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(revealSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { attackId } = req.body as { attackId: number };
    const result = await revealAttacker(userId, attackId);
    res.json(result);
  })
);

router.post(
  "/tithe",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(titheSchema),
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { weeklyAmount } = req.body as { weeklyAmount: number };
    const result = await setupTithe(userId, weeklyAmount);
    res.json(result);
  })
);

router.delete(
  "/tithe",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await cancelTithe(userId);
    res.json(result);
  })
);

router.post(
  "/pray",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(praySchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await prayForRelease(userId);
    res.json(result);
  })
);

router.post(
  "/charity/donate",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(charityDonateSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { amount } = req.body as { amount: number };
    const result = await donateToCharity(userId, amount);
    res.json(result);
  })
);

router.post(
  "/absolution",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await seekAbsolution(userId);
    res.json(result);
  })
);

// ─────────────────────────────────────────────────────────────
// MARRIAGE SYSTEM
// ─────────────────────────────────────────────────────────────

router.post(
  "/propose",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(proposeSchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { recipientUsername, ringSlug, message } =
      req.body as { recipientUsername: string; ringSlug: string; message?: string };
    const result = await proposeMarriage(userId, recipientUsername, ringSlug, message);
    res.status(201).json(result);
  })
);

router.post(
  "/proposal/:id/respond",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(respondSchema),
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const proposalId = parseInt(req.params["id"]!, 10);
    const { response } = req.body as { response: "accepted" | "rejected" | "delayed" };
    const result = await respondToProposal(userId, proposalId, response);
    res.json(result);
  })
);

router.post(
  "/ceremony/:proposalId",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  validate(ceremonySchema),
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const proposalId = parseInt(req.params["proposalId"]!, 10);
    const { donation } = req.body as { donation: number };
    const result = await completeCeremony(userId, proposalId, donation);
    res.status(201).json(result);
  })
);

router.post(
  "/blessing/renew",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await renewBlessing(userId);
    res.json(result);
  })
);

router.post(
  "/divorce",
  verifyFirebaseToken, checkBanStatus, bankLimiter,
  idempotencyCheck,
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const result = await fileDivorce(userId);
    res.json(result);
  })
);

export default router;
