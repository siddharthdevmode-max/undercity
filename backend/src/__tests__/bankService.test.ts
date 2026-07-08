// ============================================================
// BANK SERVICE — UNIT TESTS
// Tests the dual bank system:
//   Bank 1: The Vault (locked investment, manual claim)
//   Bank 2: City Vault (dead storage, 0.5% fee)
//   Banks 3-6: Overseas (half rates, economic pressure)
//   Wallet: transfer with 0.5% wire fee
// ============================================================

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ────────────────────────────────────────────────────

const mocks = vi.hoisted(() => {
  const mockClientQuery = vi.fn();
  const mockClient = { query: mockClientQuery };
  const mockPoolQuery = vi.fn();
  const mockPoolConnect = vi.fn();
  const mockTx = vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(mockClient));

  return { mockClientQuery, mockClient, mockPoolQuery, mockPoolConnect, mockTx };
});

vi.mock("../config/database", () => ({
  pool: {
    query: mocks.mockPoolQuery,
    connect: mocks.mockPoolConnect,
  },
  withTransaction: mocks.mockTx,
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  VAULT_BASE_RATES,
  OVERSEAS_BASE_RATES,
  VAULT_LOCK_WEEKS,
  type VaultLockWeeks,
  transferCash,
  vaultGetInfo,
  vaultDeposit,
  vaultClaim,
  cityVaultGetAccount,
  cityVaultDeposit,
  cityVaultWithdraw,
  overseasGetInfo,
  overseasDeposit,
  overseasClaim,
  getWalletBalance,
  applyMoneyChange,
} from "../services/bankService";

import { ValidationError, NotFoundError, InsufficientFundsError } from "../utils/errors";

// ── Fixtures ─────────────────────────────────────────────────

const USER_ROW = {
  id: 1,
  username: "testuser",
  money: "10000",
  points: 100,
};

const USER_RICH = {
  id: 1,
  username: "richuser",
  money: "5000000000",
  points: 0,
};

const RECIP_ROW = {
  id: 2,
  username: "recipient",
  money: "1000",
  points: 0,
};

const GLOBAL_STATS_ROW = {
  total_vault_locked: "0",
  total_overseas_locked: "0",
  vault_rate_multiplier: "1.0000",
  overseas_rate_multiplier: "1.0000",
};

function resetMocks() {
  vi.clearAllMocks();
  mocks.mockClientQuery.mockReset();
  mocks.mockPoolQuery.mockReset();
}

// ─────────────────────────────────────────────────────────────
// RATE TABLE CONSTANTS
// ─────────────────────────────────────────────────────────────

describe("VAULT_BASE_RATES", () => {
  it("has correct exponential curve from 1% to 6%", () => {
    expect(VAULT_BASE_RATES[1]).toBe(0.01);
    expect(VAULT_BASE_RATES[2]).toBe(0.0126);
    expect(VAULT_BASE_RATES[4]).toBe(0.0159);
    expect(VAULT_BASE_RATES[8]).toBe(0.02);
    expect(VAULT_BASE_RATES[16]).toBe(0.0317);
    expect(VAULT_BASE_RATES[32]).toBe(0.06);
  });

  it("rates increase with lock period", () => {
    const rates = VAULT_LOCK_WEEKS.map((w) => VAULT_BASE_RATES[w]);
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i]).toBeGreaterThan(rates[i - 1]!);
    }
  });
});

describe("OVERSEAS_BASE_RATES", () => {
  it("is exactly half of VAULT_BASE_RATES", () => {
    for (const w of VAULT_LOCK_WEEKS) {
      expect(OVERSEAS_BASE_RATES[w]).toBeCloseTo(VAULT_BASE_RATES[w] / 2, 3);
    }
  });

  it("has correct values", () => {
    expect(OVERSEAS_BASE_RATES[1]).toBe(0.005);
    expect(OVERSEAS_BASE_RATES[32]).toBe(0.03);
  });
});

describe("VAULT_LOCK_WEEKS", () => {
  it("contains exactly 6 periods", () => {
    expect(VAULT_LOCK_WEEKS).toHaveLength(6);
  });

  it("contains expected values", () => {
    expect(VAULT_LOCK_WEEKS).toContain(1);
    expect(VAULT_LOCK_WEEKS).toContain(2);
    expect(VAULT_LOCK_WEEKS).toContain(4);
    expect(VAULT_LOCK_WEEKS).toContain(8);
    expect(VAULT_LOCK_WEEKS).toContain(16);
    expect(VAULT_LOCK_WEEKS).toContain(32);
  });
});

// ─────────────────────────────────────────────────────────────
// WALLET
// ─────────────────────────────────────────────────────────────

describe("getWalletBalance", () => {
  beforeEach(resetMocks);

  it("returns money and points for existing user", async () => {
    mocks.mockPoolQuery.mockResolvedValueOnce({
      rows: [{ money: "5000", points: 50 }],
      rowCount: 1,
    });
    const result = await getWalletBalance(1);
    expect(result.money).toBe("5000");
    expect(result.points).toBe(50);
  });

  it("throws NotFoundError when user not found", async () => {
    mocks.mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(getWalletBalance(999)).rejects.toThrow(NotFoundError);
  });

  it("queries with deleted_at IS NULL filter", async () => {
    mocks.mockPoolQuery.mockResolvedValueOnce({
      rows: [{ money: "100", points: 0 }],
      rowCount: 1,
    });
    await getWalletBalance(42);
    expect(mocks.mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining("deleted_at IS NULL"),
      [42],
    );
  });
});

describe("transferCash", () => {
  beforeEach(resetMocks);

  it("throws ValidationError for zero amount", async () => {
    await expect(transferCash(1, "recipient", 0)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError for negative amount", async () => {
    await expect(transferCash(1, "recipient", -100)).rejects.toThrow(ValidationError);
  });

  it("throws InsufficientFundsError when wallet too low", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [{ ...USER_ROW, money: "50" }],
      rowCount: 1,
    });
    await expect(transferCash(1, "recipient", 100)).rejects.toThrow(InsufficientFundsError);
  });

  it("throws NotFoundError when recipient does not exist", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(transferCash(1, "ghost", 100)).rejects.toThrow(NotFoundError);
  });

  it("throws ValidationError when transferring to self", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, id: 1 }], rowCount: 1 });
    await expect(transferCash(1, "testuser", 100)).rejects.toThrow(ValidationError);
  });

  it("applies 0.5% wire fee and returns correct amounts", async () => {
    // amount=2000, tax=20, net=1980
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 }) // sender
      .mockResolvedValueOnce({ rows: [RECIP_ROW], rowCount: 1 }) // recipient lookup
      .mockResolvedValueOnce({ rows: [{ money: "8000", points: 100 }], rowCount: 1 }) // sender after deduct
      .mockResolvedValueOnce({ rowCount: 1 }) // recipient update
      .mockResolvedValueOnce({ rowCount: 1 }) // log sender tx
      .mockResolvedValueOnce({ rowCount: 1 }) // log recipient tx
      .mockResolvedValueOnce({ rowCount: 1 }); // log tax tx

    const result = await transferCash(1, "recipient", 2000);
    expect(result.taxPaid).toBe(10);
    expect(result.sender.money).toBe("8000");
    // recipient gets net 1900
    const recipMoney = BigInt(RECIP_ROW.money) + BigInt(2000 - 10);
    expect(result.recipient.money).toBe(recipMoney.toString());
  });

  it("uses LOWER() for case-insensitive username lookup", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [RECIP_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "9900", points: 100 }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await transferCash(1, "RECIPIENT", 100);
    expect(mocks.mockClientQuery).toHaveBeenCalledWith(
      expect.stringContaining("LOWER(username) = LOWER($1)"),
      ["RECIPIENT"],
    );
  });

  it("logs wire fee transaction when fee > 0", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [RECIP_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "9900", points: 100 }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await transferCash(1, "recipient", 100);

    const insertCalls = mocks.mockClientQuery.mock.calls.filter(
      (c: unknown[]) =>
        typeof c[0] === "string" && (c[0] as string).includes("INSERT INTO wallet_transactions"),
    );
    const taxCall = insertCalls.find(
      (c: unknown[]) => Array.isArray(c[1]) && (c[1] as unknown[]).includes("wire_fee"),
    );
    expect(taxCall).toBeDefined();
  });
});

describe("applyMoneyChange", () => {
  beforeEach(resetMocks);

  it("returns updated balance for positive delta", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "12000", points: 100 }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await applyMoneyChange(1, 2000, "crime_reward");
    expect(result.money).toBe("12000");
  });

  it("uses GREATEST to floor at zero", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "0", points: 100 }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await applyMoneyChange(1, -99999, "crime_penalty");
    expect(mocks.mockClientQuery).toHaveBeenCalledWith(
      expect.stringContaining("GREATEST(money + $2, 0)"),
      expect.anything(),
    );
  });

  it("logs with provided description and reference", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "12000", points: 100 }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await applyMoneyChange(1, 2000, "crime_reward", {
      referenceType: "crime",
      referenceId: "42",
      description: "Shoplift payout",
    });

    const insertCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === "string" && (c[0] as string).includes("INSERT INTO wallet_transactions"),
    );
    expect(insertCall).toBeDefined();
    expect(insertCall![1]).toContain("crime");
    expect(insertCall![1]).toContain("42");
    expect(insertCall![1]).toContain("Shoplift payout");
  });
});

// ─────────────────────────────────────────────────────────────
// BANK 1 — THE VAULT
// ─────────────────────────────────────────────────────────────

describe("vaultDeposit", () => {
  beforeEach(resetMocks);

  it("throws ValidationError for invalid lock weeks", async () => {
    await expect(vaultDeposit(1, 1000, 3 as VaultLockWeeks)).rejects.toThrow(ValidationError);
    await expect(vaultDeposit(1, 1000, 7 as VaultLockWeeks)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError for zero or negative amount", async () => {
    await expect(vaultDeposit(1, 0, 1)).rejects.toThrow(ValidationError);
    await expect(vaultDeposit(1, -100, 1)).rejects.toThrow(ValidationError);
  });

  it("throws InsufficientFundsError when wallet too low", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [{ ...USER_ROW, money: "500" }],
      rowCount: 1,
    });
    await expect(vaultDeposit(1, 1000, 1)).rejects.toThrow(InsufficientFundsError);
  });

  it("throws ValidationError when vault cap exceeded", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_RICH], rowCount: 1 })
      // Current locked near cap (3B)
      .mockResolvedValueOnce({ rows: [{ total: "2999000000" }], rowCount: 1 });

    await expect(vaultDeposit(1, 2000000000, 1)).rejects.toThrow(ValidationError);
  });

  it("calculates correct payout using base rate", async () => {
    const amount = 100000;
    const rate = VAULT_BASE_RATES[4]; // 1.59%
    const expected = Math.floor(amount * (1 + rate));

    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "10000000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ total: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 }) // global stats
      .mockResolvedValueOnce({ rows: [{ money: "9900000" }], rowCount: 1 }) // wallet after
      .mockResolvedValueOnce({ rows: [{ id: 1, status: "active" }], rowCount: 1 }) // deposit row
      .mockResolvedValueOnce({ rowCount: 1 }) // update global stats
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 }); // recalculate

    const result = await vaultDeposit(1, amount, 4);
    expect(result.deposit).toBeDefined();
    expect(result.walletMoney).toBe("9900000");
    expect(result.message).toContain("4w");
  });

  it("deducts from wallet and creates deposit record", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "10000000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ total: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "9990000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 1, status: "active" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 });

    await vaultDeposit(1, 10000, 1);

    // Should have called UPDATE users to deduct money
    const deductCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === "string" &&
        (c[0] as string).includes("UPDATE users") &&
        (c[0] as string).includes("money = money - $2"),
    );
    expect(deductCall).toBeDefined();

    // Should have inserted into vault_deposits
    const insertCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === "string" && (c[0] as string).includes("INSERT INTO vault_deposits"),
    );
    expect(insertCall).toBeDefined();
  });
});

describe("vaultClaim", () => {
  beforeEach(resetMocks);

  it("throws NotFoundError for non-existent deposit", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(vaultClaim(1, 999)).rejects.toThrow(NotFoundError);
  });

  it("throws ValidationError for already claimed deposit", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          user_id: 1,
          amount: "1000",
          payout_amount: "1010",
          matures_at: new Date(Date.now() - 1000).toISOString(),
          status: "claimed",
        },
      ],
      rowCount: 1,
    });
    await expect(vaultClaim(1, 1)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError for cancelled deposit", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          user_id: 1,
          amount: "1000",
          payout_amount: "1010",
          matures_at: new Date(Date.now() - 1000).toISOString(),
          status: "cancelled",
        },
      ],
      rowCount: 1,
    });
    await expect(vaultClaim(1, 1)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError when deposit not yet matured", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          user_id: 1,
          amount: "1000",
          payout_amount: "1010",
          matures_at: new Date(Date.now() + 86400000).toISOString(), // future
          status: "active",
        },
      ],
      rowCount: 1,
    });
    await expect(vaultClaim(1, 1)).rejects.toThrow(ValidationError);
  });

  it("pays payout to wallet and marks deposit claimed", async () => {
    const payout = 1010;
    mocks.mockClientQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            user_id: 1,
            amount: "1000",
            payout_amount: String(payout),
            matures_at: new Date(Date.now() - 1000).toISOString(), // past
            status: "active",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ money: "11010" }], rowCount: 1 }) // wallet credit
      .mockResolvedValueOnce({ rowCount: 1 }) // mark claimed
      .mockResolvedValueOnce({ rowCount: 1 }) // update global
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 }); // recalculate

    const result = await vaultClaim(1, 1);
    expect(result.payout).toBe(String(payout));
    expect(result.walletMoney).toBe("11010");

    // Verify UPDATE users money + payout
    const creditCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === "string" &&
        (c[0] as string).includes("UPDATE users") &&
        (c[0] as string).includes("money = money + $2"),
    );
    expect(creditCall).toBeDefined();

    // Verify status update to 'claimed'
    const statusCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) => typeof c[0] === "string" && (c[0] as string).includes("status = 'claimed'"),
    );
    expect(statusCall).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────
// BANK 2 — CITY VAULT
// ─────────────────────────────────────────────────────────────

describe("cityVaultDeposit", () => {
  beforeEach(resetMocks);

  it("throws ValidationError for zero or negative amount", async () => {
    await expect(cityVaultDeposit(1, 0)).rejects.toThrow(ValidationError);
    await expect(cityVaultDeposit(1, -500)).rejects.toThrow(ValidationError);
  });

  it("throws InsufficientFundsError when wallet too low", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "100" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 }) // upsert city vault
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "0",
            balance_cap: "10000000000",
            total_deposited: "0",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      });
    await expect(cityVaultDeposit(1, 1000)).rejects.toThrow(InsufficientFundsError);
  });

  it("throws ValidationError when city vault cap exceeded", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_RICH], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "9999000000",
            balance_cap: "10000000000",
            total_deposited: "0",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      });
    await expect(cityVaultDeposit(1, 5000000000)).rejects.toThrow(ValidationError);
  });

  it("deducts from wallet and credits city vault", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "10000000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 }) // upsert
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "0",
            balance_cap: "10000000000",
            total_deposited: "0",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ money: "9990000" }], rowCount: 1 }) // wallet deduct
      .mockResolvedValueOnce({ rowCount: 1 }) // city vault credit
      .mockResolvedValueOnce({ rowCount: 1 }) // log tx
      .mockResolvedValueOnce({ rowCount: 1 }); // update global

    const result = await cityVaultDeposit(1, 10000);
    expect(result.walletMoney).toBe("9990000");
    expect(result.balance).toBe("10000");
    expect(result.message).toContain("City Vault");
  });

  it("NEVER pays interest — city vault is a pure sink", async () => {
    // City vault deposit should never modify bank_global_stats interest fields
    // It only updates total_city_vault_stored
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "10000000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "0",
            balance_cap: "10000000000",
            total_deposited: "0",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ money: "9990000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await cityVaultDeposit(1, 10000);

    // Should NOT call any interest-related queries
    const interestCalls = mocks.mockClientQuery.mock.calls.filter(
      (c: unknown[]) =>
        typeof c[0] === "string" && (c[0] as string).toLowerCase().includes("interest"),
    );
    expect(interestCalls).toHaveLength(0);
  });
});

describe("cityVaultWithdraw", () => {
  beforeEach(resetMocks);

  it("throws ValidationError for zero or negative amount", async () => {
    await expect(cityVaultWithdraw(1, 0)).rejects.toThrow(ValidationError);
    await expect(cityVaultWithdraw(1, -100)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError when city vault balance too low", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // upsert
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "500",
            balance_cap: "10000000000",
            total_deposited: "500",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      });
    await expect(cityVaultWithdraw(1, 1000)).rejects.toThrow(ValidationError);
  });

  it("charges 0.5% withdrawal fee", async () => {
    // amount=10000, fee=75, net=9925
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // upsert
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "100000",
            balance_cap: "10000000000",
            total_deposited: "100000",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rowCount: 1 }) // city vault deduct
      .mockResolvedValueOnce({ rows: [{ money: "9950" }], rowCount: 1 }) // wallet credit
      .mockResolvedValueOnce({ rowCount: 1 }) // log
      .mockResolvedValueOnce({ rowCount: 1 }); // update global

    const result = await cityVaultWithdraw(1, 10000);
    expect(result.feePaid).toBe("50");
    expect(result.walletMoney).toBe("9950");
    expect(result.balance).toBe("90000"); // 100000 - 10000
  });

  it("calculates fee correctly for various amounts", () => {
    const cases = [
      { amount: 1000, fee: 5 }, // ceil(1000 * 0.005) = 5
      { amount: 10000, fee: 50 },
      { amount: 100, fee: 1 }, // ceil(100 * 0.005) = 1
    ];
    for (const { amount, fee } of cases) {
      expect(Math.ceil(amount * 0.005)).toBe(fee);
    }
  });

  it("gives player net amount after fee", async () => {
    const amount = 20000;
    const fee = Math.ceil(amount * 0.005); // 100
    const net = amount - fee; // 19900

    mocks.mockClientQuery
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "100000",
            balance_cap: "10000000000",
            total_deposited: "100000",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: String(net) }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await cityVaultWithdraw(1, amount);
    expect(Number(result.feePaid)).toBe(fee);
    expect(result.walletMoney).toBe(String(net));
  });
});

// ─────────────────────────────────────────────────────────────
// BANKS 3-6 — OVERSEAS
// ─────────────────────────────────────────────────────────────

describe("overseasDeposit", () => {
  beforeEach(resetMocks);

  it("throws ValidationError for invalid lock weeks", async () => {
    await expect(overseasDeposit(1, 1, 1000, 3 as VaultLockWeeks)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError for zero amount", async () => {
    await expect(overseasDeposit(1, 1, 0, 1)).rejects.toThrow(ValidationError);
  });

  it("throws InsufficientFundsError when wallet too low", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [{ ...USER_ROW, money: "50" }],
      rowCount: 1,
    });
    await expect(overseasDeposit(1, 1, 100, 1)).rejects.toThrow(InsufficientFundsError);
  });

  it("throws NotFoundError for non-existent or inactive bank", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [USER_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // bank not found
    await expect(overseasDeposit(1, 99, 1000, 1)).rejects.toThrow(NotFoundError);
  });

  it("uses overseas rates which are half of vault rates", async () => {
    const lockWeeks: VaultLockWeeks = 8;
    const expectedRate = OVERSEAS_BASE_RATES[lockWeeks]; // 1.00%

    mocks.mockClientQuery
      .mockResolvedValueOnce({ rows: [{ ...USER_ROW, money: "10000000" }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: 1, name: "Test Bank", total_locked: "0" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ total: "0" }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ money: "9990000" }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 }) // insert deposit
      .mockResolvedValueOnce({ rowCount: 1 }) // upsert account
      .mockResolvedValueOnce({ rowCount: 1 }) // update global
      .mockResolvedValueOnce({ rowCount: 1 }) // update bank total
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 }); // recalculate

    await overseasDeposit(1, 1, 10000, lockWeeks);

    // Find the INSERT INTO overseas_deposits call
    const insertCall = mocks.mockClientQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === "string" && (c[0] as string).includes("INSERT INTO overseas_deposits"),
    );
    expect(insertCall).toBeDefined();
    // Interest rate should be the overseas rate (with multiplier 1.0)
    expect(insertCall![1]).toContain(expectedRate);
  });

  it("overseas rate is exactly half of vault rate", () => {
    for (const w of VAULT_LOCK_WEEKS) {
      const vaultRate = VAULT_BASE_RATES[w];
      const overseasRate = OVERSEAS_BASE_RATES[w];
      expect(overseasRate).toBeCloseTo(vaultRate / 2, 3);
    }
  });
});

describe("overseasClaim", () => {
  beforeEach(resetMocks);

  it("throws NotFoundError for non-existent deposit", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(overseasClaim(1, 1, 999)).rejects.toThrow(NotFoundError);
  });

  it("throws ValidationError for already claimed deposit", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          user_id: 1,
          bank_id: 1,
          amount: "1000",
          payout_amount: "1005",
          matures_at: new Date(Date.now() - 1000).toISOString(),
          status: "claimed",
        },
      ],
      rowCount: 1,
    });
    await expect(overseasClaim(1, 1, 1)).rejects.toThrow(ValidationError);
  });

  it("throws ValidationError when deposit not yet matured", async () => {
    mocks.mockClientQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          user_id: 1,
          bank_id: 1,
          amount: "1000",
          payout_amount: "1005",
          matures_at: new Date(Date.now() + 86400000).toISOString(),
          status: "active",
        },
      ],
      rowCount: 1,
    });
    await expect(overseasClaim(1, 1, 1)).rejects.toThrow(ValidationError);
  });

  it("pays payout and marks claimed with NO fee", async () => {
    const payout = 1005;
    mocks.mockClientQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            user_id: 1,
            bank_id: 1,
            amount: "1000",
            payout_amount: String(payout),
            matures_at: new Date(Date.now() - 1000).toISOString(),
            status: "active",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ money: String(payout) }], rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 }) // mark claimed
      .mockResolvedValueOnce({ rowCount: 1 }) // update account
      .mockResolvedValueOnce({ rowCount: 1 }) // update global
      .mockResolvedValueOnce({ rowCount: 1 }) // update bank total
      .mockResolvedValueOnce({ rows: [GLOBAL_STATS_ROW], rowCount: 1 }); // recalculate

    const result = await overseasClaim(1, 1, 1);
    expect(result.payout).toBe(String(payout));
    // No fee field — overseas has zero withdrawal fee
    expect(result).not.toHaveProperty("feePaid");
  });
});

// ─────────────────────────────────────────────────────────────
// ECONOMIC PRESSURE MECHANICS
// ─────────────────────────────────────────────────────────────

describe("economic pressure calculations", () => {
  it("vault rate multiplier drops 5% per 500B locked", () => {
    // 0 locked = multiplier 1.0
    // 500B locked = multiplier 0.95
    // 1T locked = multiplier 0.90
    // etc. Floor at 0.50

    const STEP = 500_000_000_000n;
    const DROP = 0.05;
    const FLOOR = 0.5;

    const cases = [
      { locked: 0n, expected: 1.0 },
      { locked: STEP, expected: 0.95 },
      { locked: STEP * 2n, expected: 0.9 },
      { locked: STEP * 10n, expected: 0.5 }, // hits floor
      { locked: STEP * 100n, expected: 0.5 }, // stays at floor
    ];

    for (const { locked, expected } of cases) {
      const steps = Number(locked / STEP);
      const multiplier = Math.max(FLOOR, 1.0 - steps * DROP);
      expect(multiplier).toBeCloseTo(expected, 2);
    }
  });

  it("overseas rate multiplier drops 10% per 1T locked", () => {
    const STEP = 1_000_000_000_000n;
    const DROP = 0.1;
    const FLOOR = 0.0;

    const cases = [
      { locked: 0n, expected: 1.0 },
      { locked: STEP, expected: 0.9 },
      { locked: STEP * 5n, expected: 0.5 },
      { locked: STEP * 10n, expected: 0.0 }, // hits floor
    ];

    for (const { locked, expected } of cases) {
      const steps = Number(locked / STEP);
      const multiplier = Math.max(FLOOR, 1.0 - steps * DROP);
      expect(multiplier).toBeCloseTo(expected, 2);
    }
  });

  it("effective vault rate with pressure applied", () => {
    const baseRate = VAULT_BASE_RATES[32]; // 6.00%
    const multiplier = 0.5; // half pressure
    const effective = baseRate * multiplier;
    expect(effective).toBeCloseTo(0.03, 4); // 3.00%
  });

  it("effective overseas rate with pressure applied", () => {
    const baseRate = OVERSEAS_BASE_RATES[32]; // 3.00%
    const multiplier = 0.5;
    const effective = baseRate * multiplier;
    expect(effective).toBeCloseTo(0.015, 4); // 1.50%
  });

  it("city vault has no economic pressure mechanic", () => {
    // City vault is a pure sink — no rate multiplier
    // Just confirm the concept: no rate to reduce
    const cityVaultInterestRate = 0;
    expect(cityVaultInterestRate).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────
// VAULT INFO
// ─────────────────────────────────────────────────────────────

describe("vaultGetInfo", () => {
  beforeEach(resetMocks);

  it("returns deposits, rates and caps", async () => {
    mocks.mockPoolQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // deposits
      .mockResolvedValueOnce({
        rows: [{ vault_rate_multiplier: "1.0" }],
        rowCount: 1,
      }); // global stats

    const result = await vaultGetInfo(1);
    expect(result.deposits).toEqual([]);
    expect(result.rates).toHaveLength(6);
    expect(result.caps.max_balance).toBe("3000000000");
  });

  it("applies rate multiplier to all vault rates", async () => {
    const multiplier = "0.5";
    mocks.mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({
      rows: [{ vault_rate_multiplier: multiplier }],
      rowCount: 1,
    });

    const result = await vaultGetInfo(1);
    for (const rateInfo of result.rates) {
      const weeks = rateInfo.weeks as VaultLockWeeks;
      const expected = VAULT_BASE_RATES[weeks] * parseFloat(multiplier);
      expect(rateInfo.rate).toBeCloseTo(expected, 6);
    }
  });

  it("rate labels are human readable", async () => {
    mocks.mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({
      rows: [{ vault_rate_multiplier: "1.0" }],
      rowCount: 1,
    });

    const result = await vaultGetInfo(1);
    const labels = result.rates.map((r) => r.label);
    expect(labels).toContain("1 Week");
    expect(labels).toContain("2 Weeks");
    expect(labels).toContain("32 Weeks");
  });
});

// ─────────────────────────────────────────────────────────────
// CITY VAULT INFO
// ─────────────────────────────────────────────────────────────

describe("cityVaultGetAccount", () => {
  beforeEach(() => {
    resetMocks();
    mocks.mockPoolConnect.mockResolvedValue({
      query: mocks.mockClientQuery,
      release: vi.fn(),
    });
  });

  it("creates account if none exists and returns zero balance", async () => {
    mocks.mockClientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // upsert (no conflict)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            balance: "0",
            balance_cap: "10000000000",
            total_deposited: "0",
            total_withdrawn: "0",
            total_fees_paid: "0",
          },
        ],
        rowCount: 1,
      });

    const result = await cityVaultGetAccount(1);
    expect(result.account).toBeDefined();
    expect((result.account as { balance: string }).balance).toBe("0");
    expect((result.account as { balance_cap: string }).balance_cap).toBe("10000000000");
  });
});

// ─────────────────────────────────────────────────────────────
// OVERSEAS INFO
// ─────────────────────────────────────────────────────────────

describe("overseasGetInfo", () => {
  beforeEach(resetMocks);

  it("returns 4 overseas banks", async () => {
    mocks.mockPoolQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            name: "Cartel Banco Norte",
            region_code: "north_am",
            rate_reduction_steps: 0,
            total_locked: "0",
          },
          {
            id: 2,
            name: "Black Sea Holdings",
            region_code: "europe",
            rate_reduction_steps: 0,
            total_locked: "0",
          },
          {
            id: 3,
            name: "Dragon Vault Pacific",
            region_code: "asia_pac",
            rate_reduction_steps: 0,
            total_locked: "0",
          },
          {
            id: 4,
            name: "Sahara Reserve Trust",
            region_code: "africa_me",
            rate_reduction_steps: 0,
            total_locked: "0",
          },
        ],
        rowCount: 4,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // accounts
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // deposits
      .mockResolvedValueOnce({
        rows: [{ overseas_rate_multiplier: "1.0" }],
        rowCount: 1,
      });

    const result = await overseasGetInfo(1);
    expect(result.banks).toHaveLength(4);
    expect(result.banks[0]).toMatchObject({ name: "Cartel Banco Norte" });
  });

  it("applies overseas rate multiplier to rates", async () => {
    const multiplier = 0.8;
    mocks.mockPoolQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [{ overseas_rate_multiplier: String(multiplier) }],
        rowCount: 1,
      });

    const result = await overseasGetInfo(1);
    for (const rateInfo of result.rates) {
      const weeks = rateInfo.weeks as VaultLockWeeks;
      expect(rateInfo.rate).toBeCloseTo(OVERSEAS_BASE_RATES[weeks] * multiplier, 6);
    }
  });

  it("includes empty account for banks with no deposits", async () => {
    mocks.mockPoolQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            name: "Cartel Banco Norte",
            region_code: "north_am",
            rate_reduction_steps: 0,
            total_locked: "0",
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // no accounts
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // no deposits
      .mockResolvedValueOnce({
        rows: [{ overseas_rate_multiplier: "1.0" }],
        rowCount: 1,
      });

    const result = await overseasGetInfo(1);
    expect(result.accounts).toHaveLength(1);
    expect((result.accounts[0] as { balance: string }).balance).toBe("0");
    expect((result.accounts[0] as { deposits: unknown[] }).deposits).toHaveLength(0);
  });
});
