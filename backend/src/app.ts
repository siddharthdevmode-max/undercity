// ============================================================
// EXPRESS APP — UNDERCITY
// ============================================================
// Pure Express app factory. Zero boot logic. Zero side effects.
// No DB connections, no process.exit, no dotenv calls.
//
// RULES:
//   - Safe to import in tests without starting a real server
//   - Middleware order is intentional — do not reorder without
//     understanding the consequences (see comments below)
//   - All routes are versioned under /api/v1/
//   - Boot logic lives in server.ts
// ============================================================

import http          from "http";
import express, {
  Request,
  Response,
  NextFunction,
}                    from "express";
import cors          from "cors";

import { Sentry }    from "./config/sentry";
import { config }    from "./config";
import { logger }    from "./utils/logger";
import { initSocket } from "./config/socket";

// ── Middleware ────────────────────────────────────────────
import { setupSecurityMiddleware }    from "./middleware/securityMiddleware";
import { requestId }                  from "./middleware/requestId";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { trackRequests }              from "./utils/gracefulShutdown";
import { setupApiDocs }               from "./utils/apiDocs";
import {
  globalLimiter,
  ipBlacklist,
  bruteForceProtection,
}                                     from "./middleware/rateLimiter";
import {
  sanitizeBody,
  sanitizeQuery,
  sanitizeParams,
}                                     from "./middleware/sanitizeMiddleware";
import { MaintenanceError }           from "./utils/errors";

// ── Routes ────────────────────────────────────────────────
import authRoutes          from "./routes/authRoutes";
import crimeRoutes         from "./routes/crimeRoutes";
import statsRoutes         from "./routes/statsRoutes";
import challengeRoutes     from "./routes/challengeRoutes";
import honeypotRoutes      from "./routes/honeypotRoutes";
import adminRoutes         from "./routes/adminRoutes";
import healthRoutes        from "./routes/healthRoutes";
import gdprRoutes          from "./routes/gdprRoutes";
import mfaRoutes           from "./routes/mfaRoutes";
import supportRoutes       from "./routes/supportRoutes";
import paymentRoutes       from "./routes/paymentRoutes";
import bankRoutes          from "./routes/bankRoutes";
import marketRoutes        from "./routes/marketRoutes";
import inventoryRoutes     from "./routes/inventoryRoutes";
import referralRoutes      from "./routes/referralRoutes";
import leaderboardRoutes   from "./routes/leaderboardRoutes";
import profileRoutes       from "./routes/profileRoutes";
import gymRoutes           from "./routes/gymRoutes";
import attackRoutes        from "./routes/attackRoutes";
import travelRoutes        from "./routes/travelRoutes";
import jobRoutes           from "./routes/jobRoutes";
import propertyRoutes      from "./routes/propertyRoutes";
import casinoRoutes        from "./routes/casinoRoutes";
import forumRoutes         from "./routes/forumRoutes";
import calendarRoutes      from "./routes/calendarRoutes";
import newspaperRoutes     from "./routes/newspaperRoutes";
import missionRoutes       from "./routes/missionRoutes";
import gangRoutes          from "./routes/gangRoutes";
import linkedGangsRoutes   from "./routes/linkedGangsRoutes";
import gangWarsRoutes      from "./routes/gangWarsRoutes";
import messageRoutes       from "./routes/messageRoutes";
import announcementsRoutes from "./routes/announcementsRoutes";
import gameConfigRoutes    from "./routes/gameConfigRoutes";
import statRoutes          from "./routes/statRoutes";

// ── Constants ─────────────────────────────────────────────

/** Hard timeout per request. Prevents slow DB queries from
 *  holding connections open indefinitely. Health checks are
 *  exempt — they must always respond immediately. */
const REQUEST_TIMEOUT_MS = 30_000;

/** Paths that bypass maintenance mode and request timeout. */
const HEALTH_PATHS = ["/api/health", "/api/v1/health"] as const;

/** Webhook paths that need raw Buffer body for HMAC verification.
 *  Must be mounted BEFORE express.json() — order is critical.
 *  Add new payment providers here. */
const WEBHOOK_PATHS = [
  "/api/v1/payments/webhook/lemonsqueezy",
  "/api/v1/payments/webhook/razorpay",
] as const;

// ── App + HTTP Server ─────────────────────────────────────

const app        = express();
const httpServer = http.createServer(app);

// Trust the first proxy (nginx / Cloudflare).
// Required for req.ip to return the real client IP,
// not the proxy's IP. Only set to 1 — not true — to
// avoid spoofing via X-Forwarded-For.
app.set("trust proxy", 1);

// ── Socket.IO ─────────────────────────────────────────────
const io = initSocket(httpServer);
// Attach to app so routes can access: const io = req.app.get("io")
app.set("io", io);

// ── Middleware Helpers ────────────────────────────────────

/**
 * Enforces a hard 30-second timeout on all requests.
 * If the response hasn't been sent in time, returns 503.
 * Health check paths are exempt.
 */
function requestTimeout(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const isHealthPath = HEALTH_PATHS.some((p) => req.path.startsWith(p));
  if (isHealthPath) return next();

  const timer = setTimeout(() => {
    if (!res.headersSent) {
      logger.warn("[App] Request timeout", {
        method: req.method,
        path:   req.path,
        ip:     req.ip,
      });
      res.status(503).json({
        error:   "Request timeout",
        code:    "REQUEST_TIMEOUT",
        details: null,
      });
    }
  }, REQUEST_TIMEOUT_MS);

  // Clear on both finish (normal) and close (client disconnect)
  res.on("finish", () => clearTimeout(timer));
  res.on("close",  () => clearTimeout(timer));
  next();
}

/**
 * Returns 503 for all non-health routes when maintenance mode
 * is active. Toggle with FEATURE_MAINTENANCE=true in .env —
 * no code change or restart needed.
 */
function maintenanceCheck(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!config.features.maintenanceMode) return next();
  const isHealthPath = HEALTH_PATHS.some((p) => req.path.startsWith(p));
  if (isHealthPath) return next();
  next(new MaintenanceError());
}

// ── CORS configuration ────────────────────────────────────

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, Postman, server-to-server).
    if (!origin) return callback(null, true);

    if (config.allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // Log the blocked origin for debugging, but never
    // expose it in the error response (security best practice).
    logger.warn("[App] CORS blocked", { origin });
    return callback(new Error("CORS policy violation"));
  },
  credentials:    true,
  methods:        ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Request-ID",
    "X-Idempotency-Key",
    "X-Turnstile-Token",
    "X-FP-Visitor",
    "X-Integrity",
    "X-API-Version",
    "X-UAC-Challenge",
    "X-Signature",
  ],
  exposedHeaders: [
    "X-Request-ID",
    "X-API-Version",
    "Retry-After",
    "RateLimit-Limit",
    "RateLimit-Remaining",
    "RateLimit-Reset",
  ],
};

// ── Middleware Stack ──────────────────────────────────────
// ORDER IS INTENTIONAL. Do not reorder without reading comments.

// 1. Track active requests for graceful shutdown
app.use(trackRequests);

// 2. Hard request timeout (before anything expensive)
app.use(requestTimeout);

// 3. Security headers (helmet, CSP, etc.)
setupSecurityMiddleware(app);

// 4. Request ID (attach before logging so all logs have it)
app.use(requestId);

// 5. IP blocklist (reject banned IPs before rate limiting)
app.use(ipBlacklist);

// 6. Global rate limiter
app.use(globalLimiter);

// 7. CORS
app.use(cors(corsOptions));

// 8. Raw body for webhook HMAC verification.
//    MUST come before express.json() — order is critical.
//    Both LemonSqueezy and Razorpay need the raw Buffer.
for (const webhookPath of WEBHOOK_PATHS) {
  app.use(webhookPath, express.raw({ type: "*/*", limit: "100kb" }));
}

// 9. JSON + URL-encoded body parsing
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// 10. Input sanitization (after parsing, before routes)
app.use(sanitizeBody);
app.use(sanitizeQuery);
app.use(sanitizeParams);

// 11. API version header on all responses
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-API-Version", "1");
  next();
});

// 12. Maintenance mode gate
app.use(maintenanceCheck);

// 13. API docs (only mounted when FEATURE_API_DOCS=true)
setupApiDocs(app);

// ── Routes ────────────────────────────────────────────────
// Convention: all routes are /api/v1/<resource>
// Health routes also aliased at /api/health for load balancers.

// Health — no rate limit, no auth, must always respond
app.use("/api/v1/health", healthRoutes);
app.use("/api/health",    healthRoutes);

// Auth — brute force protection applied
app.use("/api/v1/auth", bruteForceProtection, authRoutes);

// Player systems
app.use("/api/v1/crimes",      crimeRoutes);
app.use("/api/v1/stats",       statsRoutes);
app.use("/api/v1/bank",        bankRoutes);
app.use("/api/v1/market",      marketRoutes);
app.use("/api/v1/inventory",   inventoryRoutes);
app.use("/api/v1/referral",    referralRoutes);
app.use("/api/v1/leaderboard", leaderboardRoutes);
app.use("/api/v1/profile",     profileRoutes);
app.use("/api/v1/gym",         gymRoutes);
app.use("/api/v1/attack",      attackRoutes);
app.use("/api/v1/travel",      travelRoutes);
app.use("/api/v1/jobs",        jobRoutes);
app.use("/api/v1/properties",  propertyRoutes);
app.use("/api/v1/casino",      casinoRoutes);
app.use("/api/v1/battle-stats", statRoutes);

// Social systems
app.use("/api/v1/forum",        forumRoutes);
app.use("/api/v1/messages",     messageRoutes);
app.use("/api/v1/newspaper",    newspaperRoutes);
app.use("/api/v1/gang",         gangRoutes);
app.use("/api/v1/linked-gangs", linkedGangsRoutes);
app.use("/api/v1/gang-wars",    gangWarsRoutes);

// World systems
app.use("/api/v1/calendar",      calendarRoutes);
app.use("/api/v1/missions",      missionRoutes);
app.use("/api/v1/announcements", announcementsRoutes);
app.use("/api/v1/game-config",   gameConfigRoutes);

// Platform
app.use("/api/v1/payments",  paymentRoutes);
app.use("/api/v1/challenge", challengeRoutes);
app.use("/api/v1/admin",     adminRoutes);
app.use("/api/v1/gdpr",      gdprRoutes);
app.use("/api/v1/mfa",       mfaRoutes);
app.use("/api/v1/support",   supportRoutes);

// Honeypot — catches scanner paths (/wp-admin, /phpMyAdmin, etc.)
// Must be LAST before error handlers — it's a catch-all.
app.use(honeypotRoutes);

// ── Error Handlers ────────────────────────────────────────
// Order matters: notFound → Sentry → errorHandler

app.use(notFoundHandler);
Sentry.setupExpressErrorHandler(app);
app.use(errorHandler);

// ── Exports ───────────────────────────────────────────────

export { httpServer };
export default app;
