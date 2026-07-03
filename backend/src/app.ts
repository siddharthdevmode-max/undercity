import http from "http";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import compression from "compression";
import morgan from "morgan";

import { Sentry } from "./config/sentry";
import { config } from "./config";
import { initSocket } from "./config/socket";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { requestId } from "./middleware/requestId";
import { globalLimiter, ipBlacklist } from "./middleware/rateLimiter";
import { sanitizeBody, sanitizeParams, sanitizeQuery } from "./middleware/sanitizeMiddleware";
import { setupSecurityMiddleware } from "./middleware/securityMiddleware";
import { registerApiRoutes } from "./routes";
import { trackRequests } from "./utils/gracefulShutdown";
import { logger } from "./utils/logger";
import { setupApiDocs } from "./utils/apiDocs";
import { MaintenanceError } from "./utils/errors";
import { trackRequest } from "./monitoring";

const REQUEST_TIMEOUT_MS = 30_000;

const HEALTH_PATHS = ["/api/health", "/api/v1/health"] as const;

const METRIC_EXCLUDED_PREFIXES = ["/api/health", "/api/v1/health", "/socket.io"] as const;

const WEBHOOK_PATHS = [
  "/api/v1/payments/webhook/lemonsqueezy",
  "/api/v1/payments/webhook/razorpay",
] as const;

const app = express();
const httpServer = http.createServer(app);

app.disable("x-powered-by");
app.set("trust proxy", 1);

const io = initSocket(httpServer);
app.set("io", io);

function shouldSkipRequestMetrics(path: string): boolean {
  return METRIC_EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function requestTimeout(req: Request, res: Response, next: NextFunction): void {
  const isHealthPath = HEALTH_PATHS.some((path) => req.path.startsWith(path));
  if (isHealthPath) return next();

  const timer = setTimeout(() => {
    if (!res.headersSent) {
      logger.warn("[App] Request timeout", {
        method: req.method,
        path: req.path,
        ip: req.ip,
      });

      res.status(503).json({
        error: "Request timeout",
        code: "REQUEST_TIMEOUT",
        details: null,
      });
    }
  }, REQUEST_TIMEOUT_MS);

  res.on("finish", () => clearTimeout(timer));
  res.on("close", () => clearTimeout(timer));

  next();
}

function maintenanceCheck(req: Request, _res: Response, next: NextFunction): void {
  if (!config.features.maintenanceMode) return next();

  const isHealthPath = HEALTH_PATHS.some((path) => req.path.startsWith(path));
  if (isHealthPath) return next();

  next(new MaintenanceError());
}

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);

    if (config.allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    logger.warn("[App] CORS blocked", { origin });
    return callback(new Error("CORS policy violation"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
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
  maxAge: 86_400,
};

const morganStream = {
  write: (message: string) => {
    logger.http(message.trim());
  },
};

app.use(trackRequests);
app.use(requestTimeout);

setupSecurityMiddleware(app);

app.use(requestId);
app.use(ipBlacklist);
app.use(globalLimiter);

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(compression());

app.use(
  morgan("combined", {
    stream: morganStream,
    skip: (req) => HEALTH_PATHS.some((path) => req.path.startsWith(path)),
  }),
);

// Request metrics
app.use((req: Request, res: Response, next: NextFunction) => {
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    if (shouldSkipRequestMetrics(req.path)) return;

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const path = req.originalUrl.split("?")[0] || req.path;

    trackRequest(req.method, path, res.statusCode, durationMs);
  });

  next();
});

for (const webhookPath of WEBHOOK_PATHS) {
  app.use(webhookPath, express.raw({ type: "*/*", limit: "512kb" }));
}

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

app.use(sanitizeBody);
app.use(sanitizeQuery);
app.use(sanitizeParams);

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-API-Version", "1");
  next();
});

app.use(maintenanceCheck);

setupApiDocs(app);
registerApiRoutes(app);

app.use(notFoundHandler);
Sentry.setupExpressErrorHandler(app);
app.use(errorHandler);

export { httpServer };
export default app;
