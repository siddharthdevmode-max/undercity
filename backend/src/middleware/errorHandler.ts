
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

const { DatabaseError } = pg;

function mapDatabaseError(err: pg.DatabaseError): AppError {
  switch (err.code) {
    case "23505": // unique_violation
      return new ConflictError("A record with this value already exists.");

    case "23503": // foreign_key_violation
      return new ValidationError("Referenced record does not exist.");

    case "23502": // not_null_violation
      return new ValidationError(
        `Missing required field: ${err.column ?? "unknown"}`
      );

    case "22001": // string_data_right_truncation
      return new ValidationError("Input value is too long.");

    case "57014": // query_canceled (statement_timeout, lock_timeout)
      return new DatabaseTimeoutError();

    case "40001": // serialization_failure (concurrent transaction conflict)
    case "40P01": // deadlock_detected
      return new DatabaseInternalError();

    default:
      return new DatabaseInternalError();
  }
}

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


function buildResponseBody(
  err:       AppError,
  requestId: string | undefined,
  isDev:     boolean
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ...err.toJSON(),
    ...(requestId ? { requestId } : {}),
  };

  if (err instanceof RateLimitError && err.retryAfterSeconds) {
    base.retryAfter = err.retryAfterSeconds;
  }

  if (isDev) {
    base.stack = err.stack;
  }

  return base;
}


export const errorHandler = (
  err:   Error,
  req:   Request,
  res:   Response,
  _next: NextFunction
): void => {
  const requestId = req.requestId;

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

  if (err instanceof DatabaseError) {
    const appErr = mapDatabaseError(err);

    logger.warn(`[ErrorHandler] DB error [${err.code}]`, {
      requestId,
      pgCode: err.code,
      table:  err.table,
    });

    res
      .status(appErr.statusCode)
      .json(buildResponseBody(appErr, requestId, config.isDevelopment));
    return;
  }

  if (isRedisError(err)) {
    logger.error("[ErrorHandler] Redis error in request handler", {
      requestId,
      path:   req.path,
      method: req.method,
      error:  err.message,
    });

    res.status(503).json({
      statusCode: 503,
      message:    "Service temporarily unavailable — please retry shortly",
      code:       "SERVICE_UNAVAILABLE",
      errorCode:  "ERR_SERVICE",
      ...(requestId ? { requestId } : {}),
    });
    return;
  }

  if (isAppError(err)) {
    logger.warn(`[ErrorHandler] ${err.code}: ${err.message}`, {
      requestId,
      path:       req.path,
      method:     req.method,
      statusCode: err.statusCode,
      errorCode:  err.errorCode,
    });

    const resBody = buildResponseBody(err, requestId, config.isDevelopment);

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


export const notFoundHandler = (
  req:  Request,
  _res: Response,
  next: NextFunction
): void => {
  next(new NotFoundError(`Cannot ${req.method} ${req.path}`));
};
