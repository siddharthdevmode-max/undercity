"use strict";
// ============================================================
// UNDERCITY — BULLBOARD SERVER
// Production-grade BullMQ dashboard with basic auth
// ============================================================

const express    = require("express");
const Redis      = require("ioredis");
const { Queue }  = require("bullmq");
const { createBullBoard } = require("@bull-board/api");
const { BullMQAdapter }   = require("@bull-board/api/bullMQAdapter");
const { ExpressAdapter }  = require("@bull-board/express");

// ── Config ───────────────────────────────────────────────────
const REDIS_HOST     = process.env.REDIS_HOST     || "redis";
const REDIS_PORT     = parseInt(process.env.REDIS_PORT || "6379", 10);
const REDIS_PASSWORD = process.env.REDIS_PASSWORD  || undefined;
const PORT           = parseInt(process.env.PORT   || "8082", 10);
const BULL_USER      = process.env.BULL_USER       || "admin";
const BULL_PASSWORD  = process.env.BULL_PASSWORD   || "undercity_admin";

// ── Redis connection ─────────────────────────────────────────
const connection = {
  host:                 REDIS_HOST,
  port:                 REDIS_PORT,
  password:             REDIS_PASSWORD || undefined,
  connectTimeout:       10_000,
  maxRetriesPerRequest: null,
  enableReadyCheck:     false,
  lazyConnect:          false,
  retryStrategy: (times) => {
    if (times > 10) return null; // Stop retrying
    return Math.min(times * 500, 5000);
  },
};

// ── Queue definitions (must match backend/src/queues/index.ts) ─
const QUEUE_NAMES = [
  "email",
  "game-tick",
  "payment-webhook",
  "trust-recovery",
  "database-backup",
  "idempotency-cleanup",
  "headhunt-expiry",
  "notification-delivery",
];

// ── Create queues ─────────────────────────────────────────────
const queues = QUEUE_NAMES.map(
  (name) => new Queue(name, { connection }),
);

// ── BullBoard setup ───────────────────────────────────────────
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/");

createBullBoard({
  queues:        queues.map((q) => new BullMQAdapter(q)),
  serverAdapter,
  options: {
    uiConfig: {
      boardTitle: "Undercity — Queue Monitor",
      favIcon: {
        default: "static/images/bull.svg",
      },
    },
  },
});

// ── Express app ───────────────────────────────────────────────
const app = express();

// Basic auth middleware
function basicAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Basic ")) {
    res.set("WWW-Authenticate", 'Basic realm="Undercity BullBoard"');
    return res.status(401).send("Authentication required");
  }

  const base64 = authHeader.slice("Basic ".length);
  const [user, pass] = Buffer.from(base64, "base64").toString().split(":");

  if (user === BULL_USER && pass === BULL_PASSWORD) {
    return next();
  }

  res.set("WWW-Authenticate", 'Basic realm="Undercity BullBoard"');
  return res.status(401).send("Invalid credentials");
}

// Health check (no auth)
app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "bullboard" });
});

// BullBoard UI (with auth)
app.use("/", basicAuth, serverAdapter.getRouter());

// ── Graceful shutdown ─────────────────────────────────────────
async function shutdown(signal) {
  console.log(`[BullBoard] ${signal} received — shutting down`);
  await Promise.all(queues.map((q) => q.close()));
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT",  () => shutdown("SIGINT"));

// ── Start ─────────────────────────────────────────────────────
app.listen(PORT, "0.0.0.0", () => {
  console.log(`[BullBoard] Running at http://0.0.0.0:${PORT}`);
  console.log(`[BullBoard] Redis: ${REDIS_HOST}:${REDIS_PORT}`);
  console.log(`[BullBoard] Queues: ${QUEUE_NAMES.join(", ")}`);
  console.log(`[BullBoard] Auth: ${BULL_USER} / ***`);
});
