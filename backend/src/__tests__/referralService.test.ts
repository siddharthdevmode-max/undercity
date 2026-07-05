import { describe, it, expect, vi, beforeEach } from "vitest";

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
import {
  generateReferralCode,
  applyReferralCode,
  getReferralStats,
  checkReferralMilestones,
} from "../services/referralService";

describe("referralService", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── generateReferralCode ──────────────────────────────────
  describe("generateReferralCode", () => {
    it("returns code from users table", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ referral_code: "ABC12345" }],
        rowCount: 1,
      } as never);
      const code = await generateReferralCode(1);
      expect(code).toBe("ABC12345");
    });

    it("returns ERROR if user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [],
        rowCount: 0,
      } as never);
      const code = await generateReferralCode(999);
      expect(code).toBe("ERROR");
    });
  });

  // ── applyReferralCode ─────────────────────────────────────
  describe("applyReferralCode", () => {
    it("applies valid code and records referral", async () => {
      const mockClient = { query: vi.fn() };

      // find referrer
      mockClient.query.mockResolvedValueOnce({
        rows: [{ id: 1, username: "Referrer" }],
        rowCount: 1,
      });
      // check not already referred
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      // insert referral
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      const result = await applyReferralCode(2, "ABC12345");
      expect(result.applied).toBe(true);
      expect(result.message).toContain("Referrer");
    });

    it("throws if code is too short", async () => {
      await expect(applyReferralCode(1, "AB")).rejects.toThrow(/invalid/i);
    });

    it("throws if user refers themselves", async () => {
      const mockClient = { query: vi.fn() };
      mockClient.query.mockResolvedValueOnce({
        rows: [{ id: 1, username: "Self" }],
        rowCount: 1,
      });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(applyReferralCode(1, "MYCODE")).rejects.toThrow(/yourself/i);
    });

    it("throws if already referred", async () => {
      const mockClient = { query: vi.fn() };
      mockClient.query.mockResolvedValueOnce({
        rows: [{ id: 99, username: "Someone" }],
        rowCount: 1,
      });
      mockClient.query.mockResolvedValueOnce({
        rows: [{ id: 5 }],
        rowCount: 1,
      });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(applyReferralCode(2, "CODE1234")).rejects.toThrow(/already/i);
    });

    it("throws if referrer not found", async () => {
      const mockClient = { query: vi.fn() };
      mockClient.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      vi.mocked(withTransaction).mockImplementationOnce(
        async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient),
      );

      await expect(applyReferralCode(2, "BADCODE1")).rejects.toThrow(/invalid/i);
    });
  });

  // ── checkReferralMilestones ───────────────────────────────
  describe("checkReferralMilestones", () => {
    it("does nothing if player has no referral", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(checkReferralMilestones(1, 20)).resolves.toBeUndefined();
    });

    it("does not crash if DB fails", async () => {
      vi.mocked(pool.query).mockRejectedValueOnce(new Error("DB dead"));
      await expect(checkReferralMilestones(1, 20)).resolves.toBeUndefined();
    });
  });

  // ── getReferralStats ──────────────────────────────────────
  describe("getReferralStats", () => {
    it("returns stats with referral code", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ referral_code: "ABC12345" }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{ total: 0, citizen_days: 0, contributor_days: 0 }],
          rowCount: 1,
        } as never);

      const stats = await getReferralStats(1);
      expect(stats.referralCode).toBe("ABC12345");
      expect(stats.totalReferrals).toBe(0);
    });

    it("returns null code if user has none", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{ total: 0, citizen_days: 0, contributor_days: 0 }],
          rowCount: 1,
        } as never);

      const stats = await getReferralStats(1);
      expect(stats.referralCode).toBeNull();
    });
  });
});
