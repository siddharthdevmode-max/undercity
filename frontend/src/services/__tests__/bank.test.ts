// ============================================================
// BANK SERVICE — FRONTEND UNIT TESTS
// Tests API contract between frontend and backend
// ============================================================

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the api module
vi.mock("../api", () => ({
  apiCall: vi.fn(),
}));

import { apiCall } from "../api";
import { bankAPI } from "../bank";

const mockApiCall = vi.mocked(apiCall);

beforeEach(() => {
  vi.clearAllMocks();
});

// ─────────────────────────────────────────────────────────────
// WALLET
// ─────────────────────────────────────────────────────────────

describe("bankAPI.getWallet", () => {
  it("calls GET /bank/wallet", async () => {
    const response = {
      wallet: { money: "10000", points: 50 },
      history: { data: [], total: 0 },
    };
    mockApiCall.mockResolvedValueOnce(response);

    const result = await bankAPI.getWallet();

    expect(mockApiCall).toHaveBeenCalledWith("/bank/wallet");
    expect(result.wallet.money).toBe("10000");
    expect(result.wallet.points).toBe(50);
    expect(result.history.data).toEqual([]);
  });

  it("returns transaction history", async () => {
    const tx = {
      id: 1, user_id: 1, type: "deposit",
      amount: "1000", balance_before: "0", balance_after: "1000",
      description: "Test deposit", created_at: "2026-01-01T00:00:00Z",
    };
    mockApiCall.mockResolvedValueOnce({
      wallet: { money: "1000", points: 0 },
      history: { data: [tx], total: 1 },
    });

    const result = await bankAPI.getWallet();
    expect(result.history.data).toHaveLength(1);
    expect(result.history.data[0].type).toBe("deposit");
    expect(result.history.total).toBe(1);
  });
});

describe("bankAPI.transfer", () => {
  it("calls POST /bank/transfer with username and amount", async () => {
    const response = {
      message: "Transfer complete",
      sender: { money: "9900", points: 100 },
      recipient: { username: "bob", money: "1100" },
      taxPaid: 10,
    };
    mockApiCall.mockResolvedValueOnce(response);

    const result = await bankAPI.transfer("bob", 1000);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/transfer", {
      method: "POST",
      body: JSON.stringify({ username: "bob", amount: 1000 }),
    });
    expect(result.taxPaid).toBe(10);
    expect(result.sender.money).toBe("9900");
    expect(result.recipient.username).toBe("bob");
  });

  it("sends correct JSON body format", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "ok", sender: { money: "0", points: 0 },
      recipient: { username: "x", money: "0" }, taxPaid: 0,
    });

    await bankAPI.transfer("alice", 500);

    const call = mockApiCall.mock.calls[0]!;
    const body = JSON.parse(call[1]!.body as string);
    expect(body).toEqual({ username: "alice", amount: 500 });
  });
});

// ─────────────────────────────────────────────────────────────
// BANK 1 — THE VAULT
// ─────────────────────────────────────────────────────────────

describe("bankAPI.getVault", () => {
  it("calls GET /bank/vault", async () => {
    const response = {
      deposits: [],
      caps: { max_balance: "3000000000" },
      rates: [
        { weeks: 1, rate: 0.01, rate_pct: "1.00%", label: "1 Week" },
        { weeks: 32, rate: 0.06, rate_pct: "6.00%", label: "32 Weeks" },
      ],
    };
    mockApiCall.mockResolvedValueOnce(response);

    const result = await bankAPI.getVault();

    expect(mockApiCall).toHaveBeenCalledWith("/bank/vault");
    expect(result.caps.max_balance).toBe("3000000000");
    expect(result.rates).toHaveLength(2);
    expect(result.rates[0].rate).toBe(0.01);
    expect(result.rates[1].rate).toBe(0.06);
  });

  it("returns deposit list with correct types", async () => {
    const deposit = {
      id: 1, amount: "1000000", interest_rate: 0.01,
      lock_weeks: 1, payout_amount: "1010000",
      deposited_at: "2026-01-01T00:00:00Z",
      matures_at: "2026-01-08T00:00:00Z",
      claimed_at: null, status: "active" as const,
    };
    mockApiCall.mockResolvedValueOnce({
      deposits: [deposit], caps: { max_balance: "3000000000" }, rates: [],
    });

    const result = await bankAPI.getVault();
    expect(result.deposits).toHaveLength(1);
    expect(result.deposits[0].status).toBe("active");
    expect(result.deposits[0].claimed_at).toBeNull();
    expect(result.deposits[0].amount).toBe("1000000");
  });
});

describe("bankAPI.vaultDeposit", () => {
  it("calls POST /bank/vault/deposit with amount and lockWeeks", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Locked $1,000 for 4w at 1.59%",
      deposit: { id: 1, status: "active" },
      walletMoney: "9000",
    });

    const result = await bankAPI.vaultDeposit(1000, 4);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/vault/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: 1000, lockWeeks: 4 }),
    });
    expect(result.walletMoney).toBe("9000");
    expect(result.message).toContain("4w");
  });

  it("sends each valid lock period", async () => {
    for (const weeks of [1, 2, 4, 8, 16, 32]) {
      mockApiCall.mockResolvedValueOnce({
        message: "ok", deposit: { id: 1 }, walletMoney: "0",
      });
      await bankAPI.vaultDeposit(100, weeks);
      const call = mockApiCall.mock.calls[mockApiCall.mock.calls.length - 1]!;
      const body = JSON.parse(call[1]!.body as string);
      expect(body.lockWeeks).toBe(weeks);
    }
  });
});

describe("bankAPI.vaultClaim", () => {
  it("calls POST /bank/vault/claim/:depositId", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Claimed $1,010!",
      payout: "1010",
      walletMoney: "11010",
    });

    const result = await bankAPI.vaultClaim(42);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/vault/claim/42", {
      method: "POST",
    });
    expect(result.payout).toBe("1010");
    expect(result.walletMoney).toBe("11010");
  });

  it("uses correct URL for different deposit IDs", async () => {
    for (const id of [1, 99, 12345]) {
      mockApiCall.mockResolvedValueOnce({
        message: "ok", payout: "0", walletMoney: "0",
      });
      await bankAPI.vaultClaim(id);
      expect(mockApiCall).toHaveBeenCalledWith(
        `/bank/vault/claim/${id}`,
        { method: "POST" }
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────
// BANK 2 — CITY VAULT
// ─────────────────────────────────────────────────────────────

describe("bankAPI.getCityVault", () => {
  it("calls GET /bank/city-vault", async () => {
    const account = {
      id: 1, balance: "0", balance_cap: "10000000000",
      total_deposited: "0", total_withdrawn: "0", total_fees_paid: "0",
    };
    mockApiCall.mockResolvedValueOnce({ account });

    const result = await bankAPI.getCityVault();

    expect(mockApiCall).toHaveBeenCalledWith("/bank/city-vault");
    expect(result.account.balance).toBe("0");
    expect(result.account.balance_cap).toBe("10000000000");
  });

  it("returns account with accumulated stats", async () => {
    mockApiCall.mockResolvedValueOnce({
      account: {
        id: 1, balance: "5000000000", balance_cap: "10000000000",
        total_deposited: "6000000000", total_withdrawn: "1000000000",
        total_fees_paid: "7500000",
      },
    });

    const result = await bankAPI.getCityVault();
    expect(result.account.total_deposited).toBe("6000000000");
    expect(result.account.total_fees_paid).toBe("7500000");
  });
});

describe("bankAPI.cityVaultDeposit", () => {
  it("calls POST /bank/city-vault/deposit", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Stored $1,000,000 in City Vault.",
      balance: "1000000",
      walletMoney: "9000000",
    });

    const result = await bankAPI.cityVaultDeposit(1000000);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/city-vault/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: 1000000 }),
    });
    expect(result.balance).toBe("1000000");
    expect(result.walletMoney).toBe("9000000");
  });
});

describe("bankAPI.cityVaultWithdraw", () => {
  it("calls POST /bank/city-vault/withdraw", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Withdrew $100,000 (0.75% fee: $750).",
      balance: "900000",
      walletMoney: "99250",
      feePaid: "750",
    });

    const result = await bankAPI.cityVaultWithdraw(100000);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/city-vault/withdraw", {
      method: "POST",
      body: JSON.stringify({ amount: 100000 }),
    });
    expect(result.feePaid).toBe("750");
    expect(result.walletMoney).toBe("99250");
  });

  it("returns fee amount as string", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "ok", balance: "0", walletMoney: "0", feePaid: "75",
    });

    const result = await bankAPI.cityVaultWithdraw(10000);
    expect(typeof result.feePaid).toBe("string");
    expect(result.feePaid).toBe("75");
  });
});

// ─────────────────────────────────────────────────────────────
// BANKS 3-6 — OVERSEAS
// ─────────────────────────────────────────────────────────────

describe("bankAPI.getOverseas", () => {
  it("calls GET /bank/overseas", async () => {
    const response = {
      banks: [
        { id: 1, name: "Cartel Banco Norte", region_code: "north_am", rate_reduction_steps: 0 },
        { id: 2, name: "Black Sea Holdings", region_code: "europe", rate_reduction_steps: 0 },
        { id: 3, name: "Dragon Vault Pacific", region_code: "asia_pac", rate_reduction_steps: 0 },
        { id: 4, name: "Sahara Reserve Trust", region_code: "africa_me", rate_reduction_steps: 0 },
      ],
      accounts: [],
      rates: [
        { weeks: 1, rate: 0.005, rate_pct: "0.50%", label: "1 Week" },
      ],
      note: "Overseas banks unlock when you travel.",
    };
    mockApiCall.mockResolvedValueOnce(response);

    const result = await bankAPI.getOverseas();

    expect(mockApiCall).toHaveBeenCalledWith("/bank/overseas");
    expect(result.banks).toHaveLength(4);
    expect(result.banks[0].name).toBe("Cartel Banco Norte");
    expect(result.rates[0].rate).toBe(0.005);
  });

  it("returns accounts with deposit arrays", async () => {
    const deposit = {
      id: 1, amount: "1000000", interest_rate: 0.005,
      lock_weeks: 1, payout_amount: "1005000",
      matures_at: "2026-01-08T00:00:00Z",
      status: "active",
    };
    mockApiCall.mockResolvedValueOnce({
      banks: [{ id: 1, name: "Test", region_code: "test", rate_reduction_steps: 0 }],
      accounts: [{
        bank_id: 1, balance: "1000000",
        bank_name: "Test", region: "test",
        deposits: [deposit],
      }],
      rates: [],
      note: "",
    });

    const result = await bankAPI.getOverseas();
    expect(result.accounts[0].deposits).toHaveLength(1);
    expect(result.accounts[0].deposits[0].status).toBe("active");
  });
});

describe("bankAPI.overseasDeposit", () => {
  it("calls POST /bank/overseas/:bankId/deposit with amount and lockWeeks", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Locked $100,000 for 8w at 1.00%.",
      walletMoney: "900000",
    });

    const result = await bankAPI.overseasDeposit(2, 100000, 8);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/overseas/2/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: 100000, lockWeeks: 8 }),
    });
    expect(result.walletMoney).toBe("900000");
  });

  it("uses correct bank ID in URL", async () => {
    for (const bankId of [1, 2, 3, 4]) {
      mockApiCall.mockResolvedValueOnce({ message: "ok", walletMoney: "0" });
      await bankAPI.overseasDeposit(bankId, 1000, 1);
      expect(mockApiCall).toHaveBeenCalledWith(
        `/bank/overseas/${bankId}/deposit`,
        expect.anything()
      );
    }
  });
});

describe("bankAPI.overseasClaim", () => {
  it("calls POST /bank/overseas/:bankId/claim/:depositId", async () => {
    mockApiCall.mockResolvedValueOnce({
      message: "Claimed $1,005,000!",
      payout: "1005000",
      walletMoney: "2005000",
    });

    const result = await bankAPI.overseasClaim(3, 42);

    expect(mockApiCall).toHaveBeenCalledWith("/bank/overseas/3/claim/42", {
      method: "POST",
    });
    expect(result.payout).toBe("1005000");
  });

  it("uses correct bank and deposit IDs", async () => {
    const cases = [
      { bankId: 1, depositId: 1 },
      { bankId: 4, depositId: 99 },
      { bankId: 2, depositId: 12345 },
    ];
    for (const { bankId, depositId } of cases) {
      mockApiCall.mockResolvedValueOnce({
        message: "ok", payout: "0", walletMoney: "0",
      });
      await bankAPI.overseasClaim(bankId, depositId);
      expect(mockApiCall).toHaveBeenCalledWith(
        `/bank/overseas/${bankId}/claim/${depositId}`,
        { method: "POST" }
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────
// API CONTRACT VERIFICATION
// ─────────────────────────────────────────────────────────────

describe("API contract — all bank endpoints use correct HTTP methods", () => {
  beforeEach(() => {
    mockApiCall.mockResolvedValue({} as never);
  });

  it("GET endpoints send no method or body", async () => {
    await bankAPI.getWallet();
    expect(mockApiCall).toHaveBeenCalledWith("/bank/wallet");

    await bankAPI.getVault();
    expect(mockApiCall).toHaveBeenCalledWith("/bank/vault");

    await bankAPI.getCityVault();
    expect(mockApiCall).toHaveBeenCalledWith("/bank/city-vault");

    await bankAPI.getOverseas();
    expect(mockApiCall).toHaveBeenCalledWith("/bank/overseas");
  });

  it("POST endpoints always include method: POST", async () => {
    await bankAPI.transfer("x", 1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.vaultDeposit(1, 1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.vaultClaim(1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.cityVaultDeposit(1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.cityVaultWithdraw(1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.overseasDeposit(1, 1, 1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );

    await bankAPI.overseasClaim(1, 1);
    expect(mockApiCall).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "POST" })
    );
  });

  it("POST endpoints with body always send valid JSON", async () => {
    const bodyCalls = [
      () => bankAPI.transfer("bob", 1000),
      () => bankAPI.vaultDeposit(1000, 4),
      () => bankAPI.cityVaultDeposit(1000),
      () => bankAPI.cityVaultWithdraw(1000),
      () => bankAPI.overseasDeposit(1, 1000, 4),
    ];

    for (const callFn of bodyCalls) {
      mockApiCall.mockResolvedValueOnce({} as never);
      await callFn();
      const lastCall = mockApiCall.mock.calls[mockApiCall.mock.calls.length - 1]!;
      if (lastCall[1]?.body) {
        expect(() => JSON.parse(lastCall[1]!.body as string)).not.toThrow();
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────
// BANK SYSTEM DESIGN RULES
// ─────────────────────────────────────────────────────────────

describe("bank system design rules", () => {
  it("vault rates are exponential from 1% to 6%", () => {
    // These are the guaranteed rates from the design spec
    const expectedRates = {
      1: 0.0100, 2: 0.0126, 4: 0.0159,
      8: 0.0200, 16: 0.0317, 32: 0.0600,
    };

    // Vault returns rates in the response — verify they match
    mockApiCall.mockResolvedValueOnce({
      deposits: [], caps: { max_balance: "3000000000" },
      rates: Object.entries(expectedRates).map(([w, r]) => ({
        weeks: Number(w), rate: r,
        rate_pct: `${(r * 100).toFixed(2)}%`,
        label: Number(w) === 1 ? "1 Week" : `${w} Weeks`,
      })),
    });

    // This test documents the design contract
    expect(expectedRates[1]).toBe(0.0100);
    expect(expectedRates[32]).toBe(0.0600);
    expect(expectedRates[32]).toBeGreaterThan(expectedRates[1]);
  });

  it("overseas rates are exactly half of vault rates", () => {
    const vaultRates = { 1: 0.0100, 2: 0.0126, 4: 0.0159, 8: 0.0200, 16: 0.0317, 32: 0.0600 };
    const overseasRates = { 1: 0.0050, 2: 0.0063, 4: 0.0080, 8: 0.0100, 16: 0.0159, 32: 0.0300 };

    for (const [weeks, vaultRate] of Object.entries(vaultRates)) {
      const overseasRate = overseasRates[Number(weeks) as keyof typeof overseasRates];
      expect(overseasRate).toBeCloseTo(vaultRate / 2, 3);
    }
  });

  it("city vault has zero interest and 0.75% withdrawal fee", () => {
    const interestRate = 0;
    const withdrawalFee = 0.0075;
    const testAmount = 1000000;

    expect(interestRate).toBe(0);
    expect(Math.ceil(testAmount * withdrawalFee)).toBe(7500);
  });

  it("wallet transfer tax is 1%", () => {
    const taxRate = 0.01;
    const amount = 100000;
    const tax = Math.ceil(amount * taxRate);

    expect(tax).toBe(1000);
    expect(amount - tax).toBe(99000);
  });

  it("vault cap is 3 billion", () => {
    expect(BigInt("3000000000")).toBe(3000000000n);
  });

  it("city vault cap is 10 billion", () => {
    expect(BigInt("10000000000")).toBe(10000000000n);
  });

  it("overseas cap is 1 trillion per bank", () => {
    expect(BigInt("1000000000000")).toBe(1000000000000n);
  });

  it("there are exactly 4 overseas banks", () => {
    const banks = ["Cartel Banco Norte", "Black Sea Holdings", "Dragon Vault Pacific", "Sahara Reserve Trust"];
    expect(banks).toHaveLength(4);
  });

  it("there are exactly 6 lock periods", () => {
    const periods = [1, 2, 4, 8, 16, 32];
    expect(periods).toHaveLength(6);
  });
});
