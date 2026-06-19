import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock config FIRST before other imports so isTest=false paths are hit
vi.mock("../config", () => ({
  config: {
    isTest:     false,
    isDevelopment: true,
    isProduction:  false,
  },
}));

vi.mock("../config/redis", () => ({
  redis: {
    get:   vi.fn(),
    setex: vi.fn(),
    del:   vi.fn(),
  },
}));

vi.mock("../config/database", () => ({
  pool: { query: vi.fn() },
}));

vi.mock("../utils/logger", () => ({
  logger: {
    info:  vi.fn(),
    warn:  vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { redis } from "../config/redis";
import { pool  } from "../config/database";
import { logger } from "../utils/logger";
import {
  getCachedUser,
  setCachedUser,
  invalidateUserCache,
  getCachedUserWithFallback,
  buildCacheKey,
} from "../services/userCache";
import type { UserRow } from "../models/userModels";

const MOCK_USER = {
  id:           1,
  firebase_uid: "uid123",
  username:     "testuser",
  level:        5,
} as unknown as UserRow;

describe("userCache (non-test mode)", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── buildCacheKey ─────────────────────────────────────

  describe("buildCacheKey", () => {
    it("returns prefixed key", () => {
      expect(buildCacheKey("abc")).toBe("user:cache:abc");
    });

    it("handles empty string uid", () => {
      expect(buildCacheKey("")).toBe("user:cache:");
    });

    it("handles uid with special chars", () => {
      expect(buildCacheKey("uid-123_abc")).toBe("user:cache:uid-123_abc");
    });
  });

  // ── getCachedUser ─────────────────────────────────────

  describe("getCachedUser", () => {
    it("returns parsed user from Redis when found", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(JSON.stringify(MOCK_USER));
      const result = await getCachedUser("uid123");
      expect(result).toEqual(MOCK_USER);
      expect(redis.get).toHaveBeenCalledWith("user:cache:uid123");
    });

    it("returns null when not in Redis", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(null);
      const result = await getCachedUser("uid123");
      expect(result).toBeNull();
    });

    it("returns null and warns when Redis throws", async () => {
      vi.mocked(redis.get).mockRejectedValueOnce(new Error("Redis down"));
      const result = await getCachedUser("uid123");
      expect(result).toBeNull();
      expect(logger.warn).toHaveBeenCalled();
    });
  });

  // ── setCachedUser ─────────────────────────────────────

  describe("setCachedUser", () => {
    it("calls redis.setex with serialized user", async () => {
      vi.mocked(redis.setex).mockResolvedValueOnce("OK");
      await setCachedUser("uid123", MOCK_USER);
      expect(redis.setex).toHaveBeenCalledWith(
        "user:cache:uid123",
        expect.any(Number),
        JSON.stringify(MOCK_USER)
      );
    });

    it("warns but does not throw when Redis throws", async () => {
      vi.mocked(redis.setex).mockRejectedValueOnce(new Error("Redis down"));
      await expect(setCachedUser("uid123", MOCK_USER)).resolves.not.toThrow();
      expect(logger.warn).toHaveBeenCalled();
    });
  });

  // ── invalidateUserCache ───────────────────────────────

  describe("invalidateUserCache", () => {
    it("calls redis.del with correct key", async () => {
      vi.mocked(redis.del).mockResolvedValueOnce(1);
      await invalidateUserCache("uid123");
      expect(redis.del).toHaveBeenCalledWith("user:cache:uid123");
    });

    it("does not throw when Redis throws", async () => {
      vi.mocked(redis.del).mockRejectedValueOnce(new Error("Redis down"));
      await expect(invalidateUserCache("uid123")).resolves.not.toThrow();
    });
  });

  // ── getCachedUserWithFallback ─────────────────────────

  describe("getCachedUserWithFallback", () => {
    it("returns cached user when found in Redis", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(JSON.stringify(MOCK_USER));
      const result = await getCachedUserWithFallback("uid123");
      expect(result.user).toEqual(MOCK_USER);
      expect(result.cached).toBe(true);
      expect(pool.query).not.toHaveBeenCalled();
    });

    it("falls back to DB when cache miss", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(null);
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [MOCK_USER], rowCount: 1,
      } as never);
      vi.mocked(redis.setex).mockResolvedValueOnce("OK");

      const result = await getCachedUserWithFallback("uid123");
      expect(result.user).toEqual(MOCK_USER);
      expect(result.cached).toBe(false);
      expect(pool.query).toHaveBeenCalled();
    });

    it("sets cache after DB fallback", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(null);
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [MOCK_USER], rowCount: 1,
      } as never);
      vi.mocked(redis.setex).mockResolvedValueOnce("OK");

      await getCachedUserWithFallback("uid123");
      expect(redis.setex).toHaveBeenCalledWith(
        "user:cache:uid123",
        expect.any(Number),
        JSON.stringify(MOCK_USER)
      );
    });

    it("throws when user not found in DB", async () => {
      vi.mocked(redis.get).mockResolvedValueOnce(null);
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(getCachedUserWithFallback("missing")).rejects.toThrow("User not found");
    });

    it("falls back to DB when Redis throws", async () => {
      vi.mocked(redis.get).mockRejectedValueOnce(new Error("Redis down"));
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [MOCK_USER], rowCount: 1,
      } as never);
      vi.mocked(redis.setex).mockResolvedValueOnce("OK");

      const result = await getCachedUserWithFallback("uid123");
      expect(result.user).toEqual(MOCK_USER);
      expect(result.cached).toBe(false);
    });
  });
});
