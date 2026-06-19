import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../config/database", () => ({
  pool:            { query: vi.fn() },
  withTransaction: vi.fn(),
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "../config/database";
import { listJobs, applyJob, work, quitJob } from "../services/jobService";
import { ValidationError, NotFoundError } from "../utils/errors";

describe("jobService", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("listJobs", () => {
    it("returns jobs with qualification status", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 5, strength: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", pay: 1000, energy_cost: 10, min_level: 5, min_stats: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 1, job_id: 5 }], rowCount: 1 } as never);
      const result = await listJobs(1);
      expect(result.jobs).toHaveLength(1);
      expect(result.currentJob).toBeDefined();
    });

    it("marks job as not qualified when level too low", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 2, strength: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", min_level: 5, min_stats: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      const result = await listJobs(1);
      expect((result.jobs[0] as { qualified: boolean }).qualified).toBe(false);
    });

    it("marks job as qualified when meets requirements", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10, strength: 100 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", min_level: 5, min_stats: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      const result = await listJobs(1);
      expect((result.jobs[0] as { qualified: boolean }).qualified).toBe(true);
    });

    it("returns null currentJob when user has no job", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 5, strength: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      const result = await listJobs(1);
      expect(result.currentJob).toBeNull();
    });

    it("throws NotFoundError when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(listJobs(999)).rejects.toThrow(NotFoundError);
    });
  });

  describe("applyJob", () => {
    it("inserts new user_jobs when no existing job", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 5, strength: 100 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", min_level: 5, min_stats: 50 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);
      const result = await applyJob(1, 10);
      expect(result.job.name).toBe("Bouncer");
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO user_jobs"),
        [1, 10]
      );
    });

    it("updates existing job when user already has one", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 5, strength: 100 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 20, name: "Driver", min_level: 3, min_stats: 30 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 99 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);
      const result = await applyJob(1, 20);
      expect(result.job.name).toBe("Driver");
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE user_jobs"),
        [1, 20]
      );
    });

    it("throws ValidationError when level too low", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 2, strength: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", min_level: 5, min_stats: 50 }], rowCount: 1 } as never);
      await expect(applyJob(1, 10)).rejects.toThrow(ValidationError);
    });

    it("throws ValidationError when strength too low", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10, strength: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 10, name: "Bouncer", min_level: 5, min_stats: 50 }], rowCount: 1 } as never);
      await expect(applyJob(1, 10)).rejects.toThrow(ValidationError);
    });

    it("throws NotFoundError when user not found", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(applyJob(999, 10)).rejects.toThrow(NotFoundError);
    });

    it("throws NotFoundError when job not found", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, level: 10, strength: 100 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(applyJob(1, 999)).rejects.toThrow(NotFoundError);
    });
  });

  describe("work", () => {
    it("returns pay when energy sufficient", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [{ id: 1, energy: 50, money: 10000, job_name: "Bouncer", pay: 2000, energy_cost: 10 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);
      const result = await work(1);
      expect(result.pay).toBe(2000);
      expect(result.energy).toBe(40);
      expect(result.money).toBe(12000);
    });

    it("throws when no current job", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(work(1)).rejects.toThrow(/job/i);
    });

    it("throws when not enough energy", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, energy: 3, money: 10000, job_name: "Bouncer", pay: 2000, energy_cost: 10 }],
        rowCount: 1,
      } as never);
      await expect(work(1)).rejects.toThrow(/energy/i);
    });
  });

  describe("quitJob", () => {
    it("quits current job", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rowCount: 1 } as never);
      const result = await quitJob(1);
      expect(result.message).toContain("quit");
    });

    it("throws when user has no job", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({ rowCount: 0 } as never);
      await expect(quitJob(1)).rejects.toThrow(ValidationError);
    });
  });
});
