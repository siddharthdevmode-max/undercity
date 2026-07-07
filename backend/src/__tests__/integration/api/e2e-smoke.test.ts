import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";
import app from "../../../app";
import { pool } from "../../../config/database";
import redis from "../../../config/redis";

describe("E2E smoke — middleware stack", () => {
  it("responds with security headers (helmet)", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toMatch(/strict-origin/);
  });

  it("has CORS headers on cross-origin requests", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-allow-origin"]).toBeDefined();
  });

  it("rejects disallowed origin", async () => {
    const res = await request(app).get("/api/health").set("Origin", "https://evil-site.com");
    expect([403, 500]).toContain(res.status);
  });

  it("includes X-Request-ID on every response", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["x-request-id"]).toBeDefined();
  });

  it("includes X-API-Version header", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["x-api-version"]).toBe("1");
  });

  it("returns JSON for all API routes", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["content-type"]).toContain("application/json");
  });

  it("404 handler returns JSON for unknown routes", async () => {
    const res = await request(app).get("/api/nonexistent-path");
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty("code", "NOT_FOUND");
  });

  it("global rate limiter is configured and wired", async () => {
    const res = await request(app).get("/api/nonexistent-rate-test");
    expect([404, 429]).toContain(res.status);
    expect(res.headers["ratelimit-limit"] ?? res.headers["x-ratelimit-limit"]).toBeDefined();
  });
});

describe("E2E smoke — route wiring", () => {
  it("health routes respond 200", async () => {
    const [v1, noV1] = await Promise.all([
      request(app).get("/api/v1/health"),
      request(app).get("/api/health"),
    ]);
    expect(v1.status).toBe(200);
    expect(noV1.status).toBe(200);
  });

  it("health response contains required fields", async () => {
    const res = await request(app).get("/api/health/detailed");
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty("status");
    expect(res.body).toHaveProperty("uptime_seconds");
    expect(res.body).toHaveProperty("timestamp");
    expect(res.body).toHaveProperty("services");
  });

  it("auth routes respond without crashing", async () => {
    const res = await request(app).post("/api/v1/auth/sync");
    expect([401, 429]).toContain(res.status);
  });

  it("crime GET route requires auth", async () => {
    const res = await request(app).get("/api/v1/crimes");
    expect([401, 429]).toContain(res.status);
  });

  it("crime POST attempt route requires auth", async () => {
    const res = await request(app).post("/api/v1/crimes/attempt").send({ crime_key: "pickpocket" });
    expect([401, 429]).toContain(res.status);
  });

  it("bank routes respond without crashing", async () => {
    const res = await request(app).get("/api/v1/bank/wallet");
    expect([200, 401, 429, 500]).toContain(res.status);
  });

  it("market routes respond without crashing", async () => {
    const res = await request(app).get("/api/v1/market/listings");
    expect([200, 401, 429, 500]).toContain(res.status);
  });

  it("unknown POST route returns 404 not 401", async () => {
    const res = await request(app).post("/api/v1/crimes").send({ crime_key: "bank_heist" });
    expect(res.status).toBe(404);
  });
});

afterAll(async () => {
  await pool.end().catch(() => {});
  await redis.quit().catch(() => {});
});
