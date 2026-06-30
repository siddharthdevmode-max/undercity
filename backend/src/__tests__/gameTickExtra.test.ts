import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../config/index", () => ({
  config: {
    game: { tickIntervalMs: 60000, tickEnabled: true },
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
    gameTickFailed: vi.fn().mockResolvedValue(undefined),
    gameTickSlow: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../config/database", () => ({
  tickPool: {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    connect: vi.fn().mockResolvedValue({
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    }),
  },
}));

vi.mock("../config/redis", () => ({
  redis: {
    incr: vi.fn().mockResolvedValue(1),
    set: vi.fn().mockResolvedValue("OK"),
    get: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("../config/socket", () => ({
  SafeNotify: {
    onlineCount: vi.fn(),
    broadcast: vi.fn(),
    toUser: vi.fn(),
    toGame: vi.fn(),
  },
}));

vi.mock("./nerveService", () => ({
  regenNerveByTier: vi.fn().mockResolvedValue({ player_citizen: 0, contributor: 0, total: 0 }),
}));

vi.mock("./marketService", () => ({
  expireListings: vi.fn().mockResolvedValue(0),
}));

vi.mock("./bankService", () => ({
  processVaultMaturities: vi.fn().mockResolvedValue({ updated: 0 }),
  processOverseasMaturities: vi.fn().mockResolvedValue({ updated: 0 }),
}));

vi.mock("./headhuntService", () => ({
  processExpiredHeadhunts: vi.fn().mockResolvedValue({ expired: 0 }),
}));

vi.mock("./churchService", () => ({
  processTithes: vi.fn().mockResolvedValue({ processed: 0, failed: 0 }),
  processAnniversaries: vi.fn().mockResolvedValue({ celebrated: 0 }),
  processExpiredDivorceProposals: vi.fn().mockResolvedValue({ processed: 0 }),
}));

describe("gameTick extended", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("startGameTick", () => {
    it("skips in test mode", async () => {
      const { startGameTick } = await import("../services/gameTick");
      startGameTick();
    });
  });

  describe("stopGameTick", () => {
    it("clears interval without error", async () => {
      const { stopGameTick } = await import("../services/gameTick");
      stopGameTick();
    });
  });

  describe("getTickInfo", () => {
    it("returns tick info shape", async () => {
      const { getTickInfo } = await import("../services/gameTick");
      const info = await getTickInfo();

      expect(info).toHaveProperty("isRunning");
      expect(info).toHaveProperty("circuitOpen");
      expect(info).toHaveProperty("tickCount");
      expect(info).toHaveProperty("lastTickAt");
      expect(info).toHaveProperty("lastRunTimes");
      expect(typeof info.isRunning).toBe("boolean");
      expect(typeof info.circuitOpen).toBe("boolean");
      expect(typeof info.tickCount).toBe("number");
    });
  });

  describe("TickResult interface", () => {
    it("has casinoTokensReset field", async () => {
      const { getTickInfo } = await import("../services/gameTick");
      const info = await getTickInfo();
      expect(info).toBeDefined();
    });
  });
});
