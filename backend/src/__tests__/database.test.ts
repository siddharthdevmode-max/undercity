import { describe, it, expect, vi, beforeEach } from "vitest";

const mockQuery = vi.fn();
const mockRelease = vi.fn();
const mockConnect = vi.fn();

vi.mock("../config/index", () => ({
  config: {
    databaseUrl: "postgres://localhost:5432/undercity_test",
    databaseSsl: false,
    databaseSslRejectUnauthorized: true,
    databasePool: { max: 5, min: 1, acquireMs: 5000 },
    isProduction: false,
    isTest: true,
    nodeEnv: "test",
  },
}));

vi.mock("../utils/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("../utils/alerts", () => ({
  Alerts: {
    dbPoolExhausted: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("pg", () => {
  const MockPool = function () {
    return {
      connect: mockConnect,
      query: mockQuery,
      on: vi.fn(),
      totalCount: 5,
      idleCount: 3,
      waitingCount: 0,
    };
  };
  return { Pool: MockPool };
});

describe("database", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQuery.mockReset();
    mockRelease.mockReset();
    mockConnect.mockReset();
    mockConnect.mockResolvedValue({
      query: mockQuery,
      release: mockRelease,
    });
  });

  describe("getPoolStats", () => {
    it("returns pool statistics shape", async () => {
      const { getPoolStats } = await import("../config/database");
      const stats = getPoolStats();

      expect(stats).toHaveProperty("main");
      expect(stats).toHaveProperty("tick");
      expect(stats.main).toHaveProperty("total");
      expect(stats.main).toHaveProperty("idle");
      expect(stats.main).toHaveProperty("waiting");
    });
  });

  describe("withTransaction", () => {
    it("commits on success", async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ txid: null }] })
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);

      const { withTransaction } = await import("../config/database");

      const result = await withTransaction(async (client) => {
        await client.query("SELECT 1");
        return "done";
      });

      expect(result).toBe("done");
      expect(mockQuery).toHaveBeenCalledWith("BEGIN");
      expect(mockQuery).toHaveBeenCalledWith("COMMIT");
      expect(mockRelease).toHaveBeenCalled();
    });

    it("rollbacks on error", async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ txid: null }] })
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);

      const { withTransaction } = await import("../config/database");

      await expect(
        withTransaction(async () => {
          throw new Error("query failed");
        }),
      ).rejects.toThrow("query failed");

      expect(mockQuery).toHaveBeenCalledWith("BEGIN");
      expect(mockQuery).toHaveBeenCalledWith("ROLLBACK");
      expect(mockRelease).toHaveBeenCalled();
    });

    it("releases client even on rollback failure", async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ txid: null }] })
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("rollback error"));

      const { withTransaction } = await import("../config/database");

      await expect(
        withTransaction(async () => {
          throw new Error("tx error");
        }),
      ).rejects.toThrow("tx error");

      expect(mockRelease).toHaveBeenCalled();
    });
  });

  describe("withSavepoint", () => {
    it("creates and releases savepoint on success", async () => {
      mockQuery.mockResolvedValue(undefined);

      const { withSavepoint } = await import("../config/database");
      const mockClient = { query: mockQuery, release: mockRelease } as never;

      const result = await withSavepoint(mockClient, "test_sp", async () => {
        return "saved";
      });

      expect(result).toBe("saved");
      expect(mockQuery).toHaveBeenCalledWith("SAVEPOINT test_sp");
      expect(mockQuery).toHaveBeenCalledWith("RELEASE SAVEPOINT test_sp");
    });

    it("rollbacks to savepoint on error", async () => {
      mockQuery.mockResolvedValue(undefined);

      const { withSavepoint } = await import("../config/database");
      const mockClient = { query: mockQuery, release: mockRelease } as never;

      await expect(
        withSavepoint(mockClient, "test_sp", async () => {
          throw new Error("sp error");
        }),
      ).rejects.toThrow("sp error");

      expect(mockQuery).toHaveBeenCalledWith("SAVEPOINT test_sp");
      expect(mockQuery).toHaveBeenCalledWith("ROLLBACK TO SAVEPOINT test_sp");
    });

    it("sanitizes savepoint name", async () => {
      mockQuery.mockResolvedValue(undefined);

      const { withSavepoint } = await import("../config/database");
      const mockClient = { query: mockQuery, release: mockRelease } as never;

      await withSavepoint(mockClient, "bad-name.here!", async () => "ok");

      expect(mockQuery).toHaveBeenCalledWith("SAVEPOINT bad_name_here_");
    });
  });
});
