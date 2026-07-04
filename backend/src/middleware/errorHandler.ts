import { Request, Response, NextFunction } from "express";
import * as Sentry from "@sentry/node";
import pg from "pg";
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
} from "../utils/errors";
import { logger } from "../utils/logger";

const { DatabaseError } = pg;

function mapDatabaseError(err: pg.DatabaseError): AppError {
  switch (err.code) {
    case "23505":
      return new ConflictError("A record with this value already exists.");
    case "23503":
      return new ValidationError("Referenced record does not exist.");
    case "23502":
      return new ValidationError(`Missing required field: ${err.column ?? "unknown"}`);
    case "22001":
      return new ValidationError("Input value is too long.");
    case "57014":
      return new DatabaseTimeoutError();
    case "40001":
    case "40P01":
      return new DatabaseInternalError();
    default:
      return new DatabaseInternalError();
  }
}

function isRedisError(err: Error): boolean {
  const code = (err as NodeJS.ErrnoException).code ?? "";
  const message = err.message ?? "";

  const redisCodes = ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND"];
  const redisMessages = [
    "Redis connection",
    "Connection is closed",
    "connect ECONNREFUSED",
    "Command timed out",
    "Stream isn't writeable",
    "READONLY",
  ];

  return redisCodes.some((c) => code.includes(c)) || redisMessages.some((m) => message.includes(m));
}

function buildResponseBody(err: AppError, requestId: string | undefined): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ...err.toJSON(),
    ...(requestId ? { requestId } : {}),
  };

  if (err instanceof RateLimitError && err.retryAfterSeconds) {
    base.retryAfter = err.retryAfterSeconds;
  }

  // Blueprint §4.3 — stack traces NEVER reach clients
  // Use server logs + requestId to trace errors

  return base;
}

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const requestId = req.requestId;

  // ── GAP 1 FIX: Invalid JSON body → 400 not 500 ───────────────
  // Express body-parser throws SyntaxError for malformed JSON.
  // Must be caught BEFORE the generic 500 handler.
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as SyntaxError & { status?: number }).status === 400 &&
    "body" in err
  ) {
    res.status(400).json({
      statusCode: 400,
      message: "Invalid JSON in request body",
      code: "VALIDATION_ERROR",
      errorCode: "ERR_INVALID_JSON",
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    const appErr = new ValidationError("Validation failed", err.flatten().fieldErrors);
    res.status(400).json(buildResponseBody(appErr, requestId));
    return;
  }

  if (err instanceof DatabaseError) {
    const appErr = mapDatabaseError(err);

    logger.warn(`[ErrorHandler] DB error [${err.code}]`, {
      requestId,
      pgCode: err.code,
      table: err.table,
    });

    res.status(appErr.statusCode).json(buildResponseBody(appErr, requestId));
    return;
  }

  if (isRedisError(err)) {
    logger.error("[ErrorHandler] Redis error in request handler", {
      requestId,
      path: req.path,
      method: req.method,
      error: err.message,
    });

    res.status(503).json({
      statusCode: 503,
      message: "Service temporarily unavailable — please retry shortly",
      code: "SERVICE_UNAVAILABLE",
      errorCode: "ERR_SERVICE",
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  if (isAppError(err)) {
    logger.warn(`[ErrorHandler] ${err.code}: ${err.message}`, {
      requestId,
      path: req.path,
      method: req.method,
      statusCode: err.statusCode,
      errorCode: err.errorCode,
    });

    const resBody = buildResponseBody(err, requestId);

    if (err instanceof RateLimitError && err.retryAfterSeconds) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
    } else if (err instanceof CrimeCooldownError) {
      res.setHeader("Retry-After", String(err.secondsRemaining));
    } else if (err instanceof MaintenanceError) {
      res.setHeader("Retry-After", "300");
    }

    res.status(err.statusCode).json(resBody);
    return;
  }

  Sentry.captureException(err, {
    extra: {
      requestId,
      path: req.path,
      method: req.method,
      uid: req.firebaseUser?.uid,
    },
  });

  logger.error("[ErrorHandler] Unhandled error", {
    requestId,
    path: req.path,
    method: req.method,
    error: err.message,
    // ── GAP 2 FIX: stack trace in server logs only, never client ─
    stack: err.stack,
  });

  // Blueprint §4.3 — Internal errors never reveal stack to client
  res.status(500).json({
    statusCode: 500,
    message: "Internal server error",
    code: "INTERNAL_ERROR",
    errorCode: "ERR_10003",
    ...(requestId ? { requestId } : {}),
    // stack intentionally omitted — even in development
    // Use server logs + requestId to trace the error
  });
};

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction): void => {
  next(new NotFoundError(`Cannot ${req.method} ${req.path}`));
};
