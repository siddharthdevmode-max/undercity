import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ─────────────────────────────────────────────────────
vi.mock("@config/database", () => ({
  pool: { query: vi.fn() },
  withTransaction: vi.fn(
    async (fn: (client: { query: ReturnType<typeof vi.fn> }) => Promise<unknown>) =>
      fn({ query: vi.fn() }),
  ),
}));

vi.mock("@utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool, withTransaction } from "@config/database";
import { getStats, train, getAvailableGyms, getSubscribedGyms } from "../services/gymService";

describe("gymService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── getStats ────────────────────────────────────────────────
  describe("getStats", () => {
    it("returns user stats with energy", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [
          { strength: 10n, speed: 5n, defense: 8n, dexterity: 3n, energy: 50, max_energy: 100 },
        ],
        rowCount: 1,
      } as never);
      const stats = await getStats(1);
      expect(stats.energy).toBe(50);
    });

    it("throws if user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(getStats(999)).rejects.toThrow();
    });
  });

  // ── getAvailableGyms ────────────────────────────────────────
  describe("getAvailableGyms", () => {
    it("returns list of gyms", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, name: "Bronze Gym 1", tier: 1, tier_name: "Bronze", subscribed: false }],
        rowCount: 1,
      } as never);
      const gyms = await getAvailableGyms(1);
      expect(gyms).toHaveLength(1);
      expect(gyms[0].tier_name).toBe("Bronze");
    });
  });

  // ── getSubscribedGyms ───────────────────────────────────────
  describe("getSubscribedGyms", () => {
    it("returns active subscriptions", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, name: "Silver Gym 3", tier: 2, tier_name: "Silver", active: true }],
        rowCount: 1,
      } as never);
      const subs = await getSubscribedGyms(1);
      expect(subs).toHaveLength(1);
      expect(subs[0].active).toBe(true);
    });
  });

  // ── train ───────────────────────────────────────────────────
  describe("train", () => {
    it("increases stat and decreases energy on success", async () => {
      const mockClient = { query: vi.fn() };

      // subscription + gym query
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            tier: 2,
            tier_name: "Silver",
            name: "Silver Gym 1",
            energy_per_train: 10,
            gain_multiplier: "3.000",
            special_stat: null,
            is_abroad: false,
          },
        ],
        rowCount: 1,
      });

      // user stats query
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            energy: 50,
            strength: 100n,
            speed: 50n,
            defense: 80n,
            dexterity: 30n,
          },
        ],
        rowCount: 1,
      });

      // UPDATE users
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });
      // UPDATE gym_subscriptions
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      const result = await train(1, 1, "strength");
      expect(result.stat).toBe("strength");
      expect(result.gained).toBeGreaterThanOrEqual(1);
      expect(result.tier).toBe("Silver");
    });

    it("throws if not enough energy", async () => {
      const mockClient = { query: vi.fn() };

      // subscription query
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            tier: 1,
            tier_name: "Bronze",
            name: "Bronze Gym 1",
            energy_per_train: 10,
            gain_multiplier: "1.000",
            special_stat: null,
            is_abroad: false,
          },
        ],
        rowCount: 1,
      });

      // user with low energy
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            energy: 3,
            strength: 10n,
            speed: 5n,
            defense: 8n,
            dexterity: 3n,
          },
        ],
        rowCount: 1,
      });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(train(1, 1, "strength")).rejects.toThrow(/energy/i);
    });

    it("throws if not subscribed to gym", async () => {
      const mockClient = { query: vi.fn() };

      // no subscription found
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(train(1, 99, "strength")).rejects.toThrow(/not subscribed/i);
    });

    it("throws for invalid stat", async () => {
      await expect(train(1, 1, "luck")).rejects.toThrow(/invalid stat/i);
    });

    it("throws if special gym and wrong stat", async () => {
      const mockClient = { query: vi.fn() };

      // special strength-only gym
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            tier: 5,
            tier_name: "Special",
            name: "Strength Sanctum",
            energy_per_train: 50,
            gain_multiplier: "60.000",
            special_stat: "strength",
            is_abroad: false,
          },
        ],
        rowCount: 1,
      });

      // user
      mockClient.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            energy: 200,
            strength: 100_000_000n,
            speed: 50_000_000n,
            defense: 80_000_000n,
            dexterity: 30_000_000n,
          },
        ],
        rowCount: 1,
      });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(train(1, 1, "speed")).rejects.toThrow(/only trains strength/i);
    });
  });
});
