
import { Server, IncomingMessage, ServerResponse } from "http";
import { logger } from "./logger";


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

  res.on("finish", decrement);
  res.on("close",  decrement);
  next();
}

export function getOpenRequestCount(): number {
  return openRequests;
}


let isShuttingDown = false;

export function isServerShuttingDown(): boolean {
  return isShuttingDown;
}


type CleanupFn = () => Promise<void>;
const cleanupFns: CleanupFn[] = [];

export function registerCleanup(fn: CleanupFn): void {
  cleanupFns.push(fn);
}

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


async function shutdown(signal: string, server: Server): Promise<void> {
  if (isShuttingDown) {
    logger.warn("[Shutdown] Already in progress — ignoring signal", { signal });
    return;
  }

  isShuttingDown = true;

  logger.warn(`[Shutdown] ${signal} received — graceful shutdown started`, {
    openRequests,
  });

  const forceKillTimer = setTimeout(() => {
    logger.error("[Shutdown] Force kill after 60s timeout");
    process.exit(1);
  }, 60_000);
  forceKillTimer.unref();

  try {
    const { Alerts } = await import("./alerts");
    void Alerts.gracefulShutdown(signal).catch(() => {});
  } catch {
  }

  await new Promise<void>((resolve) => {
    server.close(() => {
      logger.info("[Shutdown] HTTP server closed — no new connections");
      resolve();
    });
  });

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

  for (const fn of cleanupFns) {
    try {
      await fn();
    } catch (err) {
      logger.error("[Shutdown] Cleanup function failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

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

  try {
    const { pool, tickPool } = await import("../config/database");
    await Promise.allSettled([pool.end(), tickPool.end()]);
    logger.info("[Shutdown] Database pools closed (main + tick)");
  } catch (err) {
    logger.error("[Shutdown] Database pool close failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const { default: redisClient } = await import("../config/redis");
    await redisClient.quit();
    logger.info("[Shutdown] Redis closed");
  } catch (err) {
    logger.error("[Shutdown] Redis close failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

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


export function setupGracefulShutdown(server: Server): void {
  process.once("SIGTERM", () => void shutdown("SIGTERM", server));
  process.once("SIGINT",  () => void shutdown("SIGINT",  server));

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
