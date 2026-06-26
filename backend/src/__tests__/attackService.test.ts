import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => {
  const mockClientQuery = vi.fn();
  const mockClient      = { query: mockClientQuery };
  const mockTx          = vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(mockClient));
  return { mockClientQuery, mockClient, mockTx };
});

vi.mock("../config/database", () => ({
  pool:            { query: vi.fn() },
  withTransaction: mocks.mockTx,
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "../config/database";
import { searchTarget, attack, getAttackLog } from "../services/attackService";
import { ValidationError, NotFoundError } from "../utils/errors";

const ATTACKER = { id: 1, username: "att", level: 10, money: 5000, nerve: 10, life: 100, max_life: 100, strength: 50, speed: 40, defense: 30, dexterity: 45 };
const TARGET   = { id: 5, username: "tgt", level: 8,  money: 3000, life: 100, max_life: 100, strength: 30, speed: 25, defense: 20, dexterity: 25 };

describe("attackService", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.mockClientQuery.mockReset(); });

  describe("searchTarget", () => {
    it("returns a target in level range", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 5, username: "target1", level: 8 }], rowCount: 1 } as never);
      const target = await searchTarget(1);
      expect(target.id).toBe(5);
    });

    it("throws NotFoundError when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(searchTarget(999)).rejects.toThrow(NotFoundError);
    });

    it("throws ValidationError when no targets found", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(searchTarget(1)).rejects.toThrow(ValidationError);
    });

    it("uses level-5 to level+5 range", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 2, username: "t", level: 9 }], rowCount: 1 } as never);
      await searchTarget(1);
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("BETWEEN"),
        [1, 5, 15]
      );
    });

    it("clamps min level to 1", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 2 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 2, username: "t", level: 1 }], rowCount: 1 } as never);
      await searchTarget(1);
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("BETWEEN"),
        [1, 1, 7]
      );
    });
  });

  describe("attack", () => {
    it("throws ValidationError when attacking self", async () => {
      await expect(attack(1, 1)).rejects.toThrow(ValidationError);
    });

    it("throws NotFoundError when attacker not found", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [TARGET], rowCount: 1 });
      await expect(attack(1, 5)).rejects.toThrow(NotFoundError);
    });

    it("throws NotFoundError when target not found", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [ATTACKER], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });
      await expect(attack(1, 5)).rejects.toThrow(NotFoundError);
    });

    it("throws ValidationError for newbie protection (attacker)", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [{ ...ATTACKER, level: 3 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [TARGET], rowCount: 1 });
      await expect(attack(1, 5)).rejects.toThrow(/protected/i);
    });

    it("throws ValidationError for newbie protection (target)", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [ATTACKER], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ ...TARGET, level: 4 }], rowCount: 1 });
      await expect(attack(1, 5)).rejects.toThrow(/protected/i);
    });

    it("throws ValidationError when not enough nerve", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [{ ...ATTACKER, nerve: 2 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [TARGET], rowCount: 1 });
      await expect(attack(1, 5)).rejects.toThrow(/nerve/i);
    });

    it("executes attack and returns result", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [ATTACKER], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [TARGET], rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ money: 5000, nerve: 5, life: 90 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ username: "tgt", money: 2500, life: 80 }], rowCount: 1 });
      const result = await attack(1, 5);
      expect(["attacker_win", "target_win", "mugged", "hospitalized"]).toContain(result.result);
      expect(result.attacker).toBeDefined();
      expect(result.target).toBeDefined();
    });

    it("hospitalizes target when life drops to 0", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({ rows: [{ ...ATTACKER, strength: 999 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ ...TARGET, life: 1 }], rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })  // update target money/life
        .mockResolvedValueOnce({ rowCount: 1 })  // update attacker money/life/nerve
        .mockResolvedValueOnce({ rowCount: 1 })  // hospital_until update
        .mockResolvedValueOnce({ rowCount: 1 })  // pvp_attacks insert
        // claimHeadhunt queries (no active headhunt = empty rows)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })  // headhunts SELECT
        // notification queries (try/catch — return undefined safely)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })  // victim firebase uid
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })  // attacker username
        // final attacker/target selects
        .mockResolvedValueOnce({ rows: [{ money: 5000, nerve: 5, life: 95 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ username: "tgt", money: 2000, life: 1 }], rowCount: 1 });
      const result = await attack(1, 5);
      expect(result).toBeDefined();
    });
  });

  describe("getAttackLog", () => {
    it("returns log entries", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, result: "mugged", target_name: "tgt" }],
        rowCount: 1,
      } as never);
      const log = await getAttackLog(1);
      expect(log).toHaveLength(1);
    });

    it("returns empty array when no attacks", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      const log = await getAttackLog(1);
      expect(log).toHaveLength(0);
    });

    it("uses default limit of 20", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await getAttackLog(1);
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("LIMIT $2"),
        [1, 20]
      );
    });

    it("accepts custom limit", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await getAttackLog(1, 5);
      expect(pool.query).toHaveBeenCalledWith(
        expect.anything(),
        [1, 5]
      );
    });
  });
});
