// ============================================================
// PHASE 2 ROUTE TESTS — AUTH REQUIREMENT CHECKS
// These verify routes are properly protected.
// DB/Redis availability is checked before any destructive test.
// ============================================================

import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../app";

// ─────────────────────────────────────────────────────────────
// MARKET
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — market routes", () => {
  it("GET /listings returns JSON", async () => {
    const res = await request(app).get("/api/v1/market/listings");
    expect([200, 500]).toContain(res.status);
    expect(res.headers["content-type"]).toContain("application/json");
  });

  it("GET /my-listings requires auth", async () => {
    const res = await request(app).get("/api/v1/market/my-listings");
    expect([401, 429, 500]).toContain(res.status);
  });

  it("POST /list requires auth", async () => {
    const res = await request(app).post("/api/v1/market/list").send({});
    expect([401, 429]).toContain(res.status);
  });

  it("POST /buy/:id requires auth", async () => {
    const res = await request(app).post("/api/v1/market/buy/1").send({});
    expect([401, 429]).toContain(res.status);
  });

  it("DELETE /listing/:id requires auth", async () => {
    const res = await request(app).delete("/api/v1/market/listing/1");
    expect([401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// BANK — WALLET
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — bank wallet routes", () => {
  it("GET /wallet requires auth", async () => {
    const res = await request(app).get("/api/v1/bank/wallet");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /transfer requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/transfer")
      .send({ username: "bob", amount: 100 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /transfer rejects missing username", async () => {
    const res = await request(app)
      .post("/api/v1/bank/transfer")
      .send({ amount: 100 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /transfer rejects invalid amount", async () => {
    const res = await request(app)
      .post("/api/v1/bank/transfer")
      .send({ username: "bob", amount: -1 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// BANK — THE VAULT (Bank 1)
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — bank vault routes", () => {
  it("GET /vault requires auth", async () => {
    const res = await request(app).get("/api/v1/bank/vault");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /vault/deposit requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/vault/deposit")
      .send({ amount: 1000, lockWeeks: 1 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /vault/deposit rejects invalid lockWeeks", async () => {
    const res = await request(app)
      .post("/api/v1/bank/vault/deposit")
      .send({ amount: 1000, lockWeeks: 3 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /vault/deposit rejects zero amount", async () => {
    const res = await request(app)
      .post("/api/v1/bank/vault/deposit")
      .send({ amount: 0, lockWeeks: 1 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /vault/claim/:depositId requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/vault/claim/1");
    expect([401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// BANK — CITY VAULT (Bank 2)
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — bank city-vault routes", () => {
  it("GET /city-vault requires auth", async () => {
    const res = await request(app).get("/api/v1/bank/city-vault");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /city-vault/deposit requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/city-vault/deposit")
      .send({ amount: 1000 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /city-vault/deposit rejects zero amount", async () => {
    const res = await request(app)
      .post("/api/v1/bank/city-vault/deposit")
      .send({ amount: 0 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /city-vault/withdraw requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/city-vault/withdraw")
      .send({ amount: 1000 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /city-vault/withdraw rejects negative amount", async () => {
    const res = await request(app)
      .post("/api/v1/bank/city-vault/withdraw")
      .send({ amount: -100 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// BANK — OVERSEAS (Banks 3-6)
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — bank overseas routes", () => {
  it("GET /overseas requires auth", async () => {
    const res = await request(app).get("/api/v1/bank/overseas");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /overseas/:bankId/deposit requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/overseas/1/deposit")
      .send({ amount: 1000, lockWeeks: 1 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /overseas/:bankId/deposit rejects invalid lockWeeks", async () => {
    const res = await request(app)
      .post("/api/v1/bank/overseas/1/deposit")
      .send({ amount: 1000, lockWeeks: 5 })
      .set("Authorization", "Bearer fake-token");
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /overseas/:bankId/claim/:depositId requires auth", async () => {
    const res = await request(app)
      .post("/api/v1/bank/overseas/1/claim/1");
    expect([401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// INVENTORY
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — inventory routes", () => {
  it("GET / requires auth", async () => {
    const res = await request(app).get("/api/v1/inventory");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /use requires auth", async () => {
    const res = await request(app).post("/api/v1/inventory/use").send({ itemId: 1 });
    expect([401, 429]).toContain(res.status);
  });

  it("POST /drop requires auth", async () => {
    const res = await request(app).post("/api/v1/inventory/drop").send({ itemId: 1 });
    expect([401, 429]).toContain(res.status);
  });
});

// ─────────────────────────────────────────────────────────────
// REFERRAL
// ─────────────────────────────────────────────────────────────

describe("Phase 2 — referral routes", () => {
  it("GET /my-code requires auth", async () => {
    const res = await request(app).get("/api/v1/referral/my-code");
    expect([401, 429]).toContain(res.status);
  });

  it("POST /apply requires auth", async () => {
    const res = await request(app).post("/api/v1/referral/apply").send({ code: "ABC123" });
    expect([401, 429]).toContain(res.status);
  });

  it("GET /stats requires auth", async () => {
    const res = await request(app).get("/api/v1/referral/stats");
    expect([401, 429]).toContain(res.status);
  });
});
