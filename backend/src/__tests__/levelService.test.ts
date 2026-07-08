import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@config/database", () => ({
  pool: { query: vi.fn() },
}));

vi.mock("@utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("../services/referralService", () => ({
  checkReferralMilestones: vi.fn(),
}));

import { pool } from "@config/database";
import { checkReferralMilestones } from "../services/referralService";
import {
  xpForLevel,
  calcLevel,
  calcDisplayLevel,
  calcLevelProgress,
  grantXp,
} from "../services/levelService";

describe("levelService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── xpForLevel ──────────────────────────────────────────
  describe("xpForLevel", () => {
    it("level 1 requires 250 XP", () => {
      expect(xpForLevel(1)).toBe(250);
    });

    it("level 0 or negative returns 0", () => {
      expect(xpForLevel(0)).toBe(0);
      expect(xpForLevel(-5)).toBe(0);
    });

    it("level 100 requires ~25 million XP", () => {
      const xp = xpForLevel(100);
      expect(xp).toBeGreaterThan(20_000_000);
      expect(xp).toBeLessThan(30_000_000);
    });

    it("XP increases with level", () => {
      for (let i = 2; i <= 50; i++) {
        expect(xpForLevel(i)).toBeGreaterThan(xpForLevel(i - 1));
      }
    });
  });

  // ── calcLevel ───────────────────────────────────────────
  describe("calcLevel", () => {
    it("0 XP = level 1", () => {
      expect(calcLevel(0)).toBe(1);
    });

    it("negative XP = level 1", () => {
      expect(calcLevel(-100)).toBe(1);
    });

    it("250 XP = level 1", () => {
      expect(calcLevel(250)).toBe(1);
    });

    it("high XP returns correct level", () => {
      const xp100 = xpForLevel(100);
      expect(calcLevel(xp100)).toBe(100);
    });

    it("XP beyond level 100 returns > 100", () => {
      const xp = xpForLevel(150);
      expect(calcLevel(xp)).toBeGreaterThanOrEqual(149);
    });
  });

  // ── calcDisplayLevel ────────────────────────────────────
  describe("calcDisplayLevel", () => {
    it("caps at 100", () => {
      expect(calcDisplayLevel(xpForLevel(150))).toBe(100);
    });

    it("below 100 shows real level", () => {
      expect(calcDisplayLevel(xpForLevel(50))).toBeGreaterThanOrEqual(49);
    });
  });

  // ── calcLevelProgress ───────────────────────────────────
  describe("calcLevelProgress", () => {
    it("returns 0 progress at level start", () => {
      // xpForLevel(10) is the exact start of level 10
      // so progress should be 0 or close to 0
      const info = calcLevelProgress(xpForLevel(10) + 1);
      expect(info.progress).toBeLessThanOrEqual(5);
    });

    it("returns display level capped at 100", () => {
      const info = calcLevelProgress(xpForLevel(120));
      expect(info.displayLevel).toBe(100);
      expect(info.level).toBeGreaterThanOrEqual(119);
    });
  });

  // ── grantXp ─────────────────────────────────────────────
  describe("grantXp", () => {
    it("returns early for 0 or negative XP", async () => {
      const result = await grantXp(1, 0, "crime");
      expect(result.leveledUp).toBe(false);
    });

    it("grants XP and updates DB", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ total_xp: "100", level: 1 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      const result = await grantXp(1, 50, "crime");
      expect(result.totalXp).toBe(150);
    });

    it("detects level up", async () => {
      // Give enough XP to jump from level 1 to level 2
      const xpNeeded = xpForLevel(2) + 1;
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ total_xp: "0", level: 1 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      const result = await grantXp(1, xpNeeded, "crime");
      expect(result.leveledUp).toBe(true);
      expect(result.newLevel).toBeGreaterThanOrEqual(2);
    });

    it("calls checkReferralMilestones on level up", async () => {
      const xpNeeded = xpForLevel(2) + 1;
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ total_xp: "0", level: 1 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await grantXp(1, xpNeeded, "crime");
      expect(checkReferralMilestones).toHaveBeenCalled();
    });

    it("does NOT call referral check if no level up", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ total_xp: "100", level: 1 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      await grantXp(1, 5, "gym");
      expect(checkReferralMilestones).not.toHaveBeenCalled();
    });

    it("display level caps at 100 even for high XP", async () => {
      const hugeXp = xpForLevel(150);
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ total_xp: String(hugeXp - 100), level: 100 }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);

      const result = await grantXp(1, 100, "crime");
      expect(result.displayLevel).toBe(100);
    });
  });
});
