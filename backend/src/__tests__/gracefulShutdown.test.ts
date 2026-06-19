import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../config/database", () => ({
  pool:     { end: vi.fn().mockResolvedValue(undefined) },
  tickPool: { end: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock("../config/redis", () => ({
  default: { quit: vi.fn().mockResolvedValue(undefined) },
  redis:   { quit: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock("../utils/logger", () => ({
  logger: {
    info:  vi.fn(),
    warn:  vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("../utils/alerts", () => ({
  Alerts:         { gracefulShutdown: vi.fn().mockResolvedValue(undefined) },
  stopAlertQueue: vi.fn(),
}));

vi.mock("../config/sentry", () => ({
  flushSentry: vi.fn().mockResolvedValue(undefined),
  Sentry:      { captureException: vi.fn() },
}));

vi.mock("../queues/index", () => ({
  closeQueues: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../queues/workers", () => ({
  closeWorkers: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/gameTick", () => ({
  stopGameTick: vi.fn(),
}));

vi.mock("../config/socket", () => ({
  closeSocket: vi.fn().mockResolvedValue(undefined),
}));

import {
  trackRequests,
  getOpenRequestCount,
  isServerShuttingDown,
  registerCleanup,
  setupGracefulShutdown,
} from "../utils/gracefulShutdown";
import type { IncomingMessage, ServerResponse } from "http";
import { Server } from "http";

beforeEach(() => vi.clearAllMocks());

// ── helpers ──────────────────────────────────────────────

function makeRes(): ServerResponse & { _trigger: (e: string) => void } {
  const handlers: Record<string, () => void> = {};
  return {
    on: vi.fn((event: string, handler: () => void) => {
      handlers[event] = handler;
    }),
    _trigger: (event: string) => handlers[event]?.(),
  } as unknown as ServerResponse & { _trigger: (e: string) => void };
}

// ── trackRequests ─────────────────────────────────────────

describe("trackRequests", () => {
  it("calls next()", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    const next = vi.fn();
    trackRequests(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("attaches finish and close listeners", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    const next = vi.fn();
    trackRequests(req, res, next);
    expect(res.on).toHaveBeenCalledWith("finish", expect.any(Function));
    expect(res.on).toHaveBeenCalledWith("close",  expect.any(Function));
  });

  it("increments open request count", () => {
    const before = getOpenRequestCount();
    const req    = {} as IncomingMessage;
    const res    = makeRes();
    trackRequests(req, res, vi.fn());
    expect(getOpenRequestCount()).toBe(before + 1);
  });

  it("decrements on finish", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    trackRequests(req, res, vi.fn());
    const after = getOpenRequestCount();
    res._trigger("finish");
    expect(getOpenRequestCount()).toBe(after - 1);
  });

  it("does not double-decrement on finish then close", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    trackRequests(req, res, vi.fn());
    const after = getOpenRequestCount();
    res._trigger("finish");
    res._trigger("close");
    expect(getOpenRequestCount()).toBe(after - 1);
  });

  it("does not double-decrement on close then finish", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    trackRequests(req, res, vi.fn());
    const after = getOpenRequestCount();
    res._trigger("close");
    res._trigger("finish");
    expect(getOpenRequestCount()).toBe(after - 1);
  });

  it("never goes below 0", () => {
    const req  = {} as IncomingMessage;
    const res  = makeRes();
    trackRequests(req, res, vi.fn());
    res._trigger("finish");
    res._trigger("finish");
    res._trigger("close");
    expect(getOpenRequestCount()).toBeGreaterThanOrEqual(0);
  });
});

// ── getOpenRequestCount ───────────────────────────────────

describe("getOpenRequestCount", () => {
  it("returns a number", () => {
    expect(typeof getOpenRequestCount()).toBe("number");
  });

  it("returns non-negative value", () => {
    expect(getOpenRequestCount()).toBeGreaterThanOrEqual(0);
  });
});

// ── isServerShuttingDown ──────────────────────────────────

describe("isServerShuttingDown", () => {
  it("returns boolean", () => {
    expect(typeof isServerShuttingDown()).toBe("boolean");
  });

  it("is not shutting down at test start", () => {
    expect(isServerShuttingDown()).toBe(false);
  });
});

// ── registerCleanup ───────────────────────────────────────

describe("registerCleanup", () => {
  it("accepts a cleanup fn without throwing", () => {
    expect(() => registerCleanup(vi.fn().mockResolvedValue(undefined))).not.toThrow();
  });

  it("accepts multiple cleanup fns", () => {
    expect(() => {
      registerCleanup(vi.fn().mockResolvedValue(undefined));
      registerCleanup(vi.fn().mockResolvedValue(undefined));
      registerCleanup(vi.fn().mockResolvedValue(undefined));
    }).not.toThrow();
  });

  it("accepts async cleanup fn", () => {
    const asyncFn = async () => { await Promise.resolve(); };
    expect(() => registerCleanup(asyncFn)).not.toThrow();
  });
});

// ── setupGracefulShutdown ─────────────────────────────────

describe("setupGracefulShutdown", () => {
  it("registers SIGTERM handler", () => {
    const before = process.listeners("SIGTERM").length;
    setupGracefulShutdown(new Server());
    expect(process.listeners("SIGTERM").length).toBe(before + 1);
    process.removeAllListeners("SIGTERM");
  });

  it("registers SIGINT handler", () => {
    const before = process.listeners("SIGINT").length;
    setupGracefulShutdown(new Server());
    expect(process.listeners("SIGINT").length).toBe(before + 1);
    process.removeAllListeners("SIGINT");
  });

  it("registers unhandledRejection handler", () => {
    const spy = vi.spyOn(process, "on");
    setupGracefulShutdown(new Server());
    expect(spy).toHaveBeenCalledWith("unhandledRejection", expect.any(Function));
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
  });

  it("registers uncaughtException handler", () => {
    const spy = vi.spyOn(process, "on");
    setupGracefulShutdown(new Server());
    expect(spy).toHaveBeenCalledWith("uncaughtException", expect.any(Function));
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
  });

  it("does not throw when called multiple times", () => {
    expect(() => {
      setupGracefulShutdown(new Server());
      setupGracefulShutdown(new Server());
    }).not.toThrow();
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
  });
});

// ── unhandledRejection handler ────────────────────────────

describe("unhandledRejection handler", () => {
  afterEach(() => {
    process.removeAllListeners("unhandledRejection");
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
  });

  it("logs the rejection reason as string", async () => {
    const { logger } = vi.mocked(await import("../utils/logger"));
    setupGracefulShutdown(new Server());
    process.emit("unhandledRejection", "some string reason", Promise.resolve());
    expect(logger.error).toHaveBeenCalled();
  });

  it("logs the rejection reason as Error", async () => {
    const { logger } = vi.mocked(await import("../utils/logger"));
    setupGracefulShutdown(new Server());
    process.emit("unhandledRejection", new Error("oops"), Promise.resolve());
    expect(logger.error).toHaveBeenCalled();
  });
});
