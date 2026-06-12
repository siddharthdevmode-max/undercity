import { Queue, QueueEvents } from "bullmq";
import { config }             from "../config";
import { logger }             from "../utils/logger";
import { Alerts }             from "../utils/alerts";

// ============================================================
// BULLMQ QUEUE SYSTEM — UNDERCITY
// ============================================================
// IMPORTANT:
//   Queues must NOT be created at module load time.
//   They are initialized explicitly during server boot via
//   initQueues() after Redis is confirmed healthy.
//
// WHY:
//   Import-time queue creation can block startup silently,
//   create test instability, and make startup order unclear.
// ============================================================

const connection = {
  host:                 config.redis.host,
  port:                 config.redis.port,
  password:             config.redis.password || undefined,
  tls:                  config.redis.tls ? {} : undefined,
  connectTimeout:       10_000,
  maxRetriesPerRequest: null,
} as const;

export { connection as bullmqConnection };

// ── Lazy queue singletons ──────────────────────────────────

export let trustRecoveryQueue!: Queue;
export let backupQueue!: Queue;
export let idempotencyCleanupQueue!: Queue;
export let emailQueue!: Queue;
export let gameTickQueue!: Queue;
export let paymentWebhookQueue!: Queue;

let queuesInitialized = false;
let queueEvents: QueueEvents | null = null;

function makeQueue(
  name: string,
  overrides: Partial<ConstructorParameters<typeof Queue>[1]> = {}
): Queue {
  return new Queue(name, {
    connection,
    defaultJobOptions: {
      attempts:         3,
      backoff:          { type: "exponential", delay: 5_000 },
      removeOnComplete: { count: 100, age: 60 * 60 * 24 },
      removeOnFail:     { count: 500, age: 60 * 60 * 24 * 7 },
    },
    ...overrides,
  });
}

export function initQueues(): void {
  if (queuesInitialized) {
    logger.debug("[Queues] Already initialized — skipping");
    return;
  }

  if (config.isTest) {
    logger.info("[Queues] Skipping queue initialization in test mode");
    queuesInitialized = true;
    return;
  }

  trustRecoveryQueue = makeQueue("trust-recovery", {
    defaultJobOptions: {
      attempts:         3,
      backoff:          { type: "exponential", delay: 5_000 },
      removeOnComplete: { count: 100, age: 86_400 },
      removeOnFail:     { count: 500, age: 604_800 },
    },
  });

  backupQueue = makeQueue("database-backup", {
    defaultJobOptions: {
      attempts:         2,
      backoff:          { type: "fixed", delay: 60_000 },
      removeOnComplete: { count: 10, age: 86_400 * 7 },
      removeOnFail:     { count: 50, age: 86_400 * 30 },
    },
  });

  idempotencyCleanupQueue = makeQueue("idempotency-cleanup", {
    defaultJobOptions: {
      attempts:         3,
      backoff:          { type: "exponential", delay: 2_000 },
      removeOnComplete: { count: 50 },
      removeOnFail:     { count: 100 },
    },
  });

  emailQueue = makeQueue("email", {
    defaultJobOptions: {
      attempts:         5,
      backoff:          { type: "exponential", delay: 10_000 },
      removeOnComplete: { count: 200, age: 86_400 },
      removeOnFail:     { count: 500, age: 86_400 * 7 },
    },
  });

  gameTickQueue = makeQueue("game-tick", {
    defaultJobOptions: {
      attempts:         1,
      removeOnComplete: { count: 10 },
      removeOnFail:     { count: 100 },
    },
  });

  paymentWebhookQueue = makeQueue("payment-webhook", {
    defaultJobOptions: {
      attempts:         5,
      backoff:          { type: "exponential", delay: 30_000 },
      removeOnComplete: { count: 500, age: 86_400 * 30 },
      removeOnFail:     { count: 500, age: 86_400 * 30 },
    },
  });

  queuesInitialized = true;
  logger.info("[Queues] BullMQ queues initialized");
}

function ensureQueuesInitialized(): void {
  if (!queuesInitialized) {
    throw new Error(
      "[Queues] Queues not initialized. Call initQueues() during server boot first."
    );
  }
}

function getAllQueues(): Queue[] {
  ensureQueuesInitialized();

  if (config.isTest) return [];

  return [
    trustRecoveryQueue,
    backupQueue,
    idempotencyCleanupQueue,
    emailQueue,
    gameTickQueue,
    paymentWebhookQueue,
  ];
}

// ── Queue events ───────────────────────────────────────────

export function initQueueEvents(): void {
  if (config.isTest) return;

  ensureQueuesInitialized();

  if (queueEvents) {
    logger.debug("[Queues] Queue events already initialized — skipping");
    return;
  }

  queueEvents = new QueueEvents("email", { connection });

  queueEvents.on("failed", ({ jobId, failedReason }) => {
    logger.error("[Queues] Email job permanently failed", {
      jobId,
      failedReason,
    });

    void Alerts.systemError(
      "Email Queue Failure",
      `Job ${jobId} failed: ${failedReason}`,
      "medium"
    );
  });

  queueEvents.on("stalled", ({ jobId }) => {
    logger.warn("[Queues] Email job stalled", { jobId });
  });

  logger.info("[Queues] Queue events initialized");
}

// ── Stats / health ────────────────────────────────────────

export interface QueueStats {
  name:      string;
  waiting:   number;
  active:    number;
  completed: number;
  failed:    number;
  delayed:   number;
  paused:    number;
}

export async function getQueueStats(): Promise<QueueStats[]> {
  if (config.isTest) return [];

  const queues = getAllQueues();

  const results = await Promise.allSettled(
    queues.map(async (q) => {
      const counts = await q.getJobCounts(
        "waiting",
        "active",
        "completed",
        "failed",
        "delayed",
        "paused"
      );

      return {
        name:      q.name,
        waiting:   counts.waiting   ?? 0,
        active:    counts.active    ?? 0,
        completed: counts.completed ?? 0,
        failed:    counts.failed    ?? 0,
        delayed:   counts.delayed   ?? 0,
        paused:    counts.paused    ?? 0,
      } satisfies QueueStats;
    })
  );

  return results
    .filter((r): r is PromiseFulfilledResult<QueueStats> => r.status === "fulfilled")
    .map((r) => r.value);
}

export async function isQueueHealthy(): Promise<boolean> {
  if (config.isTest) return true;

  try {
    const queues = getAllQueues();
    await Promise.all(queues.map((q) => q.isPaused()));
    return true;
  } catch {
    return false;
  }
}

// ── Shutdown ──────────────────────────────────────────────

export async function closeQueues(): Promise<void> {
  if (!queuesInitialized) {
    logger.debug("[Queues] No queues initialized — nothing to close");
    return;
  }

  logger.info("[Queues] Closing BullMQ queues...");

  const queues = config.isTest ? [] : getAllQueues();

  const results = await Promise.allSettled([
    ...queues.map((q) => q.close()),
    queueEvents?.close() ?? Promise.resolve(),
  ]);

  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length > 0) {
    logger.warn("[Queues] Some queues did not close cleanly", {
      count: failed.length,
    });
  }

  logger.info("[Queues] BullMQ queues closed");
}

// ── Email helpers ──────────────────────────────────────────

export type EmailJobType =
  | "welcome"
  | "security_alert"
  | "purchase_confirm"
  | "email_verify"
  | "password_reset"
  | "ban_notice"
  | "support_reply";

export interface EmailJobWelcome       { type: "welcome";          to: string; username: string }
export interface EmailJobSecurityAlert { type: "security_alert";   to: string; username: string; event: string; ip?: string }
export interface EmailJobPurchase      { type: "purchase_confirm"; to: string; username: string; points: number; packName: string; amountCents: number }
export interface EmailJobVerify        { type: "email_verify";     to: string; username: string; link: string }
export interface EmailJobPasswordReset { type: "password_reset";   to: string; username: string; link: string }
export interface EmailJobBanNotice     { type: "ban_notice";       to: string; username: string; reason: string; expiresAt?: string }
export interface EmailJobSupportReply  { type: "support_reply";    to: string; username: string; ticketId: string; message: string }

export type EmailJob =
  | EmailJobWelcome
  | EmailJobSecurityAlert
  | EmailJobPurchase
  | EmailJobVerify
  | EmailJobPasswordReset
  | EmailJobBanNotice
  | EmailJobSupportReply;

const EMAIL_PRIORITY: Record<EmailJobType, number> = {
  security_alert:   1,
  ban_notice:       2,
  email_verify:     3,
  password_reset:   3,
  support_reply:    5,
  purchase_confirm: 5,
  welcome:          10,
};

export async function queueEmail(job: EmailJob): Promise<void> {
  ensureQueuesInitialized();

  await emailQueue.add(job.type, job, {
    priority: EMAIL_PRIORITY[job.type] ?? 10,
    jobId:    job.type === "welcome" ? `welcome:${job.to}` : undefined,
  });
}

export async function queueEmailBulk(jobs: EmailJob[]): Promise<void> {
  ensureQueuesInitialized();

  const bulkJobs = jobs.map((job) => ({
    name: job.type,
    data: job,
    opts: { priority: EMAIL_PRIORITY[job.type] ?? 10 },
  }));

  await emailQueue.addBulk(bulkJobs);
}

// ── Payment webhook helper ─────────────────────────────────

export interface PaymentWebhookJob {
  provider?:         "lemonsqueezy" | "razorpay";
  paymentEventId:    string;
  paymentEventType:  string;
  payload:           string;
  receivedAt:        string;
}

export async function queuePaymentWebhook(job: PaymentWebhookJob): Promise<void> {
  ensureQueuesInitialized();

  await paymentWebhookQueue.add("payment-webhook-job", job, {
    jobId: `payment:${job.paymentEventId}`,
  });
}

// ── Safe lazy getters for use in route handlers ────────────
// Routes import these instead of the raw queue variables.
// These are safe to import at module load time — they only
// access the queue when actually called (inside a handler),
// by which point initQueues() has already run during boot.

export function getEmailQueue(): Queue {
  ensureQueuesInitialized();
  return emailQueue;
}

export function getPaymentWebhookQueue(): Queue {
  ensureQueuesInitialized();
  return paymentWebhookQueue;
}

export function getTrustRecoveryQueue(): Queue {
  ensureQueuesInitialized();
  return trustRecoveryQueue;
}

export function getBackupQueue(): Queue {
  ensureQueuesInitialized();
  return backupQueue;
}
