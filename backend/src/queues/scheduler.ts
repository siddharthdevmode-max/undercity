// ============================================================
// JOB SCHEDULER — UNDERCITY
// ============================================================
// Sets up recurring BullMQ repeat jobs on server startup.
// Queues are accessed via lazy getter functions — never
// imported at module level to prevent import-time side effects.
//
// FIX: replaced require() with async dynamic import() for
// consistency with the rest of the codebase (ESM-safe).
// ============================================================

import { Queue }  from "bullmq";
import { logger } from "../utils/logger";
import { config } from "../config";

interface ScheduledJob {
  getQueue: () => Queue;
  name:     string;
  pattern:  string;
  tz:       string;
  jobId:    string;
  data?:    Record<string, unknown>;
}

interface RepeatableJobInfo {
  queue:    string;
  name:     string;
  pattern:  string;
  nextRun?: number;
}

// ── Lazy queue accessors ───────────────────────────────────
// Imported dynamically so this module is safe to import in
// tests without triggering real Redis/BullMQ connections.
// getScheduledJobs() is only called at runtime (after boot).

async function getQueueModule() {
  return import("./index");
}

async function buildScheduledJobs(): Promise<ScheduledJob[]> {
  const {
    getBackupQueue,
    getTrustRecoveryQueue,
    getEmailQueue,
    idempotencyCleanupQueue,
  } = await getQueueModule();

  return [
    {
      getQueue: getBackupQueue,
      name:     "daily-backup",
      pattern:  "0 2 * * *",
      tz:       "UTC",
      jobId:    "scheduled:backup:daily",
    },
    {
      getQueue: getTrustRecoveryQueue,
      name:     "daily-trust-recovery",
      pattern:  "0 3 * * *",
      tz:       "UTC",
      jobId:    "scheduled:trust-recovery:daily",
    },
    {
      getQueue: getEmailQueue,
      name:     "daily-email-queue-purge",
      pattern:  "0 4 * * *",
      tz:       "UTC",
      jobId:    "scheduled:email-purge:daily",
      data:     { task: "purge_old_failed" },
    },
    {
      getQueue: () => idempotencyCleanupQueue,
      name:     "hourly-idempotency-cleanup",
      pattern:  "5 * * * *",
      tz:       "UTC",
      jobId:    "scheduled:idempotency-cleanup:hourly",
    },
  ];
}

// ── Upsert helper ──────────────────────────────────────────
// Removes the existing repeatable job first so pattern changes
// take effect immediately without stale schedules lingering.

async function upsertScheduledJob(job: ScheduledJob): Promise<void> {
  const queue      = job.getQueue();
  const repeatOpts = { pattern: job.pattern, tz: job.tz };

  try {
    await queue.removeRepeatable(job.name, repeatOpts);
  } catch {
    // Expected on first boot — job doesn't exist yet
  }

  await queue.add(job.name, job.data ?? {}, {
    repeat:   repeatOpts,
    jobId:    job.jobId,
    attempts: 3,
    backoff:  { type: "exponential", delay: 60_000 },
  });
}

// ── Public API ────────────────────────────────────────────

export async function setupScheduledJobs(): Promise<void> {
  if (config.isTest) {
    logger.info("[Scheduler] Skipping in test mode");
    return;
  }

  logger.info("[Scheduler] Setting up scheduled jobs...");

  const jobs    = await buildScheduledJobs();
  const results = await Promise.allSettled(
    jobs.map((job) => upsertScheduledJob(job))
  );

  const succeeded: string[] = [];
  const failed:    string[] = [];

  results.forEach((result, i) => {
    const job = jobs[i]!;
    if (result.status === "fulfilled") {
      succeeded.push(`${job.name} (${job.pattern} ${job.tz})`);
    } else {
      const reason = result.reason instanceof Error
        ? result.reason.message
        : String(result.reason);
      failed.push(`${job.name}: ${reason}`);
      logger.error("[Scheduler] Failed to schedule job", {
        job:   job.name,
        error: reason,
      });
    }
  });

  if (succeeded.length > 0) {
    logger.info("[Scheduler] Jobs configured", { jobs: succeeded });
  }
  if (failed.length > 0) {
    logger.warn("[Scheduler] Some jobs failed to schedule", { failed });
  }
}

export async function teardownScheduledJobs(): Promise<void> {
  logger.info("[Scheduler] Removing all scheduled jobs...");

  const jobs    = await buildScheduledJobs();
  const results = await Promise.allSettled(
    jobs.map((job) =>
      job.getQueue().removeRepeatable(job.name, {
        pattern: job.pattern,
        tz:      job.tz,
      })
    )
  );

  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length > 0) {
    logger.warn("[Scheduler] Some jobs could not be removed", {
      count: failed.length,
    });
  }

  logger.info("[Scheduler] Teardown complete");
}

export async function listScheduledJobs(): Promise<RepeatableJobInfo[]> {
  const jobs    = await buildScheduledJobs();
  const results = await Promise.allSettled(
    jobs.map(async (job) => {
      const queue       = job.getQueue();
      const repeatables = await queue.getRepeatableJobs();
      return repeatables.map(
        (r): RepeatableJobInfo => ({
          queue:   queue.name,
          name:    r.name,
          pattern: r.pattern ?? "",
          nextRun: r.next,
        })
      );
    })
  );

  return results
    .filter(
      (r): r is PromiseFulfilledResult<RepeatableJobInfo[]> =>
        r.status === "fulfilled"
    )
    .flatMap((r) => r.value);
}
