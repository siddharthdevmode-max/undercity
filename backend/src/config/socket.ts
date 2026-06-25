
import { Server as HttpServer }           from "http";
import { Server as SocketServer, Socket } from "socket.io";
import type { ExtendedError }             from "socket.io/dist/namespace";
import { logger }                         from "../utils/logger";
import { config }                         from "./index";
import { verifyFirebaseToken }            from "./firebase";
import { SocketNotInitializedError }      from "../utils/errors";


export interface SocketData {
  uid:         string;
  email:       string | undefined;
  joinedAt:    number;
  eventCount:  number;
  lastEventAt: number;
}


const SOCKET_RATE_LIMIT     = 60;
const SOCKET_RATE_WINDOW_MS = 60_000;

const ONLINE_COUNT_DEBOUNCE_MS = 3_000;


let io:               SocketServer | null = null;
let onlineCountTimer: NodeJS.Timeout | null = null;


function hasSocketData(data: unknown): data is SocketData {
  return (
    typeof data === "object"       &&
    data !== null                  &&
    typeof (data as SocketData).uid === "string" &&
    (data as SocketData).uid.length > 0
  );
}

function isSocketRateLimited(socket: Socket): boolean {
  if (!hasSocketData(socket.data)) return true;

  const data = socket.data as SocketData;
  const now  = Date.now();

  if (now - data.lastEventAt > SOCKET_RATE_WINDOW_MS) {
    data.eventCount  = 0;
    data.lastEventAt = now;
  }

  data.eventCount++;
  return data.eventCount > SOCKET_RATE_LIMIT;
}


function scheduleOnlineCountBroadcast(): void {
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
      maxDisconnectionDuration: 30_000,

      skipMiddlewares: false,
    },
  });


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


  io.on("connection", (socket: Socket) => {
    if (!hasSocketData(socket.data)) {
      logger.error("[Socket] Connected without valid auth data — disconnecting", {
        socketId: socket.id,
      });
      socket.disconnect(true);
      return;
    }

    const { uid } = socket.data as SocketData;

    socket.join(`user:${uid}`);

    logger.info("[Socket] Connected", {
      socketId:  socket.id,
      uid:       uid.slice(0, 8) + "...",
      transport: socket.conn.transport.name,
    });

    scheduleOnlineCountBroadcast();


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


export function getIO(): SocketServer {
  if (!io) throw new SocketNotInitializedError();
  return io;
}


export const SocketNotify = {
  toUser(uid: string, event: string, data: unknown): void {
    getIO().to(`user:${uid}`).emit(event, data);
  },

  toGame(event: string, data: unknown): void {
    getIO().to("game:global").emit(event, data);
  },

  broadcast(event: string, data: unknown): void {
    getIO().emit(event, data);
  },

  onlineCount(count: number): void {
    getIO().emit("stats:online", { count, ts: Date.now() });
  },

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

  statUpdate(uid: string, stats: Record<string, number | string>): void {
    this.toUser(uid, "stats:update", { stats, ts: Date.now() });
  },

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

  maintenance(message: string): void {
    this.broadcast("maintenance", { message, ts: Date.now() });
  },
} as const;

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
