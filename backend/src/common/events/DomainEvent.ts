/**
 * Base class for all domain events in Undercity.
 * Blueprint §1.2 — modules publish events, never call each other directly.
 *
 * Every event is:
 * - Typed (string literal union, not magic strings)
 * - Versioned (payload shape can evolve without breaking subscribers)
 * - Immutable (readonly fields)
 * - Traceable (correlationId threads through async boundaries)
 */

import { randomUUID } from "crypto";

export abstract class DomainEvent {
  readonly eventId: string;
  readonly occurredAt: Date;
  readonly version: number;
  readonly correlationId: string;

  abstract readonly eventType: string;

  constructor(correlationId?: string) {
    this.eventId = randomUUID();
    this.occurredAt = new Date();
    this.version = 1;
    this.correlationId = correlationId ?? randomUUID();
  }
}
