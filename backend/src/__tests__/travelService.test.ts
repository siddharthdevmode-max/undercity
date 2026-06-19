import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../config/database", () => ({
  pool:            { query: vi.fn() },
  withTransaction: vi.fn(),
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "../config/database";
import {
  listCities,
  startFlight,
  getTravelStatus,
  returnHome,
} from "../services/travelService";
import { ValidationError } from "../utils/errors";

describe("travelService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── listCities ────────────────────────────────────────

  describe("listCities", () => {
    it("returns cities list with unlock status", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ level: 10 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [
            { id: 1, name: "London", min_level: 5,  flight_cost: 10000, flight_time: 600 },
            { id: 2, name: "Tokyo",  min_level: 15, flight_cost: 25000, flight_time: 900 },
          ],
          rowCount: 2,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      const result = await listCities(1);
      expect(result.cities).toHaveLength(2);
      const london = (result.cities as Array<{ name: string; unlocked: boolean }>)
        .find((c) => c.name === "London");
      const tokyo = (result.cities as Array<{ name: string; unlocked: boolean }>)
        .find((c) => c.name === "Tokyo");
      expect(london?.unlocked).toBe(true);
      expect(tokyo?.unlocked).toBe(false);
    });

    it("returns Undercity as currentCity when not traveling", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ level: 5 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      const result = await listCities(1);
      expect(result.currentCity).toBe("Undercity");
    });

    it("returns city name as currentCity when flight has arrived", async () => {
      const pastDate = new Date(Date.now() - 1000).toISOString();
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ level: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{ name: "Paris", arrived_at: pastDate }],
          rowCount: 1,
        } as never);

      const result = await listCities(1);
      expect(result.currentCity).toBe("Paris");
    });

    it("returns Undercity when flight not yet arrived", async () => {
      const futureDate = new Date(Date.now() + 3600_000).toISOString();
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ level: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{ name: "Paris", arrived_at: futureDate }],
          rowCount: 1,
        } as never);

      const result = await listCities(1);
      expect(result.currentCity).toBe("Undercity");
    });

    it("throws ValidationError when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(listCities(999)).rejects.toThrow(ValidationError);
    });
  });

  // ── startFlight ───────────────────────────────────────

  describe("startFlight", () => {
    it("starts a flight successfully", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, money: 50000, level: 20 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Tokyo", flight_cost: 25000, flight_time: 900, min_level: 15 }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);

      const result = await startFlight(1, 2);
      expect(result.message).toContain("Tokyo");
      expect(result.cost).toBe(25000);
      expect(result.flightTime).toBe(900);
      expect(result.arrivesAt).toBeDefined();
    });

    it("throws ValidationError when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(startFlight(1, 2)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when city not found", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, money: 50000, level: 20 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(startFlight(1, 999)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when level too low", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, money: 50000, level: 5 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Tokyo", flight_cost: 25000, flight_time: 900, min_level: 15 }],
          rowCount: 1,
        } as never);
      await expect(startFlight(1, 2)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when cannot afford flight", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, money: 1000, level: 20 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Tokyo", flight_cost: 25000, flight_time: 900, min_level: 5 }],
          rowCount: 1,
        } as never);
      await expect(startFlight(1, 2)).rejects.toThrow(/flight/i);
    });

    it("throws ValidationError when already traveling", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, money: 50000, level: 20 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Tokyo", flight_cost: 25000, flight_time: 900, min_level: 5 }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 99 }], rowCount: 1,
        } as never);
      await expect(startFlight(1, 2)).rejects.toThrow(/already traveling/i);
    });
  });

  // ── getTravelStatus ───────────────────────────────────

  describe("getTravelStatus", () => {
    it("returns not traveling when no active flight", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      const status = await getTravelStatus(1);
      expect(status.traveling).toBe(false);
      expect(status.city).toBeNull();
      expect(status.remainingSeconds).toBe(0);
    });

    it("returns traveling=true when flight not yet arrived", async () => {
      const futureDate = new Date(Date.now() + 3600_000).toISOString();
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ city: "Tokyo", arrived_at: futureDate }],
        rowCount: 1,
      } as never);
      const status = await getTravelStatus(1);
      expect(status.traveling).toBe(true);
      expect(status.city).toBe("Tokyo");
      expect(status.remainingSeconds).toBeGreaterThan(0);
    });

    it("returns traveling=false when flight has arrived", async () => {
      const pastDate = new Date(Date.now() - 1000).toISOString();
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ city: "Tokyo", arrived_at: pastDate }],
        rowCount: 1,
      } as never);
      const status = await getTravelStatus(1);
      expect(status.traveling).toBe(false);
      expect(status.remainingSeconds).toBe(0);
    });

    it("returns city name and arrivesAt", async () => {
      const futureDate = new Date(Date.now() + 3600_000).toISOString();
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ city: "London", arrived_at: futureDate }],
        rowCount: 1,
      } as never);
      const status = await getTravelStatus(1);
      expect(status.city).toBe("London");
      expect(status.arrivesAt).toBe(futureDate);
    });
  });

  // ── returnHome ────────────────────────────────────────

  describe("returnHome", () => {
    it("returns home successfully when flight has arrived", async () => {
      const pastDate = new Date(Date.now() - 1000).toISOString();
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 5, arrived_at: pastDate }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);

      const result = await returnHome(1);
      expect(result.message).toContain("returned");
    });

    it("throws ValidationError when not traveling", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(returnHome(1)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when flight not yet arrived", async () => {
      const futureDate = new Date(Date.now() + 3600_000).toISOString();
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 5, arrived_at: futureDate }],
        rowCount: 1,
      } as never);
      await expect(returnHome(1)).rejects.toThrow(/hasn't arrived/i);
    });

    it("marks travel as returned in DB", async () => {
      const pastDate = new Date(Date.now() - 1000).toISOString();
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 5, arrived_at: pastDate }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);

      await returnHome(1);
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("returned = TRUE"),
        [5]
      );
    });
  });
});
