import Redis from "ioredis";
import type { RedisOptions } from "ioredis";
import { logger } from "../utils/logger";
import { config } from "./index";
import { Alerts } from "../utils/alerts";

const baseOptions: RedisOptions = {
  host: config.redis.host,
  port: config.redis.port,
  password: config.redis.password,

  ...(config.redis.tls ? { tls: {} } : {}),

  connectTimeout: 10_000,
  commandTimeout: 5_000,
  keepAlive: 30_000,

  lazyConnect: true,

  maxRetriesPerRequest: null,
};

function makeRetryStrategy(label: string) {
  return (times: number): number | null => {
    if (times > 20) {
      logger.error(`[Redis:${label}] Max retry attempts reached — giving up`);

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

function attachEvents(client: Redis, label: string): void {
  client.on("connect", () => logger.debug(`[Redis:${label}] TCP connected (authenticating...)`));
  client.on("ready", () => logger.info(`[Redis:${label}] Ready`));
  client.on("close", () => logger.warn(`[Redis:${label}] Connection closed`));
  client.on("end", () => logger.warn(`[Redis:${label}] Connection ended — no more retries`));
  client.on("reconnecting", (delayMs: number) =>
    logger.warn(`[Redis:${label}] Reconnecting`, { delayMs }),
  );
  client.on("error", (err: Error) => {
    logger.error(`[Redis:${label}] Error`, {
      message: err.message,
      code: (err as NodeJS.ErrnoException).code,
    });
  });
}

const redis = new Redis({
  ...baseOptions,
  retryStrategy: makeRetryStrategy("primary"),

  reconnectOnError: (err: Error) => {
    const transientErrors = ["READONLY", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED"];
    return transientErrors.some((code) => err.message.includes(code));
  },
});

attachEvents(redis, "primary");

export function createBullMQConnection(): Redis {
  const client = new Redis({
    ...baseOptions,
    commandTimeout: undefined, // No timeout — blocking commands need this
    enableReadyCheck: false, // BullMQ manages its own ready state
    retryStrategy: makeRetryStrategy("bullmq"),
  });
  attachEvents(client, "bullmq");
  return client;
}

export async function connectRedis(): Promise<void> {
  if (config.isTest) {
    logger.debug("[Redis] Skipped in test mode");
    return;
  }

  const alreadyConnected = redis.status === "ready" || redis.status === "connecting";
  if (alreadyConnected) {
    logger.debug("[Redis] Already connected — skipping connect()");
    return;
  }

  await redis.connect();

  logger.info("[Redis] Connection established", {
    host: config.redis.host,
    port: config.redis.port,
    tls: config.redis.tls,
  });
}

export async function testRedisConnection(): Promise<boolean> {
  const pong = await redis.ping();
  if (pong !== "PONG") {
    throw new Error(`Redis PING returned unexpected response: "${pong}"`);
  }
  return true;
}

export async function getRedisInfo(): Promise<Record<string, string>> {
  try {
    const [serverRaw, memoryRaw] = await Promise.all([redis.info("server"), redis.info("memory")]);

    const result: Record<string, string> = {};
    const lines = [...serverRaw.split("\r\n"), ...memoryRaw.split("\r\n")];

    for (const line of lines) {
      if (!line || line.startsWith("#")) continue;

      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;

      const key = line.slice(0, colonIdx).trim();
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

export async function disconnectRedis(): Promise<void> {
  try {
    if (redis.status === "ready" || redis.status === "connecting") {
      await redis.quit();
      logger.info("[Redis] Disconnected cleanly");
    }
  } catch (err) {
    logger.warn("[Redis] Disconnect error", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export default redis;
export { redis };
