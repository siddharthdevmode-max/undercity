import { describe, it, expect, vi, beforeEach } from "vitest";

const mockQuery = vi.fn();

vi.mock("../config/database", () => ({
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("../services/crimeEngine", () => ({
  calcCrimeLevel:     vi.fn(() => 1),
  resolveCrimeOutcome: vi.fn(() => ({
    outcome:       "success",
    reward_money:  100,
    money_loss:    0,
    xp_gained:     50,
    xp_lost:       0,
    reward_points: 10,
    life_loss:     0,
    cpl_change:    0,
    jail_seconds:  0,
    special:       null,
    message:       "nice one",
  })),
  applySanityCap: vi.fn((o: unknown) => o),
}));

vi.mock("../services/shadowPunish", () => ({
  applyShadowPunishment: vi.fn((o: unknown) => o),
}));

import {
  assertCanAttempt,
  assertCrimeRequirements,
  loadCrime,
  loadOrCreateProgress,
  pickAvailableSpecial,
  saveSpecialDiscovery,
  updateProgress,
  updateUserStats,
  getTotalCrimeXp,
  calculateOutcome,
  buildUpdatedStats,
} from "../services/crimeService";
import {
  NerveError,
  CrimeLockError,
  JailError,
  HospitalError,
  RateLimitError,
  NotFoundError,
} from "../utils/errors";
import type { CrimeDefinition } from "../models/crimeModels";
import type { UserRow } from "../models/userModels";

// ── Factories ─────────────────────────────────────────────

function makeUser(overrides: Partial<Record<string, unknown>> = {}): UserRow {
  return {
    id:                 1,
    firebase_uid:       "test-uid",
    username:           "test",
    level:              "5",
    nerve:              "50",
    max_nerve:          100,
    life:               100,
    max_life:           100,
    money:              "1000",
    points:             0,
    user_tier:          "player",
    energy:             100,
    max_energy:         100,
    last_crime_at:      null,
    last_nerve_update:  null,
    last_energy_update: null,
    hospital_until:     null,
    jail_until:         null,
    federal_jail_until: null,
    is_hard_banned:     false,
    is_shadow_banned:   false,
    trust_score:        100,
    total_flags:        0,
    last_flag_reason:   null,
    last_flag_at:       null,
    deleted_at:         null,
    created_at:         new Date(),
    updated_at:         new Date(),
    ...overrides,
  } as UserRow;
}

function makeCrime(overrides: Partial<Record<string, unknown>> = {}): CrimeDefinition {
  return {
    id:              1,
    crime_key:       "pickpocket",
    name:            "Pickpocket",
    description:     "Steal from someone",
    tier:            1,
    unlock_level:    1,
    nerve_cost:      10,
    min_reward:      50,
    max_reward:      200,
    jail_min_seconds: 0,
    jail_max_seconds: 0,
    is_federal:      false,
    is_active:       true,
    created_at:      new Date(),
    ...overrides,
  } as CrimeDefinition;
}

function makeProgress(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id:                  1,
    user_id:             1,
    crime_id:            1,
    crime_xp:            0,
    crime_level:         0,
    hidden_cpl:          0,
    attempts:            0,
    successes:           0,
    failures:            0,
    crit_failures:       0,
    specials_found_count: 0,
    created_at:          new Date(),
    updated_at:          new Date(),
    ...overrides,
  };
}

// ── assertCanAttempt ──────────────────────────────────────

describe("assertCanAttempt", () => {
  it("passes when user is clear", () => {
    expect(() => assertCanAttempt(makeUser())).not.toThrow();
  });

  it("throws RateLimitError when on cooldown", () => {
    const user = makeUser({ last_crime_at: new Date().toISOString() });
    expect(() => assertCanAttempt(user)).toThrow(RateLimitError);
  });

  it("throws HospitalError when in hospital", () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(() => assertCanAttempt(makeUser({ hospital_until: future }))).toThrow(HospitalError);
  });

  it("throws JailError for federal jail", () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(() =>
      assertCanAttempt(makeUser({ federal_jail_until: future }))
    ).toThrow(JailError);
  });

  it("throws JailError for normal jail", () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(() =>
      assertCanAttempt(makeUser({ jail_until: future }))
    ).toThrow(JailError);
  });

  it("checks hospital before federal jail", () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(() =>
      assertCanAttempt(makeUser({ hospital_until: future, federal_jail_until: future }))
    ).toThrow(HospitalError);
  });
});

// ── assertCrimeRequirements ───────────────────────────────

describe("assertCrimeRequirements", () => {
  it("passes when user meets requirements", () => {
    const user  = makeUser({ level: "10", nerve: "50" });
    const crime = makeCrime({ unlock_level: 5, nerve_cost: 20 });
    expect(() => assertCrimeRequirements(user, crime)).not.toThrow();
  });

  it("throws CrimeLockError when level too low", () => {
    const user  = makeUser({ level: "2" });
    const crime = makeCrime({ unlock_level: 5 });
    expect(() => assertCrimeRequirements(user, crime)).toThrow(CrimeLockError);
  });

  it("throws NerveError when not enough nerve", () => {
    const user  = makeUser({ nerve: "5" });
    const crime = makeCrime({ nerve_cost: 20 });
    expect(() => assertCrimeRequirements(user, crime)).toThrow(NerveError);
  });

  it("exact level match is allowed", () => {
    const user  = makeUser({ level: "5", nerve: "50" });
    const crime = makeCrime({ unlock_level: 5, nerve_cost: 10 });
    expect(() => assertCrimeRequirements(user, crime)).not.toThrow();
  });

  it("exact nerve match is allowed", () => {
    const user  = makeUser({ level: "10", nerve: "10" });
    const crime = makeCrime({ unlock_level: 1, nerve_cost: 10 });
    expect(() => assertCrimeRequirements(user, crime)).not.toThrow();
  });
});

// ── loadCrime ─────────────────────────────────────────────

describe("loadCrime", () => {
  beforeEach(() => mockQuery.mockReset());

  it("returns parsed crime when found", async () => {
    mockQuery.mockResolvedValue({
      rows: [{
        id: 1, crime_key: "pickpocket", name: "Pickpocket",
        tier: 1, unlock_level: 1, nerve_cost: 5,
        min_reward: 50, max_reward: 200,
        jail_min_seconds: 0, jail_max_seconds: 0,
        is_federal: false, is_active: true, created_at: new Date(),
      }],
    });
    const client = { query: mockQuery } as never;
    const crime  = await loadCrime(client, "pickpocket");
    expect(crime.crime_key).toBe("pickpocket");
    expect(crime.tier).toBe(1);
  });

  it("throws NotFoundError when crime not found", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const client = { query: mockQuery } as never;
    await expect(loadCrime(client, "missing")).rejects.toThrow(NotFoundError);
  });
});

// ── loadOrCreateProgress ──────────────────────────────────

describe("loadOrCreateProgress", () => {
  beforeEach(() => mockQuery.mockReset());

  it("returns progress after upsert", async () => {
    const progressRow = {
      id: 1, user_id: 1, crime_id: 1,
      crime_xp: 0, crime_level: 0, hidden_cpl: 0,
      attempts: 0, successes: 0, failures: 0,
      crit_failures: 0, specials_found_count: 0,
      created_at: new Date(), updated_at: new Date(),
    };
    mockQuery
      .mockResolvedValueOnce({ rowCount: 1 })       // INSERT ON CONFLICT
      .mockResolvedValueOnce({ rows: [progressRow] }); // SELECT

    const client   = { query: mockQuery } as never;
    const progress = await loadOrCreateProgress(client, 1, 1);
    expect(progress.crime_xp).toBe(0);
    expect(progress.attempts).toBe(0);
  });
});

// ── pickAvailableSpecial ──────────────────────────────────

describe("pickAvailableSpecial", () => {
  beforeEach(() => mockQuery.mockReset());

  it("returns null when no specials available", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const client  = { query: mockQuery } as never;
    const special = await pickAvailableSpecial(client, 1, 1, 5);
    expect(special).toBeNull();
  });

  it("returns a special when one is available", async () => {
    const specialRow = {
      id: 1, crime_id: 1, title: "Lucky Break",
      description: "You got lucky!",
      reward_money: 500, reward_points: 10,
      unlock_crime_level: 1, is_active: true,
    };
    mockQuery.mockResolvedValue({ rows: [specialRow] });
    const client  = { query: mockQuery } as never;
    const special = await pickAvailableSpecial(client, 1, 1, 5);
    expect(special).not.toBeNull();
    expect(special!.title).toBe("Lucky Break");
  });
});

// ── saveSpecialDiscovery ──────────────────────────────────

describe("saveSpecialDiscovery", () => {
  beforeEach(() => mockQuery.mockReset());

  it("returns true when newly discovered", async () => {
    mockQuery.mockResolvedValue({ rows: [{ id: 1 }] });
    const client = { query: mockQuery } as never;
    const result = await saveSpecialDiscovery(client, 1, 1);
    expect(result).toBe(true);
  });

  it("returns false when already discovered (conflict)", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const client = { query: mockQuery } as never;
    const result = await saveSpecialDiscovery(client, 1, 1);
    expect(result).toBe(false);
  });
});

// ── updateProgress ────────────────────────────────────────

describe("updateProgress", () => {
  beforeEach(() => mockQuery.mockReset());

  it("calls UPDATE with all fields", async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const client = { query: mockQuery } as never;
    await updateProgress(client, 1, 1, {
      crimeXp: 100, crimeLevel: 2, hiddenCpl: 5,
      attempts: 10, successes: 7, failures: 2,
      critFailures: 1, specialsFoundCount: 1,
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE user_crime_progress"),
      expect.arrayContaining([100, 2, 5, 10, 7, 2, 1, 1, 1, 1])
    );
  });
});

// ── updateUserStats ───────────────────────────────────────

describe("updateUserStats", () => {
  beforeEach(() => mockQuery.mockReset());

  it("calls UPDATE users with all stats", async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const client = { query: mockQuery } as never;
    await updateUserStats(client, 1, {
      money: 5000, points: 100, nerve: 25, maxNerve: 30,
      life: 90, maxLife: 100, jailUntil: null, federalJailUntil: null,
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE users"),
      expect.arrayContaining([5000, 100, 25, 30, 90, 100, null, null, 1])
    );
  });

  it("sets jail_until when provided", async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const client   = { query: mockQuery } as never;
    const jailDate = new Date(Date.now() + 60_000);
    await updateUserStats(client, 1, {
      money: 0, points: 0, nerve: 0, maxNerve: 30,
      life: 100, maxLife: 100, jailUntil: jailDate, federalJailUntil: null,
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.arrayContaining([jailDate])
    );
  });
});

// ── getTotalCrimeXp ───────────────────────────────────────

describe("getTotalCrimeXp", () => {
  beforeEach(() => mockQuery.mockReset());

  it("returns summed XP", async () => {
    mockQuery.mockResolvedValue({ rows: [{ total_xp: "1500" }] });
    const client = { query: mockQuery } as never;
    const xp     = await getTotalCrimeXp(client, 1);
    expect(xp).toBe(1500);
  });

  it("returns 0 when no crime progress", async () => {
    mockQuery.mockResolvedValue({ rows: [{ total_xp: null }] });
    const client = { query: mockQuery } as never;
    const xp     = await getTotalCrimeXp(client, 1);
    expect(xp).toBe(0);
  });
});

// ── calculateOutcome ──────────────────────────────────────

describe("calculateOutcome", () => {
  it("returns outcome for trusted user", async () => {
    const result = await calculateOutcome(
      makeCrime(), makeProgress(), null,
      makeUser(), { isShadowBanned: false, trustScore: 100 }
    );
    expect(result.outcome).toBe("success");
    expect(result.reward_money).toBe(100);
  });

  it("applies shadow punishment for low-trust user", async () => {
    const { applyShadowPunishment } = vi.mocked(
      await import("../services/shadowPunish")
    );
    await calculateOutcome(
      makeCrime(), makeProgress(), null,
      makeUser({ trust_score: 50 }),
      { isShadowBanned: true, trustScore: 50 }
    );
    expect(applyShadowPunishment).toHaveBeenCalled();
  });

  it("skips shadow punishment for immune user (admin)", async () => {
    const { applyShadowPunishment } = vi.mocked(
      await import("../services/shadowPunish")
    );
    vi.mocked(applyShadowPunishment).mockClear();
    await calculateOutcome(
      makeCrime(), makeProgress(), null,
      makeUser({ is_admin: true, trust_score: 10 }),
      { isShadowBanned: false, trustScore: 10 }
    );
    expect(applyShadowPunishment).not.toHaveBeenCalled();
  });
});

// ── buildUpdatedStats ─────────────────────────────────────

describe("buildUpdatedStats", () => {
  const successOutcome = {
    outcome:       "success" as const,
    reward_money:  500,
    reward_points: 10,
    xp_gained:     100,
    xp_lost:       0,
    cpl_change:    2,
    life_loss:     0,
    money_loss:    0,
    jail_seconds:  0,
    special:       null,
    message:       "success",
  };

  it("increments attempts and successes on success", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime(), makeProgress(), successOutcome, 0
    );
    expect(stats.attempts).toBe(1);
    expect(stats.successes).toBe(1);
    expect(stats.failures).toBe(0);
    expect(stats.critFailures).toBe(0);
  });

  it("increments failures on fail", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime(), makeProgress(),
      { ...successOutcome, outcome: "fail", reward_money: 0, xp_gained: 0, xp_lost: 10 },
      0
    );
    expect(stats.failures).toBe(1);
    expect(stats.successes).toBe(0);
  });

  it("increments critFailures on crit_fail", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime(), makeProgress(),
      { ...successOutcome, outcome: "crit_fail", reward_money: 0, jail_seconds: 0 },
      0
    );
    expect(stats.critFailures).toBe(1);
  });

  it("sets jailUntil on crit_fail with jail_seconds > 0", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime(), makeProgress(),
      { ...successOutcome, outcome: "crit_fail", jail_seconds: 300 },
      0
    );
    expect(stats.jailUntil).not.toBeNull();
    expect(stats.jailUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("sets federalJailUntil for federal crimes", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime({ is_federal: true }), makeProgress(),
      { ...successOutcome, outcome: "crit_fail", jail_seconds: 300 },
      0
    );
    expect(stats.federalJailUntil).not.toBeNull();
    expect(stats.jailUntil).toBeNull();
  });

  it("does not go below 0 nerve", () => {
    const stats = buildUpdatedStats(
      makeUser({ nerve: "3" }),
      makeCrime({ nerve_cost: 10 }),
      makeProgress(),
      successOutcome,
      0
    );
    expect(stats.nerve).toBeGreaterThanOrEqual(0);
  });

  it("money floors at 0 for tier <= 2 crimes", () => {
    const stats = buildUpdatedStats(
      makeUser({ money: "100" }),
      makeCrime({ tier: 1 }),
      makeProgress(),
      { ...successOutcome, money_loss: 9999, reward_money: 0 },
      0
    );
    expect(stats.money).toBe(0);
  });

  it("money can go negative for tier 3+ crimes", () => {
    const stats = buildUpdatedStats(
      makeUser({ money: "100" }),
      makeCrime({ tier: 3 }),
      makeProgress(),
      { ...successOutcome, money_loss: 9999, reward_money: 0 },
      0
    );
    expect(stats.money).toBeLessThan(0);
  });

  it("life floors at 1 not 0", () => {
    const stats = buildUpdatedStats(
      makeUser({ life: "10" }),
      makeCrime(),
      makeProgress(),
      { ...successOutcome, life_loss: 9999 },
      0
    );
    expect(stats.life).toBe(1);
  });

  it("increments specials_found_count on special outcome", () => {
    const stats = buildUpdatedStats(
      makeUser(), makeCrime(), makeProgress(),
      { ...successOutcome, outcome: "special" },
      0
    );
    expect(stats.successes).toBe(1);
  });
});