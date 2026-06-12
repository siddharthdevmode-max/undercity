// ============================================================
// ERROR HANDLER — UNDERCITY
// ============================================================
// Centralized error handling for all Express routes.
// Handles (in order):
//   1. Zod validation errors      → 400
//   2. PostgreSQL errors          → mapped to AppError
//   3. Redis/ioredis errors       → 503 (service unavailable)
//   4. Operational AppErrors      → appropriate 4xx/5xx
//   5. Unknown/programmer errors  → 500 + Sentry capture
//
// Security rules:
//   - Never expose DB internals (err.detail, table names where risky)
//   - Never expose stack traces in production
//   - Never expose the origin in CORS error messages
//   - requestId always included when available (for support)
// ============================================================

import { Request, Response, NextFunction } from "express";
import * as Sentry  from "@sentry/node";
import pg           from "pg";
import { ZodError } from "zod";

import {
  AppError,
  ValidationError,
  ConflictError,
  NotFoundError,
  CrimeCooldownError,
  MaintenanceError,
  RateLimitError,
  DatabaseTimeoutError,
  DatabaseInternalError,
  isAppError,
}                   from "../utils/errors";
import { logger }   from "../utils/logger";
import { config }   from "../config";

// pg.DatabaseError is accessed via namespace — compatible across pg versions
const { DatabaseError } = pg;

// ── PostgreSQL Error → AppError ───────────────────────────
/**
 * Maps pg error codes to safe, user-friendly AppErrors.
 * Never expose err.detail — it contains column names and values.
 * See: https://www.postgresql.org/docs/current/errcodes-appendix.html
 */
function mapDatabaseError(err: pg.DatabaseError): AppError {
  switch (err.code) {
    case "23505": // unique_violation
      // Never include err.detail — leaks column names and conflicting values
      return new ConflictError("A record with this value already exists.");

    case "23503": // foreign_key_violation
      return new ValidationError("Referenced record does not exist.");

    case "23502": // not_null_violation
      // Column name is internal schema info — acceptable to surface
      return new ValidationError(
        `Missing required field: ${err.column ?? "unknown"}`
      );

    case "22001": // string_data_right_truncation
      return new ValidationError("Input value is too long.");

    case "57014": // query_canceled (statement_timeout, lock_timeout)
      return new DatabaseTimeoutError();

    case "40001": // serialization_failure (concurrent transaction conflict)
    case "40P01": // deadlock_detected
      return new DatabaseInternalError(
        "Transaction conflict — please retry your request."
      );

    default:
      return new DatabaseInternalError();
  }
}

// ── Redis / ioredis Error Detection ───────────────────────
/**
 * Detects ioredis errors by error code and message patterns.
 * These are infrastructure errors — return 503, not 500.
 * We do NOT import ioredis here to avoid a hard dependency
 * in the error handler (keeps it testable without Redis).
 */
function isRedisError(err: Error): boolean {
  const code    = (err as NodeJS.ErrnoException).code ?? "";
  const message = err.message ?? "";

  const redisCodes = [
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
  ];

  const redisMessages = [
    "Redis connection",
    "Connection is closed",
    "connect ECONNREFUSED",
    "Command timed out",
    "Stream isn't writeable",
    "READONLY",
  ];

  return (
    redisCodes.some((c) => code.includes(c)) ||
    redisMessages.some((m) => message.includes(m))
  );
}

// ── Response Body Builder ─────────────────────────────────

function buildResponseBody(
  err:       AppError,
  requestId: string | undefined,
  isDev:     boolean
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ...err.toJSON(),
    // Only include requestId if present — keeps response shape consistent
    ...(requestId ? { requestId } : {}),
  };

  if (err instanceof RateLimitError && err.retryAfterSeconds) {
    base.retryAfter = err.retryAfterSeconds;
  }

  // Stack traces in dev only — never in production
  if (isDev) {
    base.stack = err.stack;
  }

  return base;
}

// ── Error Handler ─────────────────────────────────────────

export const errorHandler = (
  err:   Error,
  req:   Request,
  res:   Response,
  _next: NextFunction
): void => {
  const requestId = req.requestId;

  // ── 1. Zod validation error ──────────────────────────
  if (err instanceof ZodError) {
    const appErr = new ValidationError(
      "Validation failed",
      err.flatten().fieldErrors
    );
    res
      .status(400)
      .json(buildResponseBody(appErr, requestId, config.isDevelopment));
    return;
  }

  // ── 2. PostgreSQL error ───────────────────────────────
  if (err instanceof DatabaseError) {
    const appErr = mapDatabaseError(err);

    logger.warn(`[ErrorHandler] DB error [${err.code}]`, {
      requestId,
      pgCode: err.code,
      table:  err.table,
      // Intentionally NOT logging err.detail — contains user data
    });

    res
      .status(appErr.statusCode)
      .json(buildResponseBody(appErr, requestId, config.isDevelopment));
    return;
  }

  // ── 3. Redis / infrastructure error ───────────────────
  if (isRedisError(err)) {
    logger.error("[ErrorHandler] Redis error in request handler", {
      requestId,
      path:   req.path,
      method: req.method,
      error:  err.message,
    });

    // Do NOT capture to Sentry for every Redis error —
    // these fire in bulk during an outage. The redis.ts
    // retry strategy already fires a single alert.
    res.status(503).json({
      statusCode: 503,
      message:    "Service temporarily unavailable — please retry shortly",
      code:       "SERVICE_UNAVAILABLE",
      errorCode:  "ERR_SERVICE",
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  // ── 4. Operational AppErrors ──────────────────────────
  if (isAppError(err)) {
    logger.warn(`[ErrorHandler] ${err.code}: ${err.message}`, {
      requestId,
      path:       req.path,
      method:     req.method,
      statusCode: err.statusCode,
      errorCode:  err.errorCode,
    });

    const resBody = buildResponseBody(err, requestId, config.isDevelopment);

    // Set Retry-After header where semantically correct
    if (err instanceof RateLimitError && err.retryAfterSeconds) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
    } else if (err instanceof CrimeCooldownError) {
      res.setHeader("Retry-After", String(err.secondsRemaining));
    } else if (err instanceof MaintenanceError) {
      // Tell clients to try again in 5 minutes
      res.setHeader("Retry-After", "300");
    }
    // Note: IdempotencyError gets NO Retry-After intentionally.
    // A duplicate request already succeeded — retrying is wrong.

    res.status(err.statusCode).json(resBody);
    return;
  }

  // ── 5. Unknown / programmer errors ───────────────────
  // These are bugs, not operational errors. Always capture to Sentry.
  Sentry.captureException(err, {
    extra: {
      requestId,
      path:   req.path,
      method: req.method,
      uid:    req.firebaseUser?.uid,
    },
  });

  logger.error("[ErrorHandler] Unhandled error", {
    requestId,
    path:   req.path,
    method: req.method,
    error:  err.message,
    stack:  err.stack,
  });

  res.status(500).json({
    statusCode: 500,
    message:    "Internal server error",
    code:       "INTERNAL_ERROR",
    errorCode:  "ERR_10003",
    ...(requestId ? { requestId } : {}),
    ...(config.isDevelopment ? { stack: err.stack } : {}),
  });
};

// ── 404 Handler ───────────────────────────────────────────

export const notFoundHandler = (
  req:  Request,
  _res: Response,
  next: NextFunction
): void => {
  // Pass to error handler as a proper AppError.
  // Honeypot in app.ts handles scanner paths before this fires.
  next(new NotFoundError(`Cannot ${req.method} ${req.path}`));
};
