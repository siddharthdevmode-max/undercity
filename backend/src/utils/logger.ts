// ============================================================
// LOGGER — UNDERCITY
// ============================================================
// Winston logger with:
//   - Structured JSON in production (machine-readable)
//   - Coloured, human-readable format in development
//   - Daily log rotation in production
//   - Sensitive key redaction on every log entry
//   - Error rate tracking with Discord/Slack alerting
//   - Silent in test environment
//
// NOTE ON CIRCULAR DEPENDENCY:
//   logger.ts imports config/index.ts
//   config/index.ts does NOT import logger (it uses helpers only)
//   alerts.ts imports logger → logger imports alerts (for error rate)
//   This creates a potential circular dependency.
//   MITIGATION: alerts is imported LAZILY (inside trackErrorRate)
//   using a module-level cached reference populated on first use.
//   This breaks the circular reference at module load time.
// ============================================================

import path    from "path";
import fs      from "fs";
import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { config } from "../config";

// ── Log Directory ─────────────────────────────────────────

const LOG_DIR = path.resolve(process.cwd(), config.logDir || "logs");

// Create log directory in ALL non-test environments.
// Production: needed for DailyRotateFile.
// Development: useful for debugging without console scrollback.
if (!config.isTest) {
  try {
    if (!fs.existsSync(LOG_DIR)) {
      fs.mkdirSync(LOG_DIR, { recursive: true });
    }
  } catch (err) {
    // Cannot use logger here (not initialized yet) — use console
    // eslint-disable-next-line no-console
    console.warn(
      `[Logger] Could not create log directory "${LOG_DIR}": ` +
        (err instanceof Error ? err.message : String(err)) +
        " — file logging disabled, console only."
    );
  }
}

// ── Sensitive Key Redaction ───────────────────────────────
// Prevents accidental leakage of secrets into log files.
// Applied to all structured metadata, not to the message string.

const SENSITIVE_KEYS = new Set([
  "password",     "token",        "secret",
  "key",          "apikey",       "api_key",
  "authorization","cookie",       "private_key",
  "privatekey",   "accesstoken",  "refreshtoken",
  "idtoken",      "credential",   "auth",
]);

/**
 * Recursively redacts sensitive keys from an object.
 * Fast-path: primitives and nulls return immediately.
 * Depth-limited to 5 to prevent stack overflow on circular refs.
 */
function redactSensitive(obj: unknown, depth = 0): unknown {
  // Fast-path for common primitives — no allocation needed
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object" && !Array.isArray(obj)) return obj;
  if (depth > 5) return "[MaxDepth]";

  if (Array.isArray(obj)) {
    return obj.map((v) => redactSensitive(v, depth + 1));
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    // Lowercase comparison — catches apiKey, ApiKey, APIKEY, etc.
    result[key] = SENSITIVE_KEYS.has(key.toLowerCase())
      ? "[REDACTED]"
      : redactSensitive(value, depth + 1);
  }
  return result;
}

// ── Log Formats ───────────────────────────────────────────

const {
  combine,
  timestamp,
  printf,
  colorize,
  errors,
  json,
  splat,
} = winston.format;

/** Human-readable format for local development */
const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "HH:mm:ss" }),
  errors({ stack: true }),
  splat(),
  printf(({
    level,
    message,
    timestamp: ts,
    requestId,
    stack,
    ...meta
  }) => {
    const reqPart   = requestId ? `[${String(requestId).slice(0, 8)}] ` : "";
    const cleaned   = redactSensitive(meta);
    const metaKeys  = Object.keys(cleaned as object);
    const metaPart  = metaKeys.length > 0
      ? ` ${JSON.stringify(cleaned)}`
      : "";
    const stackPart = stack ? `\n${stack}` : "";
    return `${ts} ${level}: ${reqPart}${message}${metaPart}${stackPart}`;
  })
);

/** Structured JSON format for production (machine-readable) */
const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  splat(),
  winston.format((info) => {
    const { level, message, timestamp: ts, stack, ...meta } = info;
    return {
      level,
      message,
      timestamp: ts,
      stack,
      ...(redactSensitive(meta) as object),
    };
  })(),
  json()
);

// ── Transports ────────────────────────────────────────────

function buildTransports(): winston.transport[] {
  const transports: winston.transport[] = [
    new winston.transports.Console({
      silent: config.isTest,
      format: config.isProduction ? prodFormat : devFormat,
    }),
  ];

  // File rotation only in production.
  // Only add if log directory exists (creation may have failed above).
  if (config.isProduction) {
    const logDirExists = (() => {
      try { return fs.existsSync(LOG_DIR); }
      catch { return false; }
    })();

    if (logDirExists) {
      transports.push(
        // Error log — kept 14 days (for post-incident review)
        new DailyRotateFile({
          filename:      path.join(LOG_DIR, "error-%DATE%.log"),
          datePattern:   "YYYY-MM-DD",
          level:         "error",
          maxSize:       "20m",
          maxFiles:      "14d",
          zippedArchive: true,
          format:        prodFormat,
        }),
        // Combined log — kept 7 days (general operational log)
        new DailyRotateFile({
          filename:      path.join(LOG_DIR, "combined-%DATE%.log"),
          datePattern:   "YYYY-MM-DD",
          maxSize:       "50m",
          maxFiles:      "7d",
          zippedArchive: true,
          format:        prodFormat,
        })
      );
    }
  }

  return transports;
}

// ── Logger Instance ───────────────────────────────────────

export const logger = winston.createLogger({
  level:       config.isTest ? "silent" : config.logLevel,
  format:      prodFormat,
  transports:  buildTransports(),
  exitOnError: false,
});

// ── Error Rate Tracking ───────────────────────────────────
// Counts errors per minute and alerts when threshold is exceeded.
// Uses a fixed-window that resets on a real clock interval
// (not on the next error) to prevent window drift.
//
// The sendAlert reference is cached lazily on first use to
// break the potential circular dependency:
//   logger → alerts → logger
// At load time, alerts.ts has not yet imported logger, so
// we defer the import until the first error fires.

type SendAlertFn = (payload: {
  title:     string;
  message:   string;
  severity:  "critical";
  fields:    Record<string, string | number | boolean>;
  dedupeKey: string;
}) => Promise<void>;

let cachedSendAlert: SendAlertFn | null = null;

async function getSendAlert(): Promise<SendAlertFn | null> {
  if (cachedSendAlert) return cachedSendAlert;
  try {
    const mod = await import("./alerts") as { sendAlert: SendAlertFn };
    cachedSendAlert = mod.sendAlert;
    return cachedSendAlert;
  } catch {
    return null;
  }
}

const ERROR_RATE_THRESHOLD  = 50;
const ERROR_RATE_WINDOW_MS  = 60_000;
const ERROR_ALERT_COOLDOWN  = 300_000; // 5 minutes between alerts

let errorCount      = 0;
let alertCooldown   = false;

// Fixed-window reset — runs on a real clock, not on error events.
// unref() so this interval does not block graceful shutdown.
if (config.isProduction) {
  setInterval(() => {
    errorCount = 0;
  }, ERROR_RATE_WINDOW_MS).unref();
}

function trackErrorRate(): void {
  if (!config.isProduction || alertCooldown) return;

  errorCount++;

  if (errorCount < ERROR_RATE_THRESHOLD) return;

  // Threshold crossed — alert once then cool down
  alertCooldown = true;
  const currentCount = errorCount;

  void getSendAlert().then((sendAlert) => {
    if (!sendAlert) return;
    return sendAlert({
      title:     "High Error Rate",
      message:   `${currentCount} errors in the last minute`,
      severity:  "critical",
      fields:    {
        errors:     currentCount,
        windowMins: 1,
        action:     "Check Sentry for details",
      },
      dedupeKey: "high-error-rate",
    });
  }).catch(() => {
    // Alert failure must never affect logging
  });

  setTimeout(() => {
    alertCooldown = false;
  }, ERROR_ALERT_COOLDOWN).unref();
}

// ── Wrap logger.error ─────────────────────────────────────
// Intercepts error calls to drive the rate tracker.
// Preserves all Winston overload signatures.

const _originalError = logger.error.bind(logger);

logger.error = function errorWithRateTracking(
  messageOrInfo: string | winston.LogEntry,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ...args: any[]
): winston.Logger {
  trackErrorRate();
  return _originalError(messageOrInfo as string, ...args);
} as typeof logger.error;

// ── Child Logger ──────────────────────────────────────────
// Creates a child logger with requestId pre-attached.
// Use in request handlers for automatic request correlation.

export function getRequestLogger(requestId: string | undefined) {
  return logger.child({ requestId });
}

export type RequestLogger = ReturnType<typeof getRequestLogger>;
