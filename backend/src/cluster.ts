// ============================================================
// CLUSTER MANAGER — UNDERCITY
// ============================================================
// Forks worker processes to use multiple CPU cores.
// Falls back to single-process mode on dev/test or when
// CLUSTER_ENABLED=false — no wasted cores on a dev machine.
//
// WORKER STRATEGY:
//   - Dev/test:  single process (no forking)
//   - Prod:      min(CPU count, CLUSTER_MAX_WORKERS) workers
//   - Crashed workers are respawned with exponential backoff
//   - Crash loop protection: stops after MAX_RESPAWN_ATTEMPTS
//
// ENV VARS (all optional):
//   CLUSTER_ENABLED=false     — force single-process (any env)
//   CLUSTER_MAX_WORKERS=4     — cap worker count (default: CPU count)
//   CLUSTER_RESPAWN_DELAY_MS=1000  — base respawn delay (default: 1000)
// ============================================================

import cluster from "cluster";
import os       from "os";
import { logger } from "./utils/logger";

// ── Config ────────────────────────────────────────────────

const NODE_ENV = process.env["NODE_ENV"] ?? "development";

const isProduction  = NODE_ENV === "production";
const isTest        = NODE_ENV === "test";

/** Respect CLUSTER_ENABLED=false to force single-process mode */
const clusterEnabled = (() => {
  const val = process.env["CLUSTER_ENABLED"]?.trim().toLowerCase();
  if (val === "false" || val === "0") return false;
  if (val === "true"  || val === "1") return true;
  // Default: only cluster in production
  return isProduction;
})();

/** Cap worker count — prevents 32-worker chaos on beefy dev machines */
const maxWorkers = (() => {
  const val = parseInt(process.env["CLUSTER_MAX_WORKERS"] ?? "", 10);
  return Number.isNaN(val) || val < 1 ? os.cpus().length : val;
})();

const workerCount = Math.min(os.cpus().length, maxWorkers);

/** Base delay before respawning a dead worker (ms) */
const BASE_RESPAWN_DELAY_MS = (() => {
  const val = parseInt(process.env["CLUSTER_RESPAWN_DELAY_MS"] ?? "", 10);
  return Number.isNaN(val) || val < 100 ? 1_000 : val;
})();

/** Stop respawning after this many rapid deaths — circuit breaker */
const MAX_RESPAWN_ATTEMPTS = 10;
const RAPID_DEATH_WINDOW_MS = 60_000; // deaths within 60s count as rapid

// ── Types ─────────────────────────────────────────────────

interface WorkerState {
  attempts:  number;
  lastDeath: number;
}

// ── Primary Process ───────────────────────────────────────

function startPrimary(): void {
  logger.info("[Cluster] Primary process started", {
    pid:     process.pid,
    workers: workerCount,
    cpus:    os.cpus().length,
    env:     NODE_ENV,
  });

  // Track respawn attempts per worker PID
  const workerState = new Map<number, WorkerState>();

  // Fork initial workers
  for (let i = 0; i < workerCount; i++) {
    spawnWorker(workerState);
  }

  // Handle worker death
  cluster.on("exit", (worker, code, signal) => {
    const pid   = worker.process.pid ?? 0;
    const state = workerState.get(pid) ?? { attempts: 0, lastDeath: 0 };

    const now        = Date.now();
    const isRapid    = (now - state.lastDeath) < RAPID_DEATH_WINDOW_MS;
    const newAttempts = isRapid ? state.attempts + 1 : 1;

    workerState.delete(pid);

    logger.warn("[Cluster] Worker died", {
      pid,
      code,
      signal,
      respawnAttempt: newAttempts,
    });

    // Circuit breaker — stop respawning if it keeps crashing
    if (newAttempts > MAX_RESPAWN_ATTEMPTS) {
      logger.error("[Cluster] Worker crash loop detected — not respawning", {
        pid,
        attempts: newAttempts,
        hint: "Check logs for the root cause before restarting.",
      });
      return;
    }

    // Exponential backoff: 1s, 2s, 4s, 8s ... capped at 30s
    const delay = Math.min(
      BASE_RESPAWN_DELAY_MS * Math.pow(2, newAttempts - 1),
      30_000
    );

    logger.info("[Cluster] Respawning worker", {
      delayMs: delay,
      attempt: newAttempts,
    });

    setTimeout(() => {
      const newWorker = spawnWorker(workerState);
      // Carry forward attempt count so backoff persists
      const newPid = newWorker.process.pid ?? 0;
      workerState.set(newPid, { attempts: newAttempts, lastDeath: now });
    }, delay);
  });

  cluster.on("online", (worker) => {
    logger.debug("[Cluster] Worker online", { pid: worker.process.pid });
  });

  // Handle primary process signals
  process.on("SIGTERM", () => gracefulShutdownPrimary("SIGTERM"));
  process.on("SIGINT",  () => gracefulShutdownPrimary("SIGINT"));
}

function spawnWorker(workerState: Map<number, WorkerState>): cluster.Worker {
  const worker = cluster.fork();
  const pid    = worker.process.pid ?? 0;
  workerState.set(pid, { attempts: 0, lastDeath: 0 });
  return worker;
}

function gracefulShutdownPrimary(signal: string): void {
  logger.info("[Cluster] Primary received signal — shutting down workers", {
    signal,
  });

  // Send shutdown signal to all workers
  for (const worker of Object.values(cluster.workers ?? {})) {
    worker?.process.kill("SIGTERM");
  }

  // Give workers time to finish, then exit
  setTimeout(() => {
    logger.info("[Cluster] Primary exiting");
    process.exit(0);
  }, 5_000);
}

// ── Entry Point ───────────────────────────────────────────

if (!clusterEnabled || isTest) {
  // Single-process mode — dev, test, or CLUSTER_ENABLED=false
  logger.info("[Cluster] Running in single-process mode", {
    env:    NODE_ENV,
    reason: isTest
      ? "test environment"
      : !isProduction
        ? "development mode (set CLUSTER_ENABLED=true to override)"
        : "CLUSTER_ENABLED=false",
  });

  void import("./server");

} else if (cluster.isPrimary) {
  startPrimary();

} else {
  // Worker process — just boot the server
  void import("./server");
}
