// ============================================================
// SENTRY CONFIG — UNDERCITY
// ============================================================
// Initializes Sentry error tracking when DSN is provided.
// In development (no DSN), exports safe no-ops so the rest
// of the codebase doesn't need conditional imports.
// ============================================================

import { config } from "./index";
import { logger } from "../utils/logger";

type SeverityLevel = "fatal" | "error" | "warning" | "log" | "info" | "debug";

let _sentry: typeof import("@sentry/node") | null = null;

export function initSentry(): void {
  if (!config.sentry.dsn) {
    logger.info("[Sentry] No DSN configured — error tracking disabled");
    return;
  }

  try {
    // Dynamic import so @sentry/node is only loaded when needed
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SentryNode = require("@sentry/node");

    SentryNode.init({
      dsn:              config.sentry.dsn,
      release:          config.sentry.release,
      environment:      config.nodeEnv,
      tracesSampleRate: config.sentry.tracesSampleRate,
    });

    _sentry = SentryNode;
    logger.info("[Sentry] Initialized", {
      release:     config.sentry.release,
      environment: config.nodeEnv,
    });
  } catch (err) {
    logger.warn("[Sentry] Failed to initialize — continuing without it", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function flushSentry(timeoutMs: number): Promise<void> {
  if (!_sentry) return;
  try {
    await _sentry.close(timeoutMs);
  } catch {
    // non-fatal
  }
}

/**
 * Proxy object that delegates to real Sentry when available,
 * otherwise provides safe no-ops.
 */
export const Sentry = {
  captureException(err: unknown): void {
    if (_sentry) {
      _sentry.captureException(err);
    }
  },

  // FIX: use SeverityLevel union instead of any
  captureMessage(msg: string, level?: SeverityLevel): void {
    if (_sentry) {
      _sentry.captureMessage(msg, level);
    }
  },

  setupExpressErrorHandler(app: import("express").Express): void {
    if (_sentry?.setupExpressErrorHandler) {
      _sentry.setupExpressErrorHandler(app);
    }
    // No-op when Sentry is not initialized — error handler
    // in errorHandler.ts still catches everything.
  },
};
