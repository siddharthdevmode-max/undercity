/**
 * Calendar Service — Undercity calendar system.
 *
 * Two calendars:
 * 1. General Calendar — server events, visible to all
 * 2. Personal Calendar — private notes + system-generated timers
 */

import { pool } from "../config/database";
import { ValidationError, NotFoundError } from "../utils/errors";

// ── Types ─────────────────────────────────────────────────────
interface CalendarEvent {
  id: number;
  title: string;
  description: string;
  event_date: string;
  event_type: string;
  is_system: boolean;
  visible_to_all: boolean;
  category: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ── General Calendar (public events) ──────────────────────────

export async function getGeneralEvents(month: string): Promise<CalendarEvent[]> {
  const r = await pool.query(
    `SELECT * FROM calendar_events
     WHERE visible_to_all = TRUE
       AND to_char(event_date, 'YYYY-MM') = $1
     ORDER BY event_date ASC`,
    [month],
  );
  return r.rows;
}

export async function createGeneralEvent(
  title: string,
  description: string,
  eventDate: string,
  category?: string,
  metadata?: Record<string, unknown>,
): Promise<CalendarEvent> {
  if (!title.trim()) throw new ValidationError("Title is required");
  const date = new Date(eventDate);
  if (isNaN(date.getTime())) throw new ValidationError("Invalid date");

  const r = await pool.query(
    `INSERT INTO calendar_events
       (user_id, title, description, event_date, event_type, is_system, visible_to_all, category, metadata)
     VALUES (0, $1, $2, $3, 'general', TRUE, TRUE, $4, $5)
     RETURNING *`,
    [title.trim(), description.trim(), eventDate, category ?? null, JSON.stringify(metadata ?? {})],
  );
  return r.rows[0];
}

// ── Personal Calendar (private) ───────────────────────────────

export async function getPersonalEvents(userId: number, month: string): Promise<CalendarEvent[]> {
  const r = await pool.query(
    `SELECT * FROM calendar_events
     WHERE user_id = $1
       AND visible_to_all = FALSE
       AND to_char(event_date, 'YYYY-MM') = $2
     ORDER BY event_date ASC`,
    [userId, month],
  );
  return r.rows;
}

export async function createPersonalEvent(
  userId: number,
  title: string,
  description: string,
  eventDate: string,
): Promise<CalendarEvent> {
  if (!title.trim()) throw new ValidationError("Title is required");
  const date = new Date(eventDate);
  if (isNaN(date.getTime())) throw new ValidationError("Invalid date");

  // Max 50 personal events per user
  const countR = await pool.query(
    `SELECT COUNT(*)::int as count FROM calendar_events
     WHERE user_id = $1 AND visible_to_all = FALSE`,
    [userId],
  );
  if ((countR.rows[0] as { count: number }).count >= 50) {
    throw new ValidationError("Maximum 50 personal events. Delete old ones first.");
  }

  const r = await pool.query(
    `INSERT INTO calendar_events
       (user_id, title, description, event_date, event_type, is_system, visible_to_all)
     VALUES ($1, $2, $3, $4, 'personal', FALSE, FALSE)
     RETURNING *`,
    [userId, title.trim(), description.trim(), eventDate],
  );
  return r.rows[0];
}

export async function updatePersonalEvent(
  eventId: number,
  userId: number,
  title: string,
  description: string,
  eventDate: string,
): Promise<CalendarEvent> {
  if (!title.trim()) throw new ValidationError("Title is required");
  const date = new Date(eventDate);
  if (isNaN(date.getTime())) throw new ValidationError("Invalid date");

  const r = await pool.query(
    `UPDATE calendar_events
     SET title = $3, description = $4, event_date = $5
     WHERE id = $1 AND user_id = $2 AND is_system = FALSE
     RETURNING *`,
    [eventId, userId, title.trim(), description.trim(), eventDate],
  );
  if (r.rows.length === 0) throw new NotFoundError("Event");
  return r.rows[0];
}

export async function deletePersonalEvent(eventId: number, userId: number): Promise<void> {
  const r = await pool.query(
    `DELETE FROM calendar_events
     WHERE id = $1 AND user_id = $2 AND is_system = FALSE
     RETURNING id`,
    [eventId, userId],
  );
  if (r.rows.length === 0) throw new NotFoundError("Event");
}

// ── System Events (auto-generated) ────────────────────────────

export async function createSystemEvent(
  userId: number,
  title: string,
  description: string,
  eventDate: string,
  category: string,
  metadata?: Record<string, unknown>,
): Promise<CalendarEvent> {
  const r = await pool.query(
    `INSERT INTO calendar_events
       (user_id, title, description, event_date, event_type, is_system, visible_to_all, category, metadata)
     VALUES ($1, $2, $3, $4, 'system', TRUE, FALSE, $5, $6)
     RETURNING *`,
    [userId, title, description, eventDate, category, JSON.stringify(metadata ?? {})],
  );
  return r.rows[0];
}

export async function clearExpiredSystemEvents(): Promise<number> {
  const r = await pool.query(
    `DELETE FROM calendar_events
     WHERE is_system = TRUE AND event_date < NOW() - INTERVAL '7 days'
     RETURNING id`,
  );
  return r.rowCount ?? 0;
}
