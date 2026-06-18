import { pool } from "../config/database";
import { redis } from "../config/redis";
import { getIO } from "../config/socket";
import { config } from "../config";

export interface HealthStatus {
  status: "ok" | "degraded" | "down";
  uptime_seconds: number;
  timestamp: string;
  node_version: string;
  environment: string;
  services: {
    database: { status: string; latency_ms: number };
    redis: { status: string; latency_ms: number };
    memory: { heap_percent: number; rss_mb: number };
    sockets: { connections: number };
  };
}

let cachedHealth: { data: HealthStatus; timestamp: number } | null = null;
const CACHE_TTL_MS = 10_000;

export async function healthProbe(): Promise<HealthStatus> {
  if (cachedHealth && Date.now() - cachedHealth.timestamp < CACHE_TTL_MS) {
    return cachedHealth.data;
  }

  const dbStart = Date.now();
  let dbStatus = "connected";
  let dbLatency = 0;
  try {
    await pool.query("SELECT 1");
    dbLatency = Date.now() - dbStart;
  } catch {
    dbStatus = "error";
    dbLatency = Date.now() - dbStart;
  }

  const redisStart = Date.now();
  let redisStatus = "connected";
  let redisLatency = 0;
  try {
    const pong = await redis.ping();
    redisStatus = pong === "PONG" ? "connected" : "error";
    redisLatency = Date.now() - redisStart;
  } catch {
    redisStatus = "error";
    redisLatency = Date.now() - redisStart;
  }

  const mem = process.memoryUsage();
  const heapPercent = Math.round((mem.heapUsed / mem.heapTotal) * 100);
  const rssMb = Math.round(mem.rss / 1024 / 1024);

  let socketCount = 0;
  try { socketCount = getIO().sockets.sockets.size; } catch { /* not ready */ }

  let overall: "ok" | "degraded" | "down" = "ok";
  if (dbStatus === "error" && redisStatus === "error") {
    overall = "down";
  } else if (dbStatus === "error" || redisStatus === "error" || heapPercent >= 85) {
    overall = "degraded";
  }

  const result: HealthStatus = {
    status: overall,
    uptime_seconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    node_version: process.version,
    environment: config.nodeEnv,
    services: {
      database: { status: dbStatus, latency_ms: dbLatency },
      redis: { status: redisStatus, latency_ms: redisLatency },
      memory: { heap_percent: heapPercent, rss_mb: rssMb },
      sockets: { connections: socketCount },
    },
  };

  cachedHealth = { data: result, timestamp: Date.now() };
  return result;
}
