// ============================================================
// SOCKET.IO CONFIG — UNDERCITY
// ============================================================
// Authenticated WebSocket server with:
//   - Firebase token auth middleware (with timeout)
//   - Per-socket rate limiting (Redis-backed post-launch)
//   - Room management (user:<uid>, game:global)
//   - Online count broadcast (debounced)
//   - Safe notify helpers for game systems
//   - Clean shutdown support
//
// Localhost: allowedOrigins from config (http://localhost:5173)
// VPS:       allowedOrigins from config (https://yourdomain.com)
//   → No code change needed. Only .env values differ.
// ============================================================

import { Server as HttpServer }           from "http";
import { Server as SocketServer, Socket } from "socket.io";
import type { ExtendedError }             from "socket.io/dist/namespace";
import { logger }                         from "../utils/logger";
import { config }                         from "./index";
import { verifyFirebaseToken }            from "./firebase";
import { SocketNotInitializedError }      from "../utils/errors";

// ── Types ─────────────────────────────────────────────────

export interface SocketData {
  uid:         string;
  email:       string | undefined;
  joinedAt:    number;
  eventCount:  number;
  lastEventAt: number;
}

// ── Constants ─────────────────────────────────────────────

/** Max events per socket per window before rate limiting kicks in */
const SOCKET_RATE_LIMIT     = 60;
const SOCKET_RATE_WINDOW_MS = 60_000;

/**
 * Online count broadcast debounce.
 * 3s balances responsiveness vs broadcast storm on mass connect/disconnect.
 * (Previous value was 10s — too slow for connect/disconnect UX)
 */
const ONLINE_COUNT_DEBOUNCE_MS = 3_000;

// ── Module State ──────────────────────────────────────────

let io:               SocketServer | null = null;
let onlineCountTimer: NodeJS.Timeout | null = null;

// ── Helpers ───────────────────────────────────────────────

/** Type guard — validates socket.data was set by auth middleware */
function hasSocketData(data: unknown): data is SocketData {
  return (
    typeof data === "object"       &&
    data !== null                  &&
    typeof (data as SocketData).uid === "string" &&
    (data as SocketData).uid.length > 0
  );
}

/**
 * Per-socket rate limiter.
 * Resets the counter when the rate window expires.
 *
 * NOTE: This is intentionally per-socket, not per-UID.
 * A user with multiple tabs gets separate budgets per tab.
 * Post-launch: move to Redis-backed per-UID tracking for
 * cross-tab fairness. Tracked in tech debt.
 */
function isSocketRateLimited(socket: Socket): boolean {
  if (!hasSocketData(socket.data)) return true;

  const data = socket.data as SocketData;
  const now  = Date.now();

  // Reset counter when window has expired
  if (now - data.lastEventAt > SOCKET_RATE_WINDOW_MS) {
    data.eventCount  = 0;
    data.lastEventAt = now;
  }

  data.eventCount++;
  return data.eventCount > SOCKET_RATE_LIMIT;
}

// ── Online Count Broadcast ────────────────────────────────
// Debounced — rapid connect/disconnect events don't cause
// a broadcast storm. Timer is unref'd to not block shutdown.

function scheduleOnlineCountBroadcast(): void {
  // Cancel existing timer so only the last event in the
  // debounce window triggers the broadcast
  if (onlineCountTimer) {
    clearTimeout(onlineCountTimer);
    onlineCountTimer = null;
  }

  onlineCountTimer = setTimeout(() => {
    onlineCountTimer = null;
    if (!io) return;
    const count = io.sockets.sockets.size;
    io.emit("stats:online", { count, ts: Date.now() });
  }, ONLINE_COUNT_DEBOUNCE_MS);

  onlineCountTimer.unref();
}

function cancelOnlineCountBroadcast(): void {
  if (onlineCountTimer) {
    clearTimeout(onlineCountTimer);
    onlineCountTimer = null;
  }
}

// ── Init ──────────────────────────────────────────────────

export function initSocket(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin:      config.allowedOrigins,
      methods:     ["GET", "POST"],
      credentials: true,
    },
    transports:        ["websocket", "polling"],
    pingTimeout:       60_000,
    pingInterval:      25_000,
    maxHttpBufferSize: 1e6, // 1MB max message size

    connectionStateRecovery: {
      // 30s window — balances reconnect UX vs token expiry (1h)
      // Note: Firebase token verify timeout is 10s (firebase.ts)
      // Effective reconnect window is ~20s under worst-case verify latency
      maxDisconnectionDuration: 30_000,

      // SECURITY: always re-verify token on reconnect.
      // Revoked/expired tokens must not be able to resume sessions.
      skipMiddlewares: false,
    },
  });

  // ── Auth Middleware ────────────────────────────────────
  // Runs on every new connection and reconnection attempt.
  // Uses verifyFirebaseToken() which includes a 10s timeout.

  io.use(async (socket: Socket, next: (err?: ExtendedError) => void) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;

      if (!token) {
        return next(new Error("UNAUTHORIZED: No token provided"));
      }

      const decoded = await verifyFirebaseToken(token);

      socket.data = {
        uid:         decoded.uid,
        email:       decoded.email,
        joinedAt:    Date.now(),
        eventCount:  0,
        lastEventAt: Date.now(),
      } satisfies SocketData;

      logger.debug("[Socket] Authenticated", {
        socketId: socket.id,
        uid:      decoded.uid.slice(0, 8) + "...",
      });

      next();
    } catch (err) {
      logger.warn("[Socket] Auth failed", {
        socketId: socket.id,
        error:    err instanceof Error ? err.message : String(err),
      });
      next(new Error("UNAUTHORIZED: Invalid or expired token"));
    }
  });

  // ── Connection Handler ─────────────────────────────────

  io.on("connection", (socket: Socket) => {
    // Defensive guard — auth middleware should always set socket.data
    // but we check here to catch any middleware bypass bugs
    if (!hasSocketData(socket.data)) {
      logger.error("[Socket] Connected without valid auth data — disconnecting", {
        socketId: socket.id,
      });
      socket.disconnect(true);
      return;
    }

    const { uid } = socket.data as SocketData;

    // Join personal room — used for targeted notifications
    socket.join(`user:${uid}`);

    logger.info("[Socket] Connected", {
      socketId:  socket.id,
      uid:       uid.slice(0, 8) + "...",
      transport: socket.conn.transport.name,
    });

    // Broadcast updated count after debounce window
    scheduleOnlineCountBroadcast();

    // ── Event Handlers ──────────────────────────────────

    socket.on("ping", () => {
      if (isSocketRateLimited(socket)) {
        socket.emit("error", { code: "RATE_LIMITED", message: "Slow down" });
        return;
      }
      socket.emit("pong", { ts: Date.now() });
    });

    socket.on("join:game", () => {
      if (isSocketRateLimited(socket)) {
        socket.emit("error", { code: "RATE_LIMITED", message: "Slow down" });
        return;
      }
      socket.join("game:global");
      socket.emit("joined:game", {
        message: "Welcome to the Undercity",
        ts:      Date.now(),
      });
    });

    socket.on("disconnect", (reason: string) => {
      logger.info("[Socket] Disconnected", {
        socketId: socket.id,
        uid:      uid.slice(0, 8) + "...",
        reason,
      });
      scheduleOnlineCountBroadcast();
    });

    socket.on("error", (err: Error) => {
      logger.error("[Socket] Socket error", {
        socketId: socket.id,
        uid:      uid.slice(0, 8) + "...",
        error:    err.message,
      });
    });

    // Confirm connection to client
    socket.emit("connected", {
      socketId: socket.id,
      ts:       Date.now(),
      message:  "Real-time connection established",
    });
  });

  logger.info("[Socket] Initialized", {
    origins:   config.allowedOrigins,
    transports: ["websocket", "polling"],
  });

  return io;
}

// ── Shutdown ──────────────────────────────────────────────

export async function closeSocket(): Promise<void> {
  cancelOnlineCountBroadcast();
  if (!io) return;

  await new Promise<void>((resolve) => {
    io!.close(() => {
      logger.info("[Socket] Closed");
      io = null;
      resolve();
    });
  });
}

// ── Accessors ─────────────────────────────────────────────

export function getIO(): SocketServer {
  if (!io) throw new SocketNotInitializedError();
  return io;
}

// ── Notify Helpers ────────────────────────────────────────
// SocketNotify — use in route handlers (server is fully booted)
// SafeNotify   — use in game tick / queues (socket may not be ready)

export const SocketNotify = {
  /** Send event to a specific user's room */
  toUser(uid: string, event: string, data: unknown): void {
    getIO().to(`user:${uid}`).emit(event, data);
  },

  /** Send event to all players in the game:global room */
  toGame(event: string, data: unknown): void {
    getIO().to("game:global").emit(event, data);
  },

  /** Broadcast to all connected sockets */
  broadcast(event: string, data: unknown): void {
    getIO().emit(event, data);
  },

  /** Broadcast current online player count */
  onlineCount(count: number): void {
    getIO().emit("stats:online", { count, ts: Date.now() });
  },

  /**
   * Send crime result notification to a player.
   * reward is string — Postgres BIGINT returns as string in node-postgres.
   */
  crimeResult(uid: string, result: {
    success:   boolean;
    reward:    string;
    message:   string;
    crime:     string;
    xpGained?: number;
  }): void {
    this.toUser(uid, "notification", {
      type:    result.success ? "success" : "failure",
      title:   result.success ? "Crime Successful" : "Crime Failed",
      message: result.message,
      data: {
        reward:   result.reward,
        crime:    result.crime,
        xpGained: result.xpGained ?? 0,
      },
      ts: Date.now(),
    });
  },

  /** Push updated stats to a player */
  statUpdate(uid: string, stats: Record<string, number | string>): void {
    this.toUser(uid, "stats:update", { stats, ts: Date.now() });
  },

  /** Send a system notification to a player */
  system(
    uid:     string,
    message: string,
    level:   "info" | "warn" | "error" = "info"
  ): void {
    this.toUser(uid, "notification", {
      type:    "system",
      title:   "System",
      level,
      message,
      ts:      Date.now(),
    });
  },

  /** Broadcast maintenance notice to all connected players */
  maintenance(message: string): void {
    this.broadcast("maintenance", { message, ts: Date.now() });
  },
} as const;

/**
 * SafeNotify — null-guarded version for game systems.
 * Use in game tick and queues where Socket.IO may not be
 * initialized yet (e.g. during server startup or in tests).
 */
export const SafeNotify = {
  toUser(uid: string, event: string, data: unknown): void {
    if (!io) return;
    io.to(`user:${uid}`).emit(event, data);
  },

  toGame(event: string, data: unknown): void {
    if (!io) return;
    io.to("game:global").emit(event, data);
  },

  broadcast(event: string, data: unknown): void {
    if (!io) return;
    io.emit(event, data);
  },

  onlineCount(count: number): void {
    if (!io) return;
    io.emit("stats:online", { count, ts: Date.now() });
  },
} as const;
