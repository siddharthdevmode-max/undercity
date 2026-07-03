/**
 * @undercity/shared-types
 * Shared TypeScript types between backend API and frontend.
 * Blueprint §3.1 — shared code between apps
 *
 * Rule: Only types/interfaces/enums here.
 * No business logic. No imports from backend or frontend.
 */

// ── Domain Event Base ─────────────────────────────────────────
export interface DomainEvent {
  readonly eventId: string;
  readonly eventType: string;
  readonly occurredAt: Date;
  readonly version: number;
}

// ── API Response Shape ────────────────────────────────────────
export interface ApiResponse<T = unknown> {
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    cursor?: string;
  };
}

export interface ApiError {
  error: string;
  code: string;
  details: unknown | null;
  requestId?: string;
}

// ── Pagination ────────────────────────────────────────────────
export interface CursorPaginationParams {
  cursor?: string;
  limit?: number;
}

export interface CursorPaginationMeta {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

// ── User / Identity ───────────────────────────────────────────
export type UserRole = 'player' | 'moderator' | 'admin' | 'developer';

export interface UserPublicProfile {
  id: number;
  username: string;
  role: UserRole;
  level: number;
  createdAt: string;
}

// ── Health Check ──────────────────────────────────────────────
export interface HealthCheckResponse {
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
  version: string;
  services: {
    database: 'up' | 'down';
    redis: 'up' | 'down';
    meilisearch?: 'up' | 'down';
    minio?: 'up' | 'down';
  };
}

// ── WebSocket Event Types ─────────────────────────────────────
export type WsEventType =
  | 'notification:new'
  | 'message:new'
  | 'combat:result'
  | 'presence:update'
  | 'game:tick'
  | 'system:maintenance';

export interface WsEvent<T = unknown> {
  type: WsEventType;
  payload: T;
  timestamp: string;
}
