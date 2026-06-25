
import crypto                              from "crypto";
import { Request, Response, NextFunction } from "express";
import { logger }                          from "../utils/logger";


export function noCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma",        "no-cache");
  res.setHeader("Expires",       "0");
  next();
}


export function privateCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  res.setHeader(
    "Cache-Control",
    "private, max-age=60, stale-while-revalidate=30, stale-if-error=60"
  );
  res.setHeader("Vary", "Authorization");
  next();
}


export function shortCache(
  req:  Request,
  res:  Response,
  next: NextFunction
): void {
  if (req.headers["authorization"]) {
    logger.warn(
      "shortCache applied to authenticated request — " +
      "use privateCache for authenticated routes. Falling back to privateCache.",
      { path: req.path }
    );
    return privateCache(req, res, next);
  }

  res.setHeader(
    "Cache-Control",
    "public, max-age=30, stale-while-revalidate=60, stale-if-error=300"
  );
  next();
}


export function mediumCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  res.setHeader(
    "Cache-Control",
    "private, max-age=300, stale-while-revalidate=60, stale-if-error=60"
  );
  res.setHeader("Vary", "Authorization");
  next();
}


export function staticCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  next();
}


export function apiCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  res.setHeader(
    "Cache-Control",
    "private, max-age=60, stale-while-revalidate=30, stale-if-error=60"
  );
  res.setHeader("Vary", "Authorization");
  next();
}


export function conditionalCache(
  req:  Request,
  res:  Response,
  next: NextFunction
): void {
  const isAuthed = !!req.headers["authorization"];
  if (isAuthed) {
    privateCache(req, res, next);
  } else {
    shortCache(req, res, next);
  }
}


type ResponseWithMarker = Response & { __etagCacheApplied?: boolean };

export function etagCache(
  _req: Request,
  res:  Response,
  next: NextFunction
): void {
  (res as ResponseWithMarker).__etagCacheApplied = true;

  const originalJson = res.json.bind(res);

  res.json = function (body: unknown): Response {
    const hash = crypto
      .createHash("sha256")
      .update(JSON.stringify(body))
      .digest("hex")
      .slice(0, 32); // 32 hex chars is sufficient for ETag

    res.setHeader("ETag",          `"${hash}"`);
    res.setHeader("Cache-Control", "private, max-age=300, must-revalidate");
    res.setHeader("Vary",          "Authorization");

    return originalJson(body);
  };

  next();
}
