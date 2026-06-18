// ============================================================
// BULLMQ WORKERS — UNDERCITY
// ============================================================
// Defines all background job processors.
//
// CRITICAL — LAZY INITIALIZATION:
//   Workers are NOT created at module load time.
//   Importing this file in tests will NOT create connections.
//   Call initWorkers() once at server startup (server.ts).
//   This prevents test suite from needing real Redis/BullMQ.
//
// WORKER RESPONSIBILITIES:
//   trust-recovery    — daily trust score recovery for users
//   database-backup   — pg_dump to local backups/ directory
//   idempotency-cleanup — expire old idempotency keys (batched)
//   email             — send transactional emails via Resend
//   payment-webhook   — process LemonSqueezy + Razorpay events
//
// PAYMENT WEBHOOK ROUTING:
//   Both LemonSqueezy and Razorpay events go through the
//   payment-webhook queue. The worker routes by provider field.
// ============================================================

import { Worker, Job }       from "bullmq";
import { logger }            from "../utils/logger";
import { Alerts }            from "../utils/alerts";
import { config }            from "../config";
import { pool }              from "../config/database";
import { createBullMQConnection } from "../config/redis";
import { execFile }          from "child_process";
import { promisify }         from "util";
import path                  from "path";
import fs                    from "fs";

import type {
  EmailJob,
  PaymentWebhookJob,
}                            from "./index";

const execFileAsync = promisify(execFile);

// ── Types ─────────────────────────────────────────────────

interface BackupResult {
  file:      string;
  sizeMb:    number;
  timestamp: string;
}

// ── Worker Registry ───────────────────────────────────────
// Populated by initWorkers(). Null until initialized.

let workers: Worker[] | null = null;

// ── Worker Event Attachment ───────────────────────────────
/**
 * Attaches standard completed/failed/error/stalled handlers
 * to a worker. Called for every worker on initialization.
 */
function attachWorkerEvents(worker: Worker, name: string): void {
  worker.on("completed", (job: Job) => {
    const duration =
      job.finishedOn && job.processedOn
        ? job.finishedOn - job.processedOn
        : undefined;

    logger.info(`[Worker:${name}] Job completed`, {
      jobId: job.id,
      ...(duration !== undefined ? { durationMs: duration } : {}),
    });
  });

  worker.on("failed", (job: Job | undefined, err: Error) => {
    const attemptsMade = job?.attemptsMade ?? 0;
    const maxAttempts  = job?.opts?.attempts ?? 1;
    const isFinal      = attemptsMade >= maxAttempts;

    logger.error(`[Worker:${name}] Job failed`, {
      jobId:       job?.id,
      error:       err.message,
      attempts:    attemptsMade,
      maxAttempts,
      final:       isFinal,
    });

    // Only alert on final failure — intermediate retries are expected
    if (isFinal) {
      void Alerts.systemError(
        `[${name}] Job permanently failed`,
        `Job ${job?.id ?? "unknown"}: ${err.message}`,
        "high"
      );
    }
  });

  worker.on("error", (err: Error) => {
    logger.error(`[Worker:${name}] Worker connection error`, {
      error: err.message,
    });
  });

  worker.on("stalled", (jobId: string) => {
    logger.warn(`[Worker:${name}] Job stalled`, { jobId });
  });
}

// ── Worker Factories ──────────────────────────────────────
// Each function creates ONE worker with its own Redis connection.
// BullMQ requires separate connections per worker (blocking cmds).

function createTrustRecoveryWorker(): Worker {
  // Lazy import — avoid loading service modules at worker module load time
  const worker = new Worker<Record<string, unknown>, Record<string, unknown>>(
    "trust-recovery",
    async (job: Job) => {
      const { runTrustRecovery } = await import("../services/trustRecovery");

      logger.info("[Worker:trust-recovery] Job started", { jobId: job.id });
      await job.updateProgress(10);

      const result = await runTrustRecovery() as unknown as Record<string, unknown>;

      await job.updateProgress(100);
      logger.info("[Worker:trust-recovery] Complete", {
        jobId: job.id,
        ...result,
      });
      return result;
    },
    {
      connection:      createBullMQConnection() as unknown as import("bullmq").ConnectionOptions,
      concurrency:     1,
      stalledInterval: 120_000,
      maxStalledCount: 2,
    }
  );

  attachWorkerEvents(worker, "trust-recovery");
  return worker;
}

function createBackupWorker(): Worker {
  const worker = new Worker<Record<string, unknown>, BackupResult>(
    "database-backup",
    async (job: Job) => {
      if (config.isTest) {
        throw new Error("Backup worker disabled in test mode");
      }

      logger.info("[Worker:backup] Job started", { jobId: job.id });

      const dbUrl = config.databaseUrl;
      await job.updateProgress(10);

      const timestamp  = new Date().toISOString().replace(/[:.]/g, "-");
      const backupDir  = path.resolve(process.cwd(), "backups");
      const backupFile = path.resolve(backupDir, `undercity-${timestamp}.sql`);

      // Path traversal guard — backup file must be inside backupDir
      if (!backupFile.startsWith(backupDir + path.sep)) {
        throw new Error("Path traversal detected in backup path");
      }

      fs.mkdirSync(backupDir, { recursive: true, mode: 0o750 });
      await job.updateProgress(20);

      const { host, port, db, user, password } = parsePgUrl(dbUrl);

      await execFileAsync(
        "pg_dump",
        [
          "-h", host,
          "-p", port,
          "-U", user,
          "-d", db,
          "-f", backupFile,
          "--no-password",
        ],
        {
          // PGPASSWORD: use undefined not "" when no password.
          // pg_dump prompts interactively when env var is set to "".
          env:       { ...process.env, PGPASSWORD: password || undefined },
          timeout:   300_000,   // 5 min max for pg_dump
          maxBuffer: 100 * 1024 * 1024,
        }
      );

      await job.updateProgress(80);

      const stats  = fs.statSync(backupFile);
      const sizeMb = Math.round((stats.size / 1024 / 1024) * 100) / 100;

      // Rotate backups — keep the 7 most recent, delete the rest
      pruneOldBackups(backupDir, 7);

      await job.updateProgress(100);

      logger.info("[Worker:backup] Complete", {
        jobId:   job.id,
        file:    path.basename(backupFile),
        sizeMb,
      });

      void Alerts.backupSucceeded(
        Math.round(stats.size / 1024),
        Date.now() - (job.processedOn ?? Date.now())
      );

      return { file: backupFile, sizeMb, timestamp };
    },
    {
      connection:      createBullMQConnection() as unknown as import("bullmq").ConnectionOptions,
      concurrency:     1,
      stalledInterval: 360_000, // 6 min (pg_dump can be slow)
      maxStalledCount: 1,
    }
  );

  worker.on("failed", (_job, err) => {
    void Alerts.backupFailed(err.message);
  });

  attachWorkerEvents(worker, "backup");
  return worker;
}

function createIdempotencyCleanupWorker(): Worker {
  const worker = new Worker(
    "idempotency-cleanup",
    async (job: Job) => {
      logger.info("[Worker:idempotency-cleanup] Job started", { jobId: job.id });

      let totalDeleted  = 0;
      const BATCH_SIZE  = 1_000;
      // Safety cap: never loop more than 100 batches (100k rows max per run).
      // Prevents infinite loop if clock skew causes rows to be perpetually
      // "expired" but immediately re-inserted. Next hourly run catches the rest.
      const MAX_BATCHES = 100;
      let   batchCount  = 0;

      while (batchCount < MAX_BATCHES) {
        const result = await pool.query<{ id: string }>(
          `DELETE FROM idempotency_keys
           WHERE id IN (
             SELECT id FROM idempotency_keys
             WHERE expires_at < NOW()
             LIMIT $1
           )
           RETURNING id`,
          [BATCH_SIZE]
        );

        const batchDeleted = result.rowCount ?? 0;
        totalDeleted += batchDeleted;
        batchCount++;

        await job.updateProgress(
          Math.min(90, (batchCount / MAX_BATCHES) * 90)
        );

        // Done when we got fewer rows than the batch size
        if (batchDeleted < BATCH_SIZE) break;

        // Yield between batches — prevents monopolizing the DB connection
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
      }

      if (batchCount >= MAX_BATCHES) {
        logger.warn("[Worker:idempotency-cleanup] Hit batch limit — rerun next cycle", {
          totalDeleted,
          maxBatches: MAX_BATCHES,
        });
      }

      await job.updateProgress(100);
      logger.info("[Worker:idempotency-cleanup] Complete", {
        jobId: job.id,
        totalDeleted,
        batches: batchCount,
      });

      return { totalDeleted, batches: batchCount };
    },
    {
      connection:  createBullMQConnection() as unknown as import("bullmq").ConnectionOptions,
      concurrency: 1,
    }
  );

  attachWorkerEvents(worker, "idempotency-cleanup");
  return worker;
}

function createEmailWorker(): Worker {
  const worker = new Worker<EmailJob>(
    "email",
    async (job: Job<EmailJob>) => {
      const { sendEmail } = await import("../services/emailService");

      const { type } = job.data;
      logger.info("[Worker:email] Job started", {
        jobId: job.id,
        type,
        to:    job.data.to,
      });

      await job.updateProgress(10);
      await sendEmail(job.data);
      await job.updateProgress(100);

      logger.info("[Worker:email] Sent", {
        jobId: job.id,
        type,
        to:    job.data.to,
      });

      return { sent: true, type, to: job.data.to };
    },
    {
      connection:  createBullMQConnection() as unknown as import("bullmq").ConnectionOptions,
      concurrency: 5,
      limiter: {
        max:      20,
        duration: 1_000, // Max 20 emails per second
      },
    }
  );

  attachWorkerEvents(worker, "email");
  return worker;
}

function createPaymentWebhookWorker(): Worker {
  const worker = new Worker<PaymentWebhookJob>(
    "payment-webhook",
    async (job: Job<PaymentWebhookJob>) => {
      const { paymentEventId, paymentEventType, payload: rawPayload, provider } =
        job.data;

      logger.info("[Worker:payment-webhook] Job started", {
        jobId:         job.id,
        paymentEventId,
        paymentEventType,
        provider:      provider ?? "unknown",
      });

      await job.updateProgress(10);

      // Route by payment provider
      // Both LemonSqueezy and Razorpay funnel through this worker.
      // The provider field determines which handler processes the event.
      if (provider === "razorpay") {
        const { processWebhookEvent: processRazorpayWebhookEvent } = await import(
          "../services/paymentService"
        );

        let payload: unknown;
        try {
          payload = JSON.parse(rawPayload) as unknown;
        } catch {
          throw new Error(
            `Invalid JSON payload for Razorpay event ${paymentEventId}`
          );
        }

        await job.updateProgress(30);
        const result = await processRazorpayWebhookEvent(
          payload as import("../services/paymentService").LemonSqueezyWebhookPayload,
          rawPayload,
          paymentEventType
        );
        await job.updateProgress(100);

        logger.info("[Worker:payment-webhook] Razorpay event processed", {
          jobId:         job.id,
          paymentEventId,
          paymentEventType,
          success:       result.success,
        });

        if (!result.success && result.message !== "skipped") {
          void Alerts.webhookFailed(
            "razorpay",
            result.message,
            paymentEventId
          );
        }

        return result;
      }

      // Default: LemonSqueezy
      const { processWebhookEvent } = await import("../services/paymentService");

      let payload: unknown;
      try {
        payload = JSON.parse(rawPayload) as unknown;
      } catch {
        throw new Error(
          `Invalid JSON payload for LemonSqueezy event ${paymentEventId}`
        );
      }

      await job.updateProgress(30);
        const result = await processWebhookEvent(
          payload as import("../services/paymentService").LemonSqueezyWebhookPayload,
          rawPayload,
          paymentEventType
        );
      await job.updateProgress(100);

      logger.info("[Worker:payment-webhook] LemonSqueezy event processed", {
        jobId:         job.id,
        paymentEventId,
        paymentEventType,
        success:       result.success,
        tier:          result.tier,
      });

      if (!result.success && result.message !== "skipped") {
        void Alerts.webhookFailed(
          "lemonsqueezy",
          result.message,
          paymentEventId
        );
      }

      return result;
    },
    {
      connection:  createBullMQConnection() as unknown as import("bullmq").ConnectionOptions,
      // Process one payment at a time — no race conditions on
      // user tier updates. Order matters for payment events.
      concurrency:    1,
      maxStalledCount: 3,
    }
  );

  attachWorkerEvents(worker, "payment-webhook");
  return worker;
}

// ── Init ──────────────────────────────────────────────────
/**
 * Creates all workers. Call once at server startup.
 * Safe to call multiple times — subsequent calls are no-ops.
 * Workers are NOT created on import — safe for test environments.
 */
export function initWorkers(): void {
  if (workers !== null) {
    logger.debug("[Workers] Already initialized — skipping");
    return;
  }

  if (config.isTest) {
    logger.info("[Workers] Skipping worker init in test mode");
    workers = [];
    return;
  }

  logger.info("[Workers] Initializing BullMQ workers...");

  workers = [
    createTrustRecoveryWorker(),
    createBackupWorker(),
    createIdempotencyCleanupWorker(),
    createEmailWorker(),
    createPaymentWebhookWorker(),
  ];

  logger.info("[Workers] All workers initialized", {
    count: workers.length,
  });
}

// ── Shutdown ──────────────────────────────────────────────
/**
 * Gracefully closes all workers.
 * Called by gracefulShutdown.ts in Step 5.
 * Workers finish their current job before closing.
 */
export async function closeWorkers(): Promise<void> {
  if (!workers || workers.length === 0) {
    logger.debug("[Workers] No workers to close");
    return;
  }

  logger.info("[Workers] Closing BullMQ workers...", {
    count: workers.length,
  });

  const results = await Promise.allSettled(
    workers.map((w) => w.close())
  );

  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length > 0) {
    logger.warn("[Workers] Some workers did not close cleanly", {
      count: failed.length,
    });
  }

  workers = null;
  logger.info("[Workers] All workers closed");
}

// ── Status ────────────────────────────────────────────────
/**
 * Returns worker status for the health endpoint.
 */
export function getWorkerStatuses(): Array<{
  name:    string;
  running: boolean;
}> {
  if (!workers) return [];
  return workers.map((w) => ({
    name:    w.name,
    running: !w.closing,
  }));
}

// ── Private Helpers ───────────────────────────────────────

/**
 * Parses a PostgreSQL connection URL into components.
 * Validates each component against a strict allowlist to
 * prevent shell injection via DATABASE_URL.
 */
interface PgParts {
  host:     string;
  port:     string;
  db:       string;
  user:     string;
  password: string;
}

function parsePgUrl(dbUrl: string): PgParts {
  const url = new URL(dbUrl);

  // Strict allowlist — only alphanumeric, dash, dot, underscore
  const safeIdent = /^[a-zA-Z0-9_\-.]+$/;

  const host = url.hostname;
  const port = url.port || "5432";
  const db   = url.pathname.slice(1);
  const user = url.username;

  if (
    !safeIdent.test(host) ||
    !safeIdent.test(port) ||
    !safeIdent.test(db)   ||
    !safeIdent.test(user)
  ) {
    throw new Error(
      "Invalid characters in DB connection params — possible injection attempt"
    );
  }

  return {
    host,
    port,
    db,
    user,
    // Use undefined not "" when no password.
    // pg_dump with PGPASSWORD="" prompts interactively — hangs the process.
    password: url.password || "",
  };
}

/**
 * Keeps the N most recent backup files, deletes the rest.
 * Files are sorted by modification time (newest first).
 */
function pruneOldBackups(backupDir: string, keepCount: number): void {
  try {
    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith("undercity-") && f.endsWith(".sql"))
      .map((f) => ({
        name:     f,
        fullPath: path.join(backupDir, f),
        mtime:    fs.statSync(path.join(backupDir, f)).mtime.getTime(),
      }))
      .sort((a, b) => b.mtime - a.mtime); // Newest first

    for (const old of files.slice(keepCount)) {
      fs.unlinkSync(old.fullPath);
      logger.info("[Worker:backup] Old backup deleted", { file: old.name });
    }
  } catch (err) {
    // Pruning failure is not fatal — log and continue
    logger.warn("[Worker:backup] Backup pruning failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
