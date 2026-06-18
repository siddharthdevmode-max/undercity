import { describe, it, expect, vi, beforeEach } from "vitest";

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
import { listProperties, buyProperty, collectIncome } from "../services/propertyService";
import { ValidationError, NotFoundError } from "../utils/errors";

describe("propertyService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockClientQuery.mockReset();
  });

  // ── listProperties ───────────────────────────────────────

  describe("listProperties", () => {
    it("returns properties with ownership and affordability info", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 10, money: 50000 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [
            { id: 1, name: "Shack",   price: 10000,  daily_income: 100,  min_level: 1,  is_active: true },
            { id: 3, name: "Mansion", price: 100000, daily_income: 1000, min_level: 10, is_active: true },
          ],
          rowCount: 2,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ property_id: 1 }, { property_id: 3 }], rowCount: 2,
        } as never);

      const result = await listProperties(1);
      expect(result.properties).toHaveLength(2);
      expect(result.owned).toContain(1);
      expect(result.owned).toContain(3);
    });

    it("throws NotFoundError when user does not exist", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(listProperties(99)).rejects.toThrow(NotFoundError);
    });

    it("marks property as owned correctly", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 5, money: 20000 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 10, name: "Loft", price: 15000, min_level: 1 }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ property_id: 10 }], rowCount: 1,
        } as never);

      const result = await listProperties(1);
      const loft = (result.properties as Array<{ id: number; owned: boolean }>)
        .find((p) => p.id === 10);
      expect(loft?.owned).toBe(true);
    });
  });

  // ── buyProperty ──────────────────────────────────────────

  describe("buyProperty", () => {
    it("buys property when affordable and qualified", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 10, money: 50000 }], rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Condo", price: 25000, daily_income: 300, min_level: 5 }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const result = await buyProperty(1, 2);
      expect(result.message).toContain("Condo");
      expect(result.money).toBe(25000);
    });

    it("throws ValidationError when level too low", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 2, money: 50000 }], rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Mansion", price: 10000, min_level: 10 }],
          rowCount: 1,
        });

      await expect(buyProperty(1, 2)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when cannot afford", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 10, money: 100 }], rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Condo", price: 25000, min_level: 5 }],
          rowCount: 1,
        });

      await expect(buyProperty(1, 2)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when already owned", async () => {
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ id: 1, level: 10, money: 50000 }], rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "Condo", price: 25000, min_level: 5 }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ id: 99 }], rowCount: 1,
        });

      await expect(buyProperty(1, 2)).rejects.toThrow(ValidationError);
    });
  });

  // ── collectIncome ────────────────────────────────────────

  describe("collectIncome", () => {
    it("collects from owned properties and returns total", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [
            { id: 1, name: "Shack", daily_income: 100 },
            { id: 2, name: "Condo", daily_income: 300 },
          ],
          rowCount: 2,
        } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never)
        .mockResolvedValueOnce({
          rows: [{ money: 50400 }], rowCount: 1,
        } as never)
        // 4th call: last_collected_at update (setImmediate / fire-and-forget)
        .mockResolvedValueOnce({ rowCount: 2 } as never);

      const result = await collectIncome(1);
      expect(result.totalIncome).toBe(400);
      expect(result.money).toBe(50400);
      expect(result.message).toContain("400");
    });

    it("throws ValidationError when no eligible properties", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(collectIncome(1)).rejects.toThrow(ValidationError);
    });
  });
});
