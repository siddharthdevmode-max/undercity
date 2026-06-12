// ============================================================
// REDIS CLIENT — UNDERCITY
// ============================================================
// ioredis with:
//   - Exponential backoff retry strategy
//   - TLS support (for managed Redis on VPS)
//   - Lazy connect (no connection until connectRedis() called)
//   - Separate BullMQ connections (blocking commands conflict)
//   - Health check and server info helpers
//
// Localhost: REDIS_HOST=127.0.0.1, REDIS_TLS=false (default)
// VPS:       REDIS_HOST=redis (Docker network name), or
//            managed Redis host with REDIS_TLS=true
// ============================================================

import Redis            from "ioredis";
import type { RedisOptions } from "ioredis";
import { logger }       from "../utils/logger";
import { config }       from "./index";
import { Alerts }       from "../utils/alerts";

// ── Base Options ──────────────────────────────────────────
// Shared by primary client and BullMQ connections.

const baseOptions: RedisOptions = {
  host:     config.redis.host,
  port:     config.redis.port,
  password: config.redis.password,

  // TLS — required for managed Redis (Redis Cloud, Upstash, etc.)
  // Set REDIS_TLS=true in .env on VPS with managed Redis
  ...(config.redis.tls ? { tls: {} } : {}),

  connectTimeout:  10_000,
  commandTimeout:  5_000,
  keepAlive:       30_000,

  // lazyConnect: true — don't connect until connectRedis() is called.
  // This prevents test imports from triggering real connections.
  lazyConnect:     true,

  // null = no per-request retry limit.
  // Required for BullMQ blocking commands (BRPOP, XREAD)
  // and pub/sub subscriptions which hold connections open.
  maxRetriesPerRequest: null,
};

// ── Retry Strategy Factory ────────────────────────────────
// Exponential backoff: 100ms → 200ms → 400ms ... capped at 5s.
// Gives up after 20 attempts and alerts.
//
// Alerts is imported at module load time (not dynamically inside
// the strategy) to avoid silent load errors on retry.

function makeRetryStrategy(label: string) {
  return (times: number): number | null => {
    if (times > 20) {
      logger.error(`[Redis:${label}] Max retry attempts reached — giving up`);

      // Fire-and-forget alert — do not block retry logic
      void Alerts.redisDown(label).catch((err) => {
        logger.warn(`[Redis:${label}] Failed to send redis-down alert`, {
          error: err instanceof Error ? err.message : String(err),
        });
      });

      return null; // null = stop retrying
    }

    const delayMs = Math.min(100 * Math.pow(2, times - 1), 5_000);
    logger.warn(`[Redis:${label}] Retry attempt ${times}`, { delayMs });
    return delayMs;
  };
}

// ── Event Logger Factory ──────────────────────────────────
// Attach consistent event logging to any Redis client.

function attachEvents(client: Redis, label: string): void {
  // "connect" fires when TCP is established — AUTH may not be done yet
  // "ready"   fires after AUTH succeeds — client is usable from this point
  client.on("connect",      () => logger.debug(`[Redis:${label}] TCP connected (authenticating...)`));
  client.on("ready",        () => logger.info(`[Redis:${label}] Ready`));
  client.on("close",        () => logger.warn(`[Redis:${label}] Connection closed`));
  client.on("end",          () => logger.warn(`[Redis:${label}] Connection ended — no more retries`));
  client.on("reconnecting", (delayMs: number) =>
    logger.warn(`[Redis:${label}] Reconnecting`, { delayMs })
  );
  client.on("error", (err: Error) => {
    logger.error(`[Redis:${label}] Error`, {
      message: err.message,
      code:    (err as NodeJS.ErrnoException).code,
    });
  });
}

// ── Primary Client ────────────────────────────────────────
// Handles: rate limiting, caching, session data, health checks.
// Do NOT use for BullMQ — use createBullMQConnection() instead.

const redis = new Redis({
  ...baseOptions,
  retryStrategy: makeRetryStrategy("primary"),

  // Reconnect automatically on these transient errors
  reconnectOnError: (err: Error) => {
    const transientErrors = [
      "READONLY",
      "ETIMEDOUT",
      "ECONNRESET",
      "ECONNREFUSED",
    ];
    return transientErrors.some((code) => err.message.includes(code));
  },
});

attachEvents(redis, "primary");

// ── BullMQ Connection Factory ─────────────────────────────
// BullMQ MUST have its own dedicated connections.
//
// WHY: BullMQ uses blocking commands (BRPOP, XREAD) that hold
// a connection open indefinitely. If shared with the primary
// client, these block all other commands and cause timeouts.
//
// Each call returns a NEW connection — the caller owns its lifecycle
// and must call .disconnect() when done (BullMQ handles this).

export function createBullMQConnection(): Redis {
  const client = new Redis({
    ...baseOptions,
    commandTimeout:   undefined, // No timeout — blocking commands need this
    enableReadyCheck: false,     // BullMQ manages its own ready state
    retryStrategy:    makeRetryStrategy("bullmq"),
  });
  attachEvents(client, "bullmq");
  return client;
}

// ── Connect ───────────────────────────────────────────────
// Call once at server boot (server.ts) before any redis commands.

export async function connectRedis(): Promise<void> {
  if (config.isTest) {
    logger.debug("[Redis] Skipped in test mode");
    return;
  }

  // ioredis statuses: "wait" | "reconnecting" | "connecting" |
  //                   "connect" | "ready" | "close" | "end"
  // "ready" = AUTH complete, usable
  // "connecting" = TCP in progress
  // We skip if already connected OR in the process of connecting
  const alreadyConnected = redis.status === "ready" || redis.status === "connecting";
  if (alreadyConnected) {
    logger.debug("[Redis] Already connected — skipping connect()");
    return;
  }

  await redis.connect();

  logger.info("[Redis] Connection established", {
    host: config.redis.host,
    port: config.redis.port,
    tls:  config.redis.tls,
  });
}

// ── Health Check ──────────────────────────────────────────
// Returns true on PONG, throws on failure.
// server.ts treats a throw here as fatal — intentional.

export async function testRedisConnection(): Promise<boolean> {
  const pong = await redis.ping();
  if (pong !== "PONG") {
    throw new Error(`Redis PING returned unexpected response: "${pong}"`);
  }
  return true;
}

// ── Server + Memory Info ──────────────────────────────────
// Used by the health endpoint to expose Redis internals.
// Returns empty object on failure — health check degrades gracefully.

export async function getRedisInfo(): Promise<Record<string, string>> {
  try {
    const [serverRaw, memoryRaw] = await Promise.all([
      redis.info("server"),
      redis.info("memory"),
    ]);

    const result: Record<string, string> = {};
    const lines = [...serverRaw.split("\r\n"), ...memoryRaw.split("\r\n")];

    for (const line of lines) {
      // Skip blank lines and section headers (# Server, # Memory)
      if (!line || line.startsWith("#")) continue;

      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;

      const key   = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trim();
      if (key && value) result[key] = value;
    }

    return result;
  } catch (err) {
    logger.warn("[Redis] INFO command failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return {};
  }
}

export default redis;
export { redis };
