// ============================================================
// GRACEFUL SHUTDOWN — UNDERCITY
// ============================================================
// Shutdown sequence (order is intentional):
//   1.  Stop accepting new HTTP connections
//   2.  Drain in-flight requests (max 15s)
//   3.  Close Socket.IO (WebSocket connections)
//   4.  Run registered cleanup functions
//   5.  Close BullMQ queues and workers
//   6.  Stop game tick
//   7.  Close database pools (main + tick)
//   8.  Close Redis
//   9.  Flush Sentry (capture last-moment errors)
//   10. Drain alert queue (give webhooks 2s to fire)
//   11. Exit 0
//
// Force-kill safety: process.exit(1) fires after 60s regardless.
// All dynamic imports are isolated — one failing module
// does not prevent the rest of the sequence from running.
// ============================================================

import { Server, IncomingMessage, ServerResponse } from "http";
import { logger } from "./logger";

// ── In-flight Request Tracking ────────────────────────────
// Used by maintenanceCheck and health endpoint.

let openRequests = 0;
const closedResponses = new WeakSet<ServerResponse>();

export function trackRequests(
  _req: IncomingMessage,
  res:  ServerResponse,
  next: () => void
): void {
  openRequests++;

  function decrement(): void {
    if (!closedResponses.has(res)) {
      closedResponses.add(res);
      openRequests = Math.max(0, openRequests - 1);
    }
  }

  // Decrement on both events — whichever fires first wins.
  // "finish" = response sent normally
  // "close"  = client disconnected before response finished
  res.on("finish", decrement);
  res.on("close",  decrement);
  next();
}

/** Expose current in-flight request count for the health endpoint */
export function getOpenRequestCount(): number {
  return openRequests;
}

// ── Shutdown State ────────────────────────────────────────

let isShuttingDown = false;

export function isServerShuttingDown(): boolean {
  return isShuttingDown;
}

// ── Cleanup Registry ──────────────────────────────────────
// Register any additional cleanup functions that should run
// during shutdown (e.g. custom resource cleanup in services).

type CleanupFn = () => Promise<void>;
const cleanupFns: CleanupFn[] = [];

export function registerCleanup(fn: CleanupFn): void {
  cleanupFns.push(fn);
}

// ── Safe Dynamic Import ───────────────────────────────────
/**
 * Wraps a dynamic import so a module load failure during
 * shutdown does not abort the rest of the sequence.
 * Returns null if the import fails — callers must null-check.
 */
async function safeImport<T>(
  modulePath: string,
  label: string
): Promise<T | null> {
  try {
    return await import(modulePath) as T;
  } catch (err) {
    logger.debug(`[Shutdown] ${label} not available — skipping`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

// ── Core Shutdown Sequence ────────────────────────────────

async function shutdown(signal: string, server: Server): Promise<void> {
  if (isShuttingDown) {
    logger.warn("[Shutdown] Already in progress — ignoring signal", { signal });
    return;
  }

  isShuttingDown = true;

  logger.warn(`[Shutdown] ${signal} received — graceful shutdown started`, {
    openRequests,
  });

  // Force-kill safety net.
  // Sequence should complete in ~45s:
  //   drain(15s) + socket(5s) + queues(10s) + DB/Redis(10s) + flush(5s)
  // We allow 60s before forcing exit.
  const forceKillTimer = setTimeout(() => {
    logger.error("[Shutdown] Force kill after 60s timeout");
    process.exit(1);
  }, 60_000);
  forceKillTimer.unref();

  // Fire shutdown alert immediately — before anything else runs.
  // We import Alerts directly here (not dynamic) because alerts.ts
  // is always loaded by the time shutdown runs.
  try {
    const { Alerts } = await import("./alerts");
    void Alerts.gracefulShutdown(signal).catch(() => {});
  } catch {
    // Alerts not available — continue shutdown
  }

  // ── Step 1: Stop accepting new HTTP connections ────────
  await new Promise<void>((resolve) => {
    server.close(() => {
      logger.info("[Shutdown] HTTP server closed — no new connections");
      resolve();
    });
  });

  // ── Step 2: Drain in-flight requests (max 15s) ────────
  if (openRequests > 0) {
    logger.info(`[Shutdown] Draining ${openRequests} in-flight requests...`);

    await new Promise<void>((resolve) => {
      const poll = setInterval(() => {
        if (openRequests <= 0) {
          clearInterval(poll);
          resolve();
        }
      }, 100);

      setTimeout(() => {
        clearInterval(poll);
        if (openRequests > 0) {
          logger.warn(
            `[Shutdown] Force-closing with ${openRequests} requests still open`
          );
        }
        resolve();
      }, 15_000);
    });
  }

  // ── Step 3: Close Socket.IO ───────────────────────────
  // HTTP server.close() does NOT close existing WebSocket connections.
  // Must be explicit or clients will hang open indefinitely.
  const socketModule = await safeImport<{
    closeSocket: () => Promise<void>;
  }>("../config/socket", "Socket.IO");

  if (socketModule) {
    try {
      await socketModule.closeSocket();
      logger.info("[Shutdown] Socket.IO closed");
    } catch (err) {
      logger.error("[Shutdown] Socket.IO close failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ── Step 4: Registered cleanup functions ──────────────
  for (const fn of cleanupFns) {
    try {
      await fn();
    } catch (err) {
      logger.error("[Shutdown] Cleanup function failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ── Step 5: BullMQ queues and workers ─────────────────
  const [queuesModule, workersModule] = await Promise.all([
    safeImport<{ closeQueues: () => Promise<void> }>(
      "../queues/index", "BullMQ queues"
    ),
    safeImport<{ closeWorkers: () => Promise<void> }>(
      "../queues/workers", "BullMQ workers"
    ),
  ]);

  if (queuesModule || workersModule) {
    await Promise.allSettled([
      queuesModule?.closeQueues(),
      workersModule?.closeWorkers(),
    ]);
    logger.info("[Shutdown] BullMQ queues and workers closed");
  }

  // ── Step 6: Game tick ─────────────────────────────────
  const gameTickModule = await safeImport<{
    stopGameTick: () => void;
  }>("../services/gameTick", "Game tick");

  if (gameTickModule) {
    try {
      gameTickModule.stopGameTick();
      logger.info("[Shutdown] Game tick stopped");
    } catch (err) {
      logger.error("[Shutdown] Game tick stop failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ── Step 7: Database pools ────────────────────────────
  // Close BOTH pool and tickPool — tickPool was previously missed,
  // causing a connection leak during shutdown.
  try {
    const { pool, tickPool } = await import("../config/database");
    await Promise.allSettled([pool.end(), tickPool.end()]);
    logger.info("[Shutdown] Database pools closed (main + tick)");
  } catch (err) {
    logger.error("[Shutdown] Database pool close failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // ── Step 8: Redis ─────────────────────────────────────
  try {
    const { default: redisClient } = await import("../config/redis");
    await redisClient.quit();
    logger.info("[Shutdown] Redis closed");
  } catch (err) {
    logger.error("[Shutdown] Redis close failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // ── Step 9: Flush Sentry ──────────────────────────────
  // Without this, errors captured during shutdown are discarded
  // before they reach the Sentry server.
  const sentryModule = await safeImport<{
    flushSentry: (timeout: number) => Promise<void>;
  }>("../config/sentry", "Sentry");

  if (sentryModule) {
    try {
      await sentryModule.flushSentry(3_000);
      logger.info("[Shutdown] Sentry flushed");
    } catch {
      logger.debug("[Shutdown] Sentry flush failed — continuing");
    }
  }

  // ── Step 10: Drain alert queue ────────────────────────
  // Must be LAST — all previous steps may enqueue alerts.
  // Give pending Discord/Slack webhooks 2s to fire.
  try {
    const { stopAlertQueue } = await import("./alerts");
    await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
    stopAlertQueue();
  } catch {
    logger.debug("[Shutdown] Alert queue drain skipped");
  }

  logger.info("[Shutdown] Complete — exiting cleanly");
  clearTimeout(forceKillTimer);
  process.exit(0);
}

// ── Setup ─────────────────────────────────────────────────

export function setupGracefulShutdown(server: Server): void {
  // process.once — second signal goes unhandled and OS force-kills.
  // This is correct — if graceful shutdown is stuck, user can
  // Ctrl+C again to force exit.
  process.once("SIGTERM", () => void shutdown("SIGTERM", server));
  process.once("SIGINT",  () => void shutdown("SIGINT",  server));

  // ── Unhandled promise rejection ───────────────────────
  // Log + capture to Sentry. Do NOT exit — unhandled rejections
  // are not always fatal (e.g. a background fetch that fails).
  process.on("unhandledRejection", (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    const stack   = reason instanceof Error ? reason.stack   : undefined;

    logger.error("[Shutdown] Unhandled promise rejection", {
      reason: message,
      stack,
    });

    void safeImport<{ Sentry: { captureException: (e: unknown) => void } }>(
      "../config/sentry",
      "Sentry"
    ).then((mod) => {
      mod?.Sentry.captureException(
        reason instanceof Error ? reason : new Error(message)
      );
    });
  });

  // ── Uncaught exception ────────────────────────────────
  // These are always fatal — the process state is unknown.
  // Capture to Sentry, flush, then exit.
  process.on("uncaughtException", (error) => {
    logger.error("[Shutdown] Uncaught exception — process will exit", {
      error: error.message,
      stack: error.stack,
    });

    void safeImport<{
      Sentry: { captureException: (e: unknown) => void };
      flushSentry: (ms: number) => Promise<void>;
    }>("../config/sentry", "Sentry")
      .then(async (mod) => {
        if (!mod) return;
        mod.Sentry.captureException(error);
        await mod.flushSentry(2_000);
      })
      .catch(() => {})
      .finally(() => {
        setTimeout(() => process.exit(1), 500).unref();
      });
  });
}
