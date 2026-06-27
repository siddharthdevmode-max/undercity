/**
 * relationshipRoutes.ts
 *
 * Unified friend/enemy/target system
 *
 * GET  /relationships            → all relationships (friends, enemies, targets)
 * GET  /relationships/:type      → list by type (friend/enemy/target)
 * POST /relationships/add        → add relationship
 * DELETE /relationships/:type/:targetId → remove relationship
 */

import { Router }              from "express";
import { verifyFirebaseToken }  from "../middleware/firebaseAuth";
import { checkBanStatus }       from "../middleware/banCheck";
import { bankLimiter }          from "../middleware/rateLimiter";
import { noCache }              from "../middleware/cacheHeaders";
import { asyncHandler }         from "../utils/asyncHandler";
import { validate }             from "../middleware/validate";
import { pool }                 from "../config/database";
import { NotFoundError }        from "../utils/errors";
import { z }                    from "zod";
import {
  addRelationship,
  removeRelationship,
  getRelationships,
  getAllRelationships,
  type RelationshipType,
  getMutualCircle,
} from "../services/relationshipService";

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

const addSchema = z.object({
  body: z.object({
    username: z.string().min(3).max(20),
    type:     z.enum(["friend", "enemy", "target"]),
  }),
});

// GET /relationships — all types
router.get("/", bankLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getAllRelationships(userId);
  res.json(result);
}));


// GET /relationships/mutual-circle — spouse's mutual friends
router.get("/mutual-circle", bankLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getMutualCircle(userId);
  res.json(result);
}));

// GET /relationships/:type — specific type
router.get("/:type", bankLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const type   = req.params["type"] as RelationshipType;
  if (!["friend", "enemy", "target"].includes(type)) {
    throw new NotFoundError("Relationship type");
  }
  const result = await getRelationships(userId, type);
  res.json(result);
}));

// POST /relationships/add — add any type
router.post("/add", bankLimiter, validate(addSchema), asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const { username, type } = req.body as { username: string; type: RelationshipType };
  const result = await addRelationship(userId, username, type);
  res.status(201).json(result);
}));

// DELETE /relationships/:type/:targetId — remove
router.delete("/:type/:targetId", bankLimiter, asyncHandler(async (req, res) => {
  const userId   = await resolveUserId(req.firebaseUser!.uid);
  const type     = req.params["type"] as RelationshipType;
  const targetId = parseInt(req.params["targetId"]!, 10);
  if (!["friend", "enemy", "target"].includes(type) || isNaN(targetId)) {
    throw new NotFoundError("Relationship");
  }
  const result = await removeRelationship(userId, targetId, type);
  res.json(result);
}));

export default router;
