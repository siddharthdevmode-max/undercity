import { describe, it, expect, vi, beforeEach } from "vitest";

const mockQuery = vi.fn();
const mockConnect = vi.fn();
const mockRelease = vi.fn();

vi.mock("../config/database", () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
    connect: () => {
      mockConnect();
      return { query: mockQuery, release: mockRelease };
    },
  },
  withTransaction: vi.fn(async (fn) => {
    const client = { query: mockQuery, release: mockRelease };
    return fn(client);
  }),
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

describe("travelService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQuery.mockReset();
  });

  describe("listCities", () => {
    it("returns cities for current week", async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ level: 25, current_city: "undercity", arrived_at: null }],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 1,
              name: "London",
              flight_cost: "5000",
              flight_time: 900,
              min_level: 1,
              transport_type: "air",
              week_group: 1,
            },
          ],
        });

      const { listCities } = await import("../services/travelService");
      const result = await listCities(1);

      expect(result.cities).toBeDefined();
      expect(result.currentWeek).toBeGreaterThanOrEqual(1);
      expect(result.currentWeek).toBeLessThanOrEqual(4);
      expect(result.weekEndsAt).toBeDefined();
    });

    it("throws if user not found", async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const { listCities } = await import("../services/travelService");
      await expect(listCities(999)).rejects.toThrow("User");
    });
  });

  describe("getTravelStatus", () => {
    it("returns no ticket when none active", async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const { getTravelStatus } = await import("../services/travelService");
      const result = await getTravelStatus(1);

      expect(result.hasTicket).toBe(false);
      expect(result.status).toBeNull();
      expect(result.remainingSeconds).toBe(0);
    });

    it("returns active ticket info", async () => {
      const futureDate = new Date(Date.now() + 600_000).toISOString();
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            status: "in_transit",
            transport_mode: "economy",
            departure_at: new Date().toISOString(),
            arrived_at: futureDate,
            carry_capacity: 5,
            city_name: "London",
          },
        ],
      });

      const { getTravelStatus } = await import("../services/travelService");
      const result = await getTravelStatus(1);

      expect(result.hasTicket).toBe(true);
      expect(result.city).toBe("London");
      expect(result.remainingSeconds).toBeGreaterThan(0);
    });
  });

  describe("returnHome", () => {
    it("throws if no active ticket", async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const { returnHome } = await import("../services/travelService");
      await expect(returnHome(1)).rejects.toThrow("not traveling");
    });

    it("throws if flight not arrived yet", async () => {
      const futureDate = new Date(Date.now() + 600_000).toISOString();
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 1, arrived_at: futureDate, status: "in_transit" }],
      });

      const { returnHome } = await import("../services/travelService");
      await expect(returnHome(1)).rejects.toThrow("arrived");
    });

    it("returns home when arrived", async () => {
      const pastDate = new Date(Date.now() - 60_000).toISOString();
      mockQuery
        .mockResolvedValueOnce({ rows: [{ id: 1, arrived_at: pastDate, status: "arrived" }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const { returnHome } = await import("../services/travelService");
      const result = await returnHome(1);

      expect(result.message).toContain("returned");
    });
  });

  describe("getCurrentWeekGroup", () => {
    it("returns value between 1 and 4", async () => {
      const { getCurrentWeekGroup } = await import("../services/travelService");
      const week = getCurrentWeekGroup();
      expect(week).toBeGreaterThanOrEqual(1);
      expect(week).toBeLessThanOrEqual(4);
    });
  });

  describe("getWeekEndTime", () => {
    it("returns a future monday", async () => {
      const { getWeekEndTime } = await import("../services/travelService");
      const weekEnd = getWeekEndTime();
      expect(weekEnd.getTime()).toBeGreaterThan(Date.now());
      expect(weekEnd.getUTCDay()).toBe(1);
    });
  });

  describe("processWeeklyAutoReturn", () => {
    it("returns 0 if week not ended", async () => {
      const { processWeeklyAutoReturn } = await import("../services/travelService");
      const result = await processWeeklyAutoReturn();
      expect(result.returned).toBe(0);
    });
  });
});
