/**
 * EventBus unit tests.
 * Tests run with zero Docker — pure in-memory.
 * Blueprint §3.10 — unit tests mock all dependencies.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { eventBus, EventTypes } from "../common/events";
import { DomainEvent } from "../common/events/DomainEvent";

// ── Test Event ────────────────────────────────────────────────
class TestEvent extends DomainEvent {
  readonly eventType = EventTypes.GAME_TICK;
  constructor(
    public readonly payload: string,
    correlationId?: string,
  ) {
    super(correlationId);
  }
}

describe("InternalEventBus", () => {
  beforeEach(() => {
    eventBus.clearAll();
  });

  it("publishes to a registered handler", async () => {
    const handler = vi.fn();
    eventBus.subscribe(EventTypes.GAME_TICK, handler, "test-handler");

    const event = new TestEvent("hello");
    await eventBus.publish(event);

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(event);
  });

  it("publishes to multiple handlers for the same event", async () => {
    const h1 = vi.fn();
    const h2 = vi.fn();
    eventBus.subscribe(EventTypes.GAME_TICK, h1, "handler-1");
    eventBus.subscribe(EventTypes.GAME_TICK, h2, "handler-2");

    await eventBus.publish(new TestEvent("hello"));

    expect(h1).toHaveBeenCalledOnce();
    expect(h2).toHaveBeenCalledOnce();
  });

  it("does not call handlers for different event types", async () => {
    const handler = vi.fn();
    eventBus.subscribe(EventTypes.CRIME_COMMITTED, handler, "crime-handler");

    await eventBus.publish(new TestEvent("hello"));

    expect(handler).not.toHaveBeenCalled();
  });

  it("one failing handler does NOT stop other handlers", async () => {
    const badHandler = vi.fn().mockRejectedValue(new Error("handler exploded"));
    const goodHandler = vi.fn();

    eventBus.subscribe(EventTypes.GAME_TICK, badHandler, "bad-handler");
    eventBus.subscribe(EventTypes.GAME_TICK, goodHandler, "good-handler");

    // Should NOT throw
    await expect(eventBus.publish(new TestEvent("hello"))).resolves.toBeUndefined();

    expect(badHandler).toHaveBeenCalledOnce();
    expect(goodHandler).toHaveBeenCalledOnce();
  });

  it("records error count when handler throws", async () => {
    eventBus.subscribe(
      EventTypes.GAME_TICK,
      vi.fn().mockRejectedValue(new Error("boom")),
      "exploding-handler",
    );

    await eventBus.publish(new TestEvent("hello"));

    const stats = eventBus.getStats();
    expect(stats.errorCount).toBe(1);
  });

  it("unsubscribes a handler by name", async () => {
    const handler = vi.fn();
    eventBus.subscribe(EventTypes.GAME_TICK, handler, "removable");
    eventBus.unsubscribe(EventTypes.GAME_TICK, "removable");

    await eventBus.publish(new TestEvent("hello"));

    expect(handler).not.toHaveBeenCalled();
  });

  it("threads correlationId through events", async () => {
    const captured: string[] = [];
    eventBus.subscribe(
      EventTypes.GAME_TICK,
      (e) => {
        captured.push(e.correlationId);
      },
      "correlation-checker",
    );

    const event = new TestEvent("hello", "my-correlation-id-123");
    await eventBus.publish(event);

    expect(captured[0]).toBe("my-correlation-id-123");
  });

  it("getStats reflects registered handlers", () => {
    eventBus.subscribe(EventTypes.GAME_TICK, vi.fn(), "h1");
    eventBus.subscribe(EventTypes.GAME_TICK, vi.fn(), "h2");
    eventBus.subscribe(EventTypes.CRIME_COMMITTED, vi.fn(), "h3");

    const stats = eventBus.getStats();
    expect(stats.registeredEventTypes).toBe(2);
    expect(stats.handlers[EventTypes.GAME_TICK]).toHaveLength(2);
    expect(stats.handlers[EventTypes.CRIME_COMMITTED]).toHaveLength(1);
  });

  it("publishes without throwing when no handlers registered", async () => {
    await expect(eventBus.publish(new TestEvent("lonely event"))).resolves.toBeUndefined();
  });

  it("event has required fields", () => {
    const event = new TestEvent("payload", "corr-123");
    expect(event.eventId).toBeTruthy();
    expect(event.occurredAt).toBeInstanceOf(Date);
    expect(event.version).toBe(1);
    expect(event.correlationId).toBe("corr-123");
    expect(event.eventType).toBe(EventTypes.GAME_TICK);
  });
});
