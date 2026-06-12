// ============================================================
// SERVER BOOT — UNDERCITY
// ============================================================
// Responsibility: connect infrastructure, initialize queueing,
// bind port, start game systems.
//
// IMPORTANT:
//   This file assumes env has ALREADY been loaded + validated
//   by src/run.ts before this module is imported.
//   Do not load dotenv here. Do not call validateEnv() here.
// ============================================================

import { config }  from "./config";
import { logger }  from "./utils/logger";
import { Alerts }  from "./utils/alerts";

import { initSentry }                        from "./config/sentry";
import { testDatabaseConnection }            from "./config/database";
import { connectRedis, testRedisConnection } from "./config/redis";
import { startGameTick }                     from "./services/gameTick";
import { setupGracefulShutdown }             from "./utils/gracefulShutdown";
import { httpServer }                        from "./app";

initSentry();

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`[Boot] ${label} timed out after ${ms}ms`)),
        ms
      )
    ),
  ]);
}

async function boot(): Promise<void> {
  logger.info("[Boot] Starting Undercity backend", {
    env:  config.nodeEnv,
    pid:  process.pid,
    node: process.version,
  });

  // ── Database ────────────────────────────────────────────
  try {
    await withTimeout(
      testDatabaseConnection(),
      10_000,
      "Database connection"
    );
    logger.info("[Boot] Database connected");
  } catch (err) {
    logger.error("[Boot] Database connection failed — aborting", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  // ── Redis ───────────────────────────────────────────────
  try {
    await withTimeout(connectRedis(),         10_000, "Redis connect");
    await withTimeout(testRedisConnection(),   5_000, "Redis ping");
    logger.info("[Boot] Redis connected");
  } catch (err) {
    logger.error("[Boot] Redis connection failed — aborting", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  // ── Queues + workers ────────────────────────────────────
  try {
    const { initQueues, initQueueEvents } = await import("./queues/index");
    initQueues();
    initQueueEvents();
    logger.info("[Boot] Queues initialized");

    const { initWorkers } = await import("./queues/workers");
    initWorkers();
    logger.info("[Boot] Workers initialized");
  } catch (err) {
    logger.error("[Boot] Queue/worker initialization failed — aborting", {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  // ── HTTP server ─────────────────────────────────────────
  await new Promise<void>((resolve) => {
    httpServer.listen(config.port, () => resolve());
  });

  const baseUrl = config.isProduction
    ? config.appUrl
    : `http://localhost:${config.port}`;

  logger.info("[Boot] Server ready", {
    url:    baseUrl,
    health: `${baseUrl}/api/v1/health`,
    ...(config.features.apiDocsEnabled && {
      docs: `${baseUrl}/api/docs`,
    }),
  });

  // ── Game systems ────────────────────────────────────────
  if (config.game.tickEnabled) {
    try {
      const { setupScheduledJobs } = await import("./queues/scheduler");
      await withTimeout(
        setupScheduledJobs(),
        15_000,
        "Scheduled jobs setup"
      );
      logger.info("[Boot] Scheduled jobs active");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("[Boot] Scheduled jobs failed — system is degraded", {
        error: msg,
      });

      void Alerts.scheduledJobsFailed(msg).catch((alertErr) => {
        logger.warn("[Boot] Failed to send degraded-state alert", {
          error: alertErr instanceof Error
            ? alertErr.message
            : String(alertErr),
        });
      });
    }

    startGameTick();
    logger.info("[Boot] Game tick active", {
      intervalMs: config.game.tickIntervalMs,
    });
  } else {
    logger.info("[Boot] Game systems disabled", {
      reason: "ENABLE_GAME_TICK=false",
      hint:   "Set ENABLE_GAME_TICK=true in .env to enable locally",
    });
  }

  setupGracefulShutdown(httpServer);

  void Alerts.serverStarted(config.port, config.nodeEnv).catch((err) => {
    logger.warn("[Boot] Startup alert failed to send", {
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

boot().catch((err) => {
  logger.error("[Boot] Fatal error during startup", {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  process.exit(1);
});
