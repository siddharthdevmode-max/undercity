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
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SentryNode = require("@sentry/node");

    SentryNode.init({
      dsn: config.sentry.dsn,
      release: config.sentry.release,
      environment: config.nodeEnv,
      tracesSampleRate: config.sentry.tracesSampleRate,
    });

    _sentry = SentryNode;
    logger.info("[Sentry] Initialized", {
      release: config.sentry.release,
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
    // Sentry flush failed — non-fatal
  }
}

export const Sentry = {
  captureException(err: unknown): void {
    if (_sentry) {
      _sentry.captureException(err);
    }
  },

  captureMessage(msg: string, level?: SeverityLevel): void {
    if (_sentry) {
      _sentry.captureMessage(msg, level);
    }
  },

  setupExpressErrorHandler(app: import("express").Express): void {
    if (_sentry?.setupExpressErrorHandler) {
      _sentry.setupExpressErrorHandler(app);
    }
  },
};
