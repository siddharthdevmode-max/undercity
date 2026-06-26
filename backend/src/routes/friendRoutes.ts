/**
 * friendRoutes.ts
 *
 * GET    /friends         → list my friends
 * POST   /friends/add     → add a friend
 * DELETE /friends/:id     → remove a friend
 */

import { Router }             from "express";
import { verifyFirebaseToken } from "../middleware/firebaseAuth";
import { checkBanStatus }      from "../middleware/banCheck";
import { bankLimiter }         from "../middleware/rateLimiter";
import { noCache }             from "../middleware/cacheHeaders";
import { asyncHandler }        from "../utils/asyncHandler";
import { validate }            from "../middleware/validate";
import { pool }                from "../config/database";
import { NotFoundError }       from "../utils/errors";
import { z }                   from "zod";
import {
  addFriend,
  removeFriend,
  getFriends,
} from "../services/friendService";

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
  body: z.object({ username: z.string().min(3).max(20) }),
});

router.get("/", bankLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const result = await getFriends(userId);
  res.json(result);
}));

router.post(
  "/add",
  bankLimiter,
  validate(addSchema),
  asyncHandler(async (req, res) => {
    const userId = await resolveUserId(req.firebaseUser!.uid);
    const { username } = req.body as { username: string };
    const result = await addFriend(userId, username);
    res.status(201).json(result);
  })
);

router.delete(
  "/:id",
  bankLimiter,
  asyncHandler(async (req, res) => {
    const userId   = await resolveUserId(req.firebaseUser!.uid);
    const friendId = parseInt(req.params["id"]!, 10);
    if (isNaN(friendId)) throw new NotFoundError("Friend");
    const result = await removeFriend(userId, friendId);
    res.json(result);
  })
);

export default router;
