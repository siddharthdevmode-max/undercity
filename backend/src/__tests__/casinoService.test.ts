import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../config/database", () => ({
  pool:            { query: vi.fn() },
  withTransaction: vi.fn(async (fn: unknown) => (fn as Function)({ query: vi.fn() })),
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "../config/database";
import { play } from "../services/casinoService";
import { ValidationError } from "../utils/errors";

function mockUserWithMoney(money: number) {
  vi.mocked(pool.query)
    .mockResolvedValueOnce({ rows: [{ id: 1, money }], rowCount: 1 } as never)
    .mockResolvedValueOnce({ rowCount: 1 } as never)
    .mockResolvedValueOnce({ rowCount: 1 } as never);
}

describe("casinoService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── coinflip ──────────────────────────────────────────

  describe("coinflip", () => {
    it("returns valid result", async () => {
      mockUserWithMoney(1000);
      const result = await play(1, "coinflip", 100);
      expect(["win", "lose"]).toContain(result.result);
      expect(result.game).toBe("coinflip");
      expect(result.bet).toBe(100);
    });

    it("pays 2x on win", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.1); // < 0.45 = win
      mockUserWithMoney(1000);
      const result = await play(1, "coinflip", 100);
      expect(result.payout).toBe(200);
      expect(result.result).toBe("win");
      vi.restoreAllMocks();
    });

    it("pays 0 on loss", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.9); // >= 0.45 = lose
      mockUserWithMoney(1000);
      const result = await play(1, "coinflip", 100);
      expect(result.payout).toBe(0);
      expect(result.result).toBe("lose");
      vi.restoreAllMocks();
    });
  });

  // ── roulette ──────────────────────────────────────────

  describe("roulette", () => {
    it("returns valid result", async () => {
      mockUserWithMoney(1000);
      const result = await play(1, "roulette", 100);
      expect(["win", "lose"]).toContain(result.result);
      expect(result.game).toBe("roulette");
    });

    it("bet on red branch (choice < 0.33)", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.1);
      mockUserWithMoney(1000);
      const result = await play(1, "roulette", 100);
      expect(result).toBeDefined();
      vi.restoreAllMocks();
    });

    it("bet on black branch (0.33 <= choice < 0.66)", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      mockUserWithMoney(1000);
      const result = await play(1, "roulette", 100);
      expect(result).toBeDefined();
      vi.restoreAllMocks();
    });

    it("bet on number branch (choice >= 0.66)", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.8);
      mockUserWithMoney(1000);
      const result = await play(1, "roulette", 100);
      expect(result).toBeDefined();
      vi.restoreAllMocks();
    });
  });

  // ── slots ─────────────────────────────────────────────

  describe("slots", () => {
    it("returns valid result", async () => {
      mockUserWithMoney(1000);
      const result = await play(1, "slots", 100);
      expect(result.game).toBe("slots");
      expect(["win", "lose"]).toContain(result.result);
    });

    it("jackpot when all three match", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      vi.spyOn(Math, "floor").mockReturnValue(7);
      mockUserWithMoney(1000);
      const result = await play(1, "slots", 100);
      // randInt returns 7 for all → jackpot
      expect(result.payout).toBe(5000);
      expect(result.result).toBe("win");
      vi.restoreAllMocks();
    });
  });

  // ── validation ────────────────────────────────────────

  describe("validation", () => {
    it("throws for unknown game", async () => {
      await expect(play(1, "poker", 100)).rejects.toThrow(ValidationError);
    });

    it("throws for zero bet", async () => {
      await expect(play(1, "coinflip", 0)).rejects.toThrow(ValidationError);
    });

    it("throws for negative bet", async () => {
      await expect(play(1, "coinflip", -50)).rejects.toThrow(ValidationError);
    });

    it("throws when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(play(1, "coinflip", 100)).rejects.toThrow(ValidationError);
    });

    it("throws when not enough money", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, money: 50 }], rowCount: 1,
      } as never);
      await expect(play(1, "coinflip", 100)).rejects.toThrow(/money/i);
    });
  });
});
