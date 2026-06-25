/**
 * notificationRoutes.ts
 *
 * GET    /notifications           → inbox (paginated)
 * GET    /notifications/unread    → unread count only
 * POST   /notifications/read-all  → mark all as read
 * POST   /notifications/:id/read  → mark one as read
 * DELETE /notifications/:id       → delete one
 */

import { Router }              from "express";
import { verifyFirebaseToken }  from "../middleware/firebaseAuth";
import { checkBanStatus }       from "../middleware/banCheck";
import { authMeLimiter }        from "../middleware/rateLimiter";
import { privateCache, noCache } from "../middleware/cacheHeaders";
import { asyncHandler }         from "../utils/asyncHandler";
import { pool }                 from "../config/database";
import { NotFoundError }        from "../utils/errors";
import { getPagination, buildPaginatedResponse } from "../utils/pagination";
import {
  getNotifications,
  markAllRead,
  markRead,
  getUnreadCount,
  deleteNotification,
} from "../services/notificationService";

const router = Router();
router.use(verifyFirebaseToken, checkBanStatus);

async function resolveUserId(uid: string): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `SELECT id FROM users WHERE firebase_uid = $1 AND deleted_at IS NULL LIMIT 1`,
    [uid]
  );
  if (!r.rows[0]) throw new NotFoundError("User");
  return r.rows[0].id;
}

// GET /notifications — full inbox
router.get("/", authMeLimiter, noCache, asyncHandler(async (req, res) => {
  const userId              = await resolveUserId(req.firebaseUser!.uid);
  const { limit, offset, page } = getPagination(req);
  const result = await getNotifications(userId, limit, offset);
  res.json({
    ...buildPaginatedResponse(result.notifications, result.total, { page, limit, offset }),
    unread: result.unread,
  });
}));

// GET /notifications/unread — count only (lightweight, cached)
router.get("/unread", authMeLimiter, privateCache, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const unread = await getUnreadCount(userId);
  res.json({ unread });
}));

// POST /notifications/read-all
router.post("/read-all", authMeLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  await markAllRead(userId);
  res.json({ message: "All notifications marked as read" });
}));

// POST /notifications/:id/read
router.post("/:id/read", authMeLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const id     = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) throw new NotFoundError("Notification");
  await markRead(userId, id);
  res.json({ message: "Notification marked as read" });
}));

// DELETE /notifications/:id
router.delete("/:id", authMeLimiter, asyncHandler(async (req, res) => {
  const userId = await resolveUserId(req.firebaseUser!.uid);
  const id     = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) throw new NotFoundError("Notification");
  await deleteNotification(userId, id);
  res.json({ message: "Notification deleted" });
}));

export default router;
