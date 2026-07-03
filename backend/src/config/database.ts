/**
 * Database configuration and connection pool.
 * Blueprint §2.3 — PostgreSQL with ACID transactions.
 * Blueprint §6.4 — Economy operations are always atomic.
 *
 * Exports:
 * - pool           → direct pool access (existing services)
 * - tickPool       → separate pool for game tick (graceful shutdown)
 * - db             → query + transaction wrapper (new modular code)
 * - withTransaction → legacy transaction wrapper (existing services)
 * - testDatabaseConnection → boot health check
 */

import { Pool, PoolClient, QueryResult } from "pg";
import { config } from "./index";
import { logger } from "../utils/logger";

// ── Main Pool ─────────────────────────────────────────────────
export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: config.databasePool.max,
  min: config.databasePool.min,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: config.databasePool.acquireMs,
  ...(config.databaseSsl
    ? {
        ssl: {
          rejectUnauthorized: config.databaseSslRejectUnauthorized,
        },
      }
    : {}),
});

// ── Tick Pool (separate for graceful shutdown isolation) ───────
export const tickPool = new Pool({
  connectionString: config.databaseUrl,
  max: 3,
  min: 1,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: config.databasePool.acquireMs,
  ...(config.databaseSsl
    ? {
        ssl: {
          rejectUnauthorized: config.databaseSslRejectUnauthorized,
        },
      }
    : {}),
});

// ── Legacy Transaction Wrapper (used by existing services) ────
export async function withTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

// ── New DB Interface (for modular code / analytics) ───────────
export const db = {
  query: (text: string, params?: unknown[]): Promise<QueryResult> => pool.query(text, params),

  /**
   * Strict transaction wrapper for economy operations.
   * Blueprint §6.4 — all currency movements are atomic.
   */
  async transaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    return withTransaction(callback);
  },
};

// ── Boot Health Check ─────────────────────────────────────────
export async function testDatabaseConnection(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
    logger.debug("[Database] Connection test passed");
  } finally {
    client.release();
  }
}

// ── Pool Event Logging ────────────────────────────────────────
pool.on("error", (err) => {
  logger.error("[Database] Unexpected pool error", {
    error: err.message,
  });
});

pool.on("connect", () => {
  logger.debug("[Database] New client connected to pool");
});

// ── Pool Stats (used by health + admin routes) ────────────────
export function getPoolStats() {
  return {
    main: {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: (pool as unknown as { waitingCount: number }).waitingCount ?? 0,
    },
    tick: {
      total: tickPool.totalCount,
      idle: tickPool.idleCount,
      waiting: (tickPool as unknown as { waitingCount: number }).waitingCount ?? 0,
    },
  };
}

// ── Nested Transaction Support (savepoints) ───────────────────
export async function withSavepoint<T>(
  client: PoolClient,
  name: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const safeName = name.replace(/[^a-z0-9_]/gi, "_");

  await client.query(`SAVEPOINT ${safeName}`);
  try {
    const result = await fn(client);
    await client.query(`RELEASE SAVEPOINT ${safeName}`);
    return result;
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${safeName}`).catch(() => {});
    throw err;
  }
}
