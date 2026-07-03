/**
 * Analytics Service — consumes domain events, writes to analytics schema.
 * Blueprint §6.9 — isolated from operational database.
 *
 * Rules:
 * - NEVER import from other modules' internals
 * - NEVER query public.* tables
 * - ONLY write to analytics.* schema
 * - ONLY receive data via EventBus subscriptions
 */

import { db } from "@config/database";
import { eventBus, EventTypes } from "../../common/events";
import { logger } from "@utils/logger";
import type { DomainEvent } from "../../common/events/DomainEvent";

class AnalyticsService {
  // Read lazily at initialize() — not in constructor
  // This allows tests to set process.env before calling initialize()
  private enabled = false;
  private flushIntervalMs = 5000;

  private buffer: Array<{
    event_id: string;
    event_type: string;
    event_version: number;
    correlation_id: string;
    payload: Record<string, unknown>;
    occurred_at: Date;
  }> = [];

  private flushTimer: NodeJS.Timeout | null = null;

  /**
   * Register all EventBus subscriptions.
   * Reads config from process.env at call time — not at import time.
   * Called once at boot from server.ts.
   */
  initialize(): void {
    // Read env HERE, not in constructor
    this.enabled = process.env["ANALYTICS_ENABLED"] === "true";
    this.flushIntervalMs = parseInt(process.env["ANALYTICS_FLUSH_INTERVAL_MS"] ?? "5000", 10);

    if (!this.enabled) {
      logger.info("[Analytics] Disabled via ANALYTICS_ENABLED=false");
      return;
    }

    const trackedEvents = [
      EventTypes.USER_REGISTERED,
      EventTypes.USER_LOGGED_IN,
      EventTypes.USER_BANNED,
      EventTypes.SESSION_REVOKED,
      EventTypes.MONEY_TRANSFERRED,
      EventTypes.TRADE_COMPLETED,
      EventTypes.MARKET_LISTING_ADDED,
      EventTypes.CRIME_COMMITTED,
      EventTypes.PLAYER_ATTACKED,
      EventTypes.PLAYER_JAILED,
      EventTypes.MESSAGE_SENT,
      EventTypes.GANG_FORMED,
      EventTypes.PLAYER_TRAVELLED,
      EventTypes.STAT_INCREASED,
      EventTypes.LEVEL_UP,
      EventTypes.GAME_TICK,
      EventTypes.PLAYER_REPORTED,
      EventTypes.ACTION_TAKEN,
    ] as const;

    for (const eventType of trackedEvents) {
      eventBus.subscribe(eventType, (event) => this.bufferEvent(event), `analytics:${eventType}`);
    }

    this.flushTimer = setInterval(() => void this.flush(), this.flushIntervalMs);

    logger.info("[Analytics] Initialized", {
      trackedEvents: trackedEvents.length,
      flushIntervalMs: this.flushIntervalMs,
    });
  }

  private bufferEvent(event: DomainEvent): void {
    this.buffer.push({
      event_id: event.eventId,
      event_type: event.eventType,
      event_version: event.version,
      correlation_id: event.correlationId,
      payload: this.sanitizePayload(event),
      occurred_at: event.occurredAt,
    });
  }

  private sanitizePayload(event: DomainEvent): Record<string, unknown> {
    const raw = { ...event } as Record<string, unknown>;

    delete raw["eventId"];
    delete raw["occurredAt"];
    delete raw["version"];
    delete raw["correlationId"];
    delete raw["eventType"];

    const sensitiveKeys = [
      "password",
      "passwordHash",
      "token",
      "secret",
      "apiKey",
      "sessionId",
      "email",
      "ip",
    ];
    for (const key of sensitiveKeys) {
      delete raw[key];
    }

    return raw;
  }

  async flush(): Promise<void> {
    if (this.buffer.length === 0) return;

    const batch = this.buffer.splice(0, this.buffer.length);

    try {
      const values: unknown[] = [];
      const placeholders = batch.map((row, i) => {
        const base = i * 6;
        values.push(
          row.event_id,
          row.event_type,
          row.event_version,
          row.correlation_id,
          JSON.stringify(row.payload),
          row.occurred_at,
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::jsonb, $${base + 6})`;
      });

      await db.query(
        `INSERT INTO analytics.domain_events
           (event_id, event_type, event_version, correlation_id, payload, occurred_at)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (event_id) DO NOTHING`,
        values,
      );

      logger.debug("[Analytics] Flushed events", { count: batch.length });
    } catch (err) {
      logger.error("[Analytics] Flush failed — events dropped", {
        count: batch.length,
        error: err instanceof Error ? err.message : String(err),
      });
      // Analytics failures NEVER crash the game. Drop and log.
    }
  }

  async shutdown(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flush();
    logger.info("[Analytics] Shutdown complete");
  }

  /**
   * Reset all internal state.
   * For TEST USE ONLY — never call in production.
   */
  reset(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.buffer = [];
    this.enabled = false;
    this.flushIntervalMs = 5000;
  }

  getStats() {
    return {
      enabled: this.enabled,
      bufferSize: this.buffer.length,
      flushIntervalMs: this.flushIntervalMs,
    };
  }
}

// Singleton — one instance for the entire application lifetime
export const analyticsService = new AnalyticsService();
