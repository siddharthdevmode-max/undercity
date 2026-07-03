/**
 * InternalEventBus — in-process pub/sub for domain events.
 * Blueprint §1.2 — "modules communicate only through defined interfaces"
 *
 * Design decisions:
 * - Synchronous dispatch (no async surprises in handler order)
 * - Async handlers supported via Promise (fire-and-forget with error capture)
 * - Error in one handler NEVER crashes other handlers
 * - Full structured logging on every publish/subscribe/error
 * - Handler errors are captured and logged, never silently swallowed
 *
 * Future: when first module is extracted to its own service,
 * swap the transport here to NATS/Redis Streams.
 * Publisher/subscriber code stays identical. Blueprint §1.4.
 */

import { DomainEvent } from "./DomainEvent";
import { logger } from "../../utils/logger";

type EventHandler<T extends DomainEvent> = (event: T) => void | Promise<void>;

interface RegisteredHandler {
  eventType: string;
  handlerName: string;
  handler: EventHandler<DomainEvent>;
}

class InternalEventBus {
  private readonly handlers = new Map<string, RegisteredHandler[]>();
  private publishCount = 0;
  private errorCount = 0;

  /**
   * Subscribe to a domain event type.
   */
  subscribe<T extends DomainEvent>(
    eventType: string,
    handler: EventHandler<T>,
    handlerName: string,
  ): void {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, []);
    }

    this.handlers.get(eventType)!.push({
      eventType,
      handlerName,
      handler: handler as EventHandler<DomainEvent>,
    });

    logger.debug("[EventBus] Handler registered", {
      eventType,
      handlerName,
      totalHandlers: this.handlers.get(eventType)!.length,
    });
  }

  /**
   * Unsubscribe a handler by name.
   * Used in tests to clean up between runs.
   */
  unsubscribe(eventType: string, handlerName: string): void {
    const existing = this.handlers.get(eventType);
    if (!existing) return;

    this.handlers.set(
      eventType,
      existing.filter((h) => h.handlerName !== handlerName),
    );

    logger.debug("[EventBus] Handler unregistered", {
      eventType,
      handlerName,
    });
  }

  /**
   * Publish a domain event to all registered handlers.
   * Errors in individual handlers are caught and logged —
   * one bad handler NEVER blocks the others.
   */
  async publish<T extends DomainEvent>(event: T): Promise<void> {
    this.publishCount++;
    const handlers = this.handlers.get(event.eventType) ?? [];

    logger.debug("[EventBus] Publishing event", {
      eventType: event.eventType,
      eventId: event.eventId,
      correlationId: event.correlationId,
      handlerCount: handlers.length,
      publishCount: this.publishCount,
    });

    if (handlers.length === 0) {
      logger.debug("[EventBus] No handlers registered", {
        eventType: event.eventType,
      });
      return;
    }

    const results = await Promise.allSettled(
      handlers.map((h) => Promise.resolve(h.handler(event))),
    );

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      const handler = handlers[i];

      if (result.status === "rejected") {
        this.errorCount++;
        logger.error("[EventBus] Handler threw an error", {
          eventType: event.eventType,
          eventId: event.eventId,
          correlationId: event.correlationId,
          handlerName: handler.handlerName,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
          stack: result.reason instanceof Error ? result.reason.stack : undefined,
          totalErrors: this.errorCount,
        });
      }
    }
  }

  /**
   * Diagnostic info — used by health checks and tests.
   */
  getStats() {
    const registeredTypes: Record<string, string[]> = {};
    for (const [eventType, handlers] of this.handlers.entries()) {
      registeredTypes[eventType] = handlers.map((h) => h.handlerName);
    }
    return {
      registeredEventTypes: this.handlers.size,
      publishCount: this.publishCount,
      errorCount: this.errorCount,
      handlers: registeredTypes,
    };
  }

  /**
   * Clear all handlers AND reset counters.
   * Used between tests ONLY. Never call in production code.
   */
  clearAll(): void {
    this.handlers.clear();
    this.publishCount = 0;
    this.errorCount = 0;
    logger.debug("[EventBus] State fully reset — test use only");
  }
}

// Singleton — one bus for the entire application lifetime
export const eventBus = new InternalEventBus();
