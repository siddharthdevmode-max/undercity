import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@config/database", () => ({
  pool: { query: vi.fn() },
}));

vi.mock("@utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "@config/database";
import {
  getGeneralEvents,
  getPersonalEvents,
  createPersonalEvent,
  updatePersonalEvent,
  deletePersonalEvent,
} from "../services/calendarService";

describe("calendarService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── General calendar ──────────────────────────────────────
  describe("getGeneralEvents", () => {
    it("returns public events for a month", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, title: "Gang War", event_type: "general" }],
        rowCount: 1,
      } as never);
      const events = await getGeneralEvents("2026-07");
      expect(events).toHaveLength(1);
      expect(events[0].title).toBe("Gang War");
    });
  });

  // ── Personal calendar ─────────────────────────────────────
  describe("getPersonalEvents", () => {
    it("returns personal events for user and month", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, title: "My Note", event_type: "personal" }],
        rowCount: 1,
      } as never);
      const events = await getPersonalEvents(1, "2026-07");
      expect(events).toHaveLength(1);
    });
  });

  describe("createPersonalEvent", () => {
    it("creates a personal event", async () => {
      // count check
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ count: 0 }],
        rowCount: 1,
      } as never);
      // insert
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, title: "My Note" }],
        rowCount: 1,
      } as never);

      const event = await createPersonalEvent(1, "My Note", "", "2026-07-10");
      expect(event.title).toBe("My Note");
    });

    it("throws if title is empty", async () => {
      await expect(createPersonalEvent(1, "  ", "", "2026-07-10")).rejects.toThrow(/title/i);
    });

    it("throws if date is invalid", async () => {
      await expect(createPersonalEvent(1, "Test", "", "not-a-date")).rejects.toThrow(
        /invalid date/i,
      );
    });

    it("throws if user has 50 events already", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ count: 50 }],
        rowCount: 1,
      } as never);

      await expect(createPersonalEvent(1, "One More", "", "2026-07-10")).rejects.toThrow(
        /maximum/i,
      );
    });
  });

  describe("updatePersonalEvent", () => {
    it("updates an existing event", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, title: "Updated" }],
        rowCount: 1,
      } as never);
      const event = await updatePersonalEvent(1, 1, "Updated", "", "2026-07-15");
      expect(event.title).toBe("Updated");
    });

    it("throws if event not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(updatePersonalEvent(99, 1, "Title", "", "2026-07-15")).rejects.toThrow(
        /not found/i,
      );
    });
  });

  describe("deletePersonalEvent", () => {
    it("deletes own event", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1 }],
        rowCount: 1,
      } as never);
      await expect(deletePersonalEvent(1, 1)).resolves.toBeUndefined();
    });

    it("throws if event not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(deletePersonalEvent(99, 1)).rejects.toThrow(/not found/i);
    });
  });
});
