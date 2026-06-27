/**
 * ceremonyRoutes.ts
 *
 * Real-time wedding ceremony management
 *
 * POST /ceremony/invite-witness     → invite a witness
 * POST /ceremony/accept-invite      → accept witness invite
 * POST /ceremony/decline-invite     → decline witness invite
 * GET  /ceremony/:marriageId/witnesses → get witness list
 * POST /ceremony/:marriageId/ready  → signal ceremony ready
 * POST /ceremony/:marriageId/chat   → send ceremony message
 * POST /ceremony/:marriageId/trivia → submit trivia question
 * POST /ceremony/:marriageId/coin   → coin flip game
 * POST /ceremony/:marriageId/donate → witness donation
 * POST /ceremony/:marriageId/start-reception → start reception timer
 * GET  /ceremony/:marriageId/album  → view marriage album
 */

import { Router }              from "express";
import { verifyFirebaseToken }  from "../middleware/firebaseAuth";
import { checkBanStatus }       from "../middleware/banCheck";
import { bankLimiter }          from "../middleware/rateLimiter";
import { noCache }              from "../middleware/cacheHeaders";
import { asyncHandler }         from "../utils/asyncHandler";
import { pool }                 from "../config/database";
import { NotFoundError }        from "../utils/errors";
import { z }                    from "zod";
import { validate }             from "../middleware/validate";
import {
  inviteWitness,
  acceptWitnessInvite,
  declineWitnessInvite,
  getWitnesses,
  signalReady,
  sendCeremonyMessage,
  submitTrivia,
  coinFlip,
  witnessDonate,
  getMarriageAlbum,
  startReception,
} from "../services/ceremonyService";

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

// ─── Schemas ─────────────────────────────────────────────────
const inviteSchema = z.object({
  body: z.object({
    marriageId:      z.coerce.number().int().positive(),
    witnessUsername:  z.string().min(3).max(20),
    side:            z.enum(["player1", "player2"]),
  }),
});

const inviteResponseSchema = z.object({
  body: z.object({
    marriageId: z.coerce.number().int().positive(),
  }),
});

const chatSchema = z.object({
  body: z.object({
    message: z.string().min(1).max(500),
    type:    z.enum(["vow", "chat", "toast"]).default("chat"),
  }),
});

const triviaSchema = z.object({
  body: z.object({
    question: z.string().min(1).max(300),
  }),
});

const coinSchema = z.object({
  body: z.object({
    player1Name: z.string(),
    player2Name: z.string(),
    betAmount:   z.coerce.number().int().min(0),
  }),
});

const donateSchema = z.object({
  body: z.object({
    amount: z.coerce.number().int().min(1),
  }),
});

// ─── Routes ──────────────────────────────────────────────────

router.post("/invite-witness", bankLimiter, validate(inviteSchema),
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { marriageId, witnessUsername, side } =
      req.body as { marriageId: number; witnessUsername: string; side: "player1" | "player2" };
    const result = await inviteWitness(userId, marriageId, witnessUsername, side);
    res.json(result);
  })
);

router.post("/accept-invite", bankLimiter, validate(inviteResponseSchema),
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { marriageId } = req.body as { marriageId: number };
    const result = await acceptWitnessInvite(userId, marriageId);
    res.json(result);
  })
);

router.post("/decline-invite", bankLimiter, validate(inviteResponseSchema),
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { marriageId } = req.body as { marriageId: number };
    const result = await declineWitnessInvite(userId, marriageId);
    res.json(result);
  })
);

router.get("/:marriageId/witnesses", asyncHandler(async (req, res) => {
  const marriageId = parseInt(req.params["marriageId"]!, 10);
  if (isNaN(marriageId)) throw new NotFoundError("Marriage");
  const result = await getWitnesses(marriageId);
  res.json(result);
}));

router.post("/:marriageId/ready", bankLimiter, asyncHandler(async (req, res) => {
  const userId     = await resolveUserId(req.firebaseUser!.uid);
  const marriageId = parseInt(req.params["marriageId"]!, 10);
  if (isNaN(marriageId)) throw new NotFoundError("Marriage");
  const state = await signalReady(userId, marriageId);
  res.json(state);
}));

router.post("/:marriageId/chat", bankLimiter, validate(chatSchema),
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const marriageId = parseInt(req.params["marriageId"]!, 10);
    if (isNaN(marriageId)) throw new NotFoundError("Marriage");
    const { message, type } = req.body as { message: string; type: "vow" | "chat" | "toast" };
    const result = await sendCeremonyMessage(userId, marriageId, message, type);
    res.json(result);
  })
);

router.post("/:marriageId/trivia", bankLimiter, validate(triviaSchema),
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const marriageId = parseInt(req.params["marriageId"]!, 10);
    if (isNaN(marriageId)) throw new NotFoundError("Marriage");
    const { question } = req.body as { question: string };
    const result = await submitTrivia(userId, marriageId, question);
    res.json(result);
  })
);

router.post("/:marriageId/coin", bankLimiter, validate(coinSchema),
  asyncHandler(async (req, res) => {
    const marriageId = parseInt(req.params["marriageId"]!, 10);
    if (isNaN(marriageId)) throw new NotFoundError("Marriage");
    const { player1Name, player2Name, betAmount } =
      req.body as { player1Name: string; player2Name: string; betAmount: number };
    const result = await coinFlip(marriageId, player1Name, player2Name, betAmount);
    res.json(result);
  })
);

router.post("/:marriageId/donate", bankLimiter, validate(donateSchema),
  asyncHandler(async (req, res) => {
    const userId     = await resolveUserId(req.firebaseUser!.uid);
    const marriageId = parseInt(req.params["marriageId"]!, 10);
    if (isNaN(marriageId)) throw new NotFoundError("Marriage");
    const { amount } = req.body as { amount: number };
    const result = await witnessDonate(userId, marriageId, amount);
    res.json(result);
  })
);

router.post("/:marriageId/start-reception", bankLimiter, asyncHandler(async (req, res) => {
  const marriageId = parseInt(req.params["marriageId"]!, 10);
  if (isNaN(marriageId)) throw new NotFoundError("Marriage");
  const result = await startReception(marriageId);
  res.json(result);
}));

router.get("/:marriageId/album", asyncHandler(async (req, res) => {
  const userId     = await resolveUserId(req.firebaseUser!.uid);
  const marriageId = parseInt(req.params["marriageId"]!, 10);
  if (isNaN(marriageId)) throw new NotFoundError("Marriage");
  const album = await getMarriageAlbum(marriageId, userId);
  if (!album) throw new NotFoundError("Album");
  res.json(album);
}));

export default router;
