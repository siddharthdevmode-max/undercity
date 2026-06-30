import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPing = vi.fn().mockResolvedValue("PONG");
const mockInfo = vi.fn().mockResolvedValue("redis_version:7.0.0\r\nused_memory_human:1M\r\n");
const mockRedisConnect = vi.fn().mockResolvedValue(undefined);

vi.mock("../config/index", () => ({
  config: {
    redis: {
      host: "127.0.0.1",
      port: 6379,
      password: undefined,
      tls: false,
    },
    isTest: true,
    isProduction: false,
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
    redisDown: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("ioredis", () => {
  const MockRedis = function () {
    return {
      ping: mockPing,
      info: mockInfo,
      connect: mockRedisConnect,
      on: vi.fn(),
      status: "ready",
    };
  };
  return { default: MockRedis };
});

describe("redis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("connectRedis", () => {
    it("skips connect in test mode", async () => {
      const { connectRedis } = await import("../config/redis");
      await connectRedis();
      expect(mockRedisConnect).not.toHaveBeenCalled();
    });
  });

  describe("testRedisConnection", () => {
    it("returns true on successful PONG", async () => {
      const { testRedisConnection } = await import("../config/redis");
      const result = await testRedisConnection();
      expect(result).toBe(true);
    });

    it("throws on unexpected response", async () => {
      mockPing.mockResolvedValueOnce("NOT_PONG");
      const { testRedisConnection } = await import("../config/redis");
      await expect(testRedisConnection()).rejects.toThrow("unexpected response");
    });
  });

  describe("getRedisInfo", () => {
    it("returns parsed redis info", async () => {
      const { getRedisInfo } = await import("../config/redis");
      const info = await getRedisInfo();
      expect(info).toHaveProperty("redis_version", "7.0.0");
    });

    it("returns empty object on error", async () => {
      mockInfo.mockRejectedValueOnce(new Error("connection lost"));
      const { getRedisInfo } = await import("../config/redis");
      const info = await getRedisInfo();
      expect(info).toEqual({});
    });
  });

  describe("createBullMQConnection", () => {
    it("returns a new instance", async () => {
      const { createBullMQConnection } = await import("../config/redis");
      const conn = createBullMQConnection();
      expect(conn).toBeDefined();
    });
  });
});
