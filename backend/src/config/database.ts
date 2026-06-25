
import { Pool, PoolClient } from "pg";
import { logger }           from "../utils/logger";
import { config }           from "./index";
import { Alerts }           from "../utils/alerts";


const sslConfig = config.databaseSsl
  ? { rejectUnauthorized: config.databaseSslRejectUnauthorized }
  : false;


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


export const pool = createPool({
  name:           "main",
  max:            config.databasePool.max,
  min:            config.databasePool.min,
  acquireMs:      config.databasePool.acquireMs,
  allowExitOnIdle: config.isTest,
});


export const tickPool = createPool({
  name:      "tick",
  max:       5,
  min:       1,
  acquireMs: 5_000,
});


function poolStats(p: Pool) {
  return {
    total:   p.totalCount,
    idle:    p.idleCount,
    waiting: (p as unknown as { waitingCount: number }).waitingCount ?? 0,
  };
}

export function getPoolStats() {
  return {
    main: poolStats(pool),
    tick: poolStats(tickPool),
  };
}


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

  monitor.unref();
}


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


export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();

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


export async function withSavepoint<T>(
  client:  PoolClient,
  name:    string,
  fn:      (client: PoolClient) => Promise<T>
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
