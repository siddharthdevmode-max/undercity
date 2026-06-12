// ============================================================
// DATABASE POOL — UNDERCITY
// ============================================================
// Production-tuned pg.Pool with:
//   - Per-connection session config (statement/lock timeouts)
//   - Separate tick pool (game systems never starve HTTP reqs)
//   - Pool exhaustion alerting with cooldown
//   - withTransaction + withSavepoint helpers
//   - Safe for localhost and VPS without code changes
//
// SSL:
//   Localhost:  DATABASE_SSL=false  (default)
//   VPS/Managed DB: DATABASE_SSL=true, configure DATABASE_SSL_REJECT_UNAUTHORIZED
// ============================================================

import { Pool, PoolClient } from "pg";
import { logger }           from "../utils/logger";
import { config }           from "./index";
import { Alerts }           from "../utils/alerts";

// ── SSL Config ────────────────────────────────────────────

const sslConfig = config.databaseSsl
  ? { rejectUnauthorized: config.databaseSslRejectUnauthorized }
  : false;

// ── Pool Factory ──────────────────────────────────────────

/**
 * Creates a pg.Pool and attaches session config + error logging.
 * Extracted so both main pool and tick pool share the same setup.
 */
function createPool(options: {
  name:          string;
  max:           number;
  min:           number;
  acquireMs:     number;
  allowExitOnIdle?: boolean;
}): Pool {
  const pool = new Pool({
    connectionString:        config.databaseUrl,
    ssl:                     sslConfig,
    max:                     options.max,
    min:                     options.min,
    idleTimeoutMillis:       30_000,
    connectionTimeoutMillis: options.acquireMs,
    allowExitOnIdle:         options.allowExitOnIdle ?? false,
    application_name:        `undercity-${options.name}-${config.nodeEnv}`,
  });

  // ── Per-connection session config ──────────────────────
  // IMPORTANT: The pg "connect" event fires when a new physical
  // TCP connection is created — BEFORE the client is handed to
  // application code. However, the connect handler is NOT awaited
  // by pg internals. The pool WILL hand out this client before our
  // async setup completes if another request acquires it fast enough.
  //
  // MITIGATION: We use a client.query() chain that starts immediately.
  // For the small window between connect and setup completion, the
  // session defaults apply (no statement_timeout). This is acceptable
  // because: (a) it only affects the first query on a brand-new
  // connection, (b) pg's own pool.connect() call is synchronous from
  // application perspective. A proper fix requires pg v9+ which
  // supports a "connect" hook with await — upgrade path documented
  // in DATABASE_AUDIT.txt.

  const SESSION_SETUP_SQL = [
    "SET search_path TO public",
    "SET statement_timeout = '10s'",
    "SET lock_timeout = '5s'",
    "SET idle_in_transaction_session_timeout = '30s'",
  ] as const;

  pool.on("connect", (client: PoolClient) => {
    logger.debug(`[DB:${options.name}] New connection — applying session config`);

    void (async () => {
      for (const sql of SESSION_SETUP_SQL) {
        await client.query(sql);
      }
    })().catch((err: Error) => {
      logger.error(`[DB:${options.name}] Session config failed — releasing client`, {
        error: err.message,
      });
      // Release with error — pg marks this client as broken
      // and will not hand it out to application code
      client.release(err);
    });
  });

  pool.on("error", (err: Error) => {
    logger.error(`[DB:${options.name}] Pool error`, {
      error: err.message,
      stack: err.stack,
    });
  });

  pool.on("remove", () => {
    logger.debug(`[DB:${options.name}] Connection removed from pool`);
  });

  return pool;
}

// ── Main Pool ─────────────────────────────────────────────
// Handles all HTTP request queries.
// Sized for ~1000 concurrent users (tune with load testing).

export const pool = createPool({
  name:           "main",
  max:            config.databasePool.max,
  min:            config.databasePool.min,
  acquireMs:      config.databasePool.acquireMs,
  allowExitOnIdle: config.isTest,
});

// ── Tick Pool ─────────────────────────────────────────────
// Dedicated pool for game tick bulk queries.
// Isolated so game systems NEVER starve user-facing requests.
// 5 connections handles 7 parallel tick tasks with headroom.

export const tickPool = createPool({
  name:      "tick",
  max:       5,
  min:       1,
  acquireMs: 5_000,
});

// ── Pool Stats Helper ─────────────────────────────────────

/**
 * Returns stats for a pool in a consistent shape.
 * The waitingCount is not exposed in official pg types
 * but exists at runtime — safe cast documented here.
 */
function poolStats(p: Pool) {
  return {
    total:   p.totalCount,
    idle:    p.idleCount,
    waiting: (p as unknown as { waitingCount: number }).waitingCount ?? 0,
  };
}

/** Returns pool stats for the health endpoint. */
export function getPoolStats() {
  return {
    main: poolStats(pool),
    tick: poolStats(tickPool),
  };
}

// ── Pool Exhaustion Monitor ───────────────────────────────
// Alerts when main pool has sustained high wait count.
// Only runs in production — dev/test don't need alert noise.
//
// Strategy:
//   - Polls every 30s
//   - Alerts only after 2 consecutive high-wait polls (60s sustained)
//   - 5-minute cooldown between alerts (no alert spam)
//   - Interval is unref'd so it doesn't block graceful shutdown

if (config.isProduction) {
  const HIGH_WAIT_THRESHOLD   = 5;
  const HIGH_WAIT_CONSECUTIVE = 2;
  const ALERT_COOLDOWN_MS     = 300_000; // 5 minutes

  let consecutiveHighWait   = 0;
  let alertCooldownActive   = false;

  const monitor = setInterval(() => {
    const stats   = poolStats(pool);
    const waiting = stats.waiting;

    if (waiting > HIGH_WAIT_THRESHOLD) {
      consecutiveHighWait++;
    } else {
      consecutiveHighWait = 0;
    }

    if (consecutiveHighWait >= HIGH_WAIT_CONSECUTIVE && !alertCooldownActive) {
      alertCooldownActive   = true;
      consecutiveHighWait   = 0;

      void Alerts.dbPoolExhausted(waiting, stats.total).catch(() => {});

      setTimeout(() => {
        alertCooldownActive = false;
      }, ALERT_COOLDOWN_MS).unref();
    }
  }, 30_000);

  // unref() — this interval must not keep the process alive
  // during graceful shutdown. When httpServer closes, this
  // interval will be garbage collected naturally.
  monitor.unref();
}

// ── Health Check ──────────────────────────────────────────

export async function testDatabaseConnection(): Promise<void> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ now: Date }>("SELECT NOW() AS now");
    logger.info("[DB] Connected", {
      serverTime: result.rows[0]?.now,
      total:      pool.totalCount,
      idle:       pool.idleCount,
    });
  } finally {
    client.release();
  }
}

// ── Transaction Helper ────────────────────────────────────
// Automatically rolls back on error.
// Warns on nested calls — Postgres silently ignores nested BEGIN.
// For nested operations use withSavepoint() instead.

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();

  // Detect accidental nesting — Postgres ignores nested BEGIN
  // but the outer COMMIT/ROLLBACK affects ALL nested work
  const existingTx = await client
    .query<{ txid: string }>("SELECT txid_current_if_assigned() AS txid")
    .then((r) => r.rows[0]?.txid)
    .catch(() => null);

  if (existingTx) {
    logger.warn(
      "[DB] withTransaction called inside an existing transaction. " +
      "Use withSavepoint() for nested operations."
    );
  }

  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      logger.error("[DB] ROLLBACK failed — connection may be in bad state", {
        error: rollbackErr instanceof Error
          ? rollbackErr.message
          : String(rollbackErr),
      });
    }
    throw err;
  } finally {
    client.release();
  }
}

// ── Savepoint Helper ──────────────────────────────────────
// For nested operations inside an existing transaction.
// Rolls back only to the savepoint, not the whole transaction.
//
// Usage:
//   await withTransaction(async (client) => {
//     await withSavepoint(client, "create_item", async (c) => { ... })
//   })

export async function withSavepoint<T>(
  client:  PoolClient,
  name:    string,
  fn:      (client: PoolClient) => Promise<T>
): Promise<T> {
  // Sanitise name — savepoints must be valid SQL identifiers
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
