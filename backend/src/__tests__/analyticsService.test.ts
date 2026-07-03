/**
 * Analytics Service unit tests.
 * No Docker required — DB calls are mocked.
 * Blueprint §3.10 — unit tests mock all dependencies.
 *
 * VITEST RULE: vi.mock() is HOISTED. Cannot reference
 * top-level variables. Define mock inside the factory.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mocks — no external references! ───────────────────────────
vi.mock("@config/database", () => ({
  db: {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  },
}));

vi.mock("@utils/logger", () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// ── Imports AFTER mocks ───────────────────────────────────────
import { eventBus, EventTypes } from "../common/events";
import { DomainEvent } from "../common/events/DomainEvent";
import { analyticsService } from "../modules/analytics";
import { db } from "@config/database";

// ── Test Event ────────────────────────────────────────────────
class TestGameTickEvent extends DomainEvent {
  readonly eventType = EventTypes.GAME_TICK;
  constructor(public readonly tick: number) {
    super();
  }
}

describe("AnalyticsService", () => {
  beforeEach(async () => {
    process.env["ANALYTICS_ENABLED"] = "true";
    process.env["ANALYTICS_FLUSH_INTERVAL_MS"] = "999999";

    // Reset service state
    analyticsService.reset();
    eventBus.clearAll();
    vi.mocked(db.query).mockClear();
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as never);
  });

  afterEach(async () => {
    await analyticsService.shutdown();
    eventBus.clearAll();
  });

  // ── 1 ─────────────────────────────────────────────────────
  it("initializes and subscribes to tracked events", () => {
    analyticsService.initialize();

    const stats = eventBus.getStats();
    expect(stats.registeredEventTypes).toBeGreaterThan(0);
  });

  // ── 2 ─────────────────────────────────────────────────────
  it("buffers events published on the bus", async () => {
    analyticsService.initialize();

    await eventBus.publish(new TestGameTickEvent(42));

    expect(analyticsService.getStats().bufferSize).toBe(1);
  });

  // ── 3 ─────────────────────────────────────────────────────
  it("flushes buffer to analytics schema on shutdown", async () => {
    analyticsService.initialize();

    await eventBus.publish(new TestGameTickEvent(1));
    await eventBus.publish(new TestGameTickEvent(2));
    await analyticsService.shutdown();

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO analytics.domain_events"),
      expect.any(Array),
    );
  });

  // ── 4 ─────────────────────────────────────────────────────
  it("does NOT throw if DB insert fails — analytics never crashes game", async () => {
    vi.mocked(db.query).mockRejectedValueOnce(new Error("DB is dead"));

    analyticsService.initialize();
    await eventBus.publish(new TestGameTickEvent(1));

    await expect(analyticsService.shutdown()).resolves.toBeUndefined();
  });

  // ── 5 ─────────────────────────────────────────────────────
  it("is disabled when ANALYTICS_ENABLED=false", async () => {
    process.env["ANALYTICS_ENABLED"] = "false";

    analyticsService.initialize();
    await eventBus.publish(new TestGameTickEvent(1));

    expect(analyticsService.getStats().bufferSize).toBe(0);
    expect(eventBus.getStats().registeredEventTypes).toBe(0);
  });

  // ── 6 ─────────────────────────────────────────────────────
  it("buffer is empty after successful flush", async () => {
    analyticsService.initialize();

    await eventBus.publish(new TestGameTickEvent(1));
    expect(analyticsService.getStats().bufferSize).toBe(1);

    await analyticsService.flush();
    expect(analyticsService.getStats().bufferSize).toBe(0);
  });

  // ── 7 ─────────────────────────────────────────────────────
  it("batch insert contains correct number of value placeholders", async () => {
    analyticsService.initialize();

    await eventBus.publish(new TestGameTickEvent(1));
    await eventBus.publish(new TestGameTickEvent(2));
    await analyticsService.flush();

    const calls = vi.mocked(db.query).mock.calls;
    const callArgs = calls[0];
    const queryStr = callArgs?.[0] as string;
    const values = callArgs?.[1] as unknown[];

    // 2 events × 6 columns each = 12 values
    expect(values).toHaveLength(12);
    expect(queryStr).toContain("$1");
    expect(queryStr).toContain("$7");
  });

  // ── 8 ─────────────────────────────────────────────────────
  it("getStats reports enabled status correctly", () => {
    process.env["ANALYTICS_ENABLED"] = "true";
    analyticsService.initialize();
    expect(analyticsService.getStats().enabled).toBe(true);
  });
});
