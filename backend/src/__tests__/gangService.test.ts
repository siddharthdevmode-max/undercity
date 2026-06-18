import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => {
  const mockClientQuery = vi.fn();
  const mockClient      = { query: mockClientQuery };
  const mockTx          = vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(mockClient));
  return { mockClientQuery, mockClient, mockTx };
});

vi.mock("../config/database", () => ({
  pool:            { query: vi.fn() },
  withTransaction: mocks.mockTx,
}));

vi.mock("../utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { pool } from "../config/database";
import { create, getMyGang, getGangs, join, leave, kick } from "../services/gangService";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";

describe("gangService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockClientQuery.mockReset();
  });

  // ── create ──────────────────────────────────────────────

  describe("create", () => {
    it("creates a gang and adds leader as member", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{
            id: 1, name: "Sinners", tag: "SIN",
            description: "Bad", leader_id: 1,
            bank: 0, respect: 0, created_at: "",
          }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      const gang = await create(1, "Sinners", "SIN", "Bad");
      expect(gang.name).toBe("Sinners");
      expect(gang.tag).toBe("SIN");
    });

    it("throws ConflictError if already in a gang", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1 }], rowCount: 1,
      } as never);
      await expect(create(1, "Test", "TST", "")).rejects.toThrow(ConflictError);
    });

    it("trims name and uppercases tag", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [{ id: 2, name: "TrimName", tag: "TRM", leader_id: 1 }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await create(1, "  TrimName  ", "trm", "");
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO gangs"),
        ["TrimName", "TRM", "", 1]
      );
    });
  });

  // ── getMyGang ────────────────────────────────────────────

  describe("getMyGang", () => {
    it("returns null when not in a gang", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      const result = await getMyGang(1);
      expect(result).toBeNull();
    });

    it("returns gang and members when in a gang", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{
            id: 1, name: "Sinners", tag: "SIN",
            description: "", leader_id: 1,
            bank: 0, respect: 0, created_at: "", role: "leader",
          }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [
            { id: 1, user_id: 1, role: "leader",  joined_at: "", username: "user1" },
            { id: 2, user_id: 2, role: "member",  joined_at: "", username: "user2" },
          ],
          rowCount: 2,
        } as never);

      const result = await getMyGang(1);
      expect(result).not.toBeNull();
      expect(result!.members).toHaveLength(2);
      expect(result!.gang.name).toBe("Sinners");
    });
  });

  // ── getGangs ─────────────────────────────────────────────

  describe("getGangs", () => {
    it("returns all gangs ordered by respect", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 1, name: "Top", tag: "TOP", member_count: "10" }],
        rowCount: 1,
      } as never);
      const gangs = await getGangs();
      expect(gangs).toHaveLength(1);
      expect(gangs[0]!.name).toBe("Top");
    });

    it("returns empty array when no gangs", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      const gangs = await getGangs();
      expect(gangs).toHaveLength(0);
    });
  });

  // ── join ─────────────────────────────────────────────────

  describe("join", () => {
    it("joins gang when not already a member", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [{ id: 1 }], rowCount: 1 } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);
      await expect(join(1, 2)).resolves.not.toThrow();
    });

    it("throws ConflictError if already in a gang", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [{ id: 5 }], rowCount: 1,
      } as never);
      await expect(join(1, 2)).rejects.toThrow(ConflictError);
    });

    it("throws NotFoundError when gang does not exist", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
      await expect(join(99, 2)).rejects.toThrow(NotFoundError);
    });
  });

  // ── leave ────────────────────────────────────────────────

  describe("leave", () => {
    it("removes regular member without touching gang", async () => {
      // member query → delete → (role != leader so done)
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ gang_id: 1, role: "member" }], rowCount: 1,
        })
        .mockResolvedValueOnce({ rowCount: 1 });

      await expect(leave(1)).resolves.not.toThrow();
      // Should NOT query for next leader
      expect(mocks.mockClientQuery).toHaveBeenCalledTimes(2);
    });

    it("dissolves gang when leader is last member", async () => {
      // member query → delete → find next member (empty) → delete gang
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ gang_id: 1, role: "leader" }], rowCount: 1,
        })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })   // no next member
        .mockResolvedValueOnce({ rowCount: 1 });             // delete gang

      await expect(leave(1)).resolves.not.toThrow();
      expect(mocks.mockClientQuery).toHaveBeenCalledTimes(4);
    });

    it("promotes oldest member when leader leaves and others remain", async () => {
      // member query → delete → find next member → promote → update gangs
      mocks.mockClientQuery
        .mockResolvedValueOnce({
          rows: [{ gang_id: 1, role: "leader" }], rowCount: 1,
        })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ user_id: 2 }], rowCount: 1,
        })
        .mockResolvedValueOnce({ rowCount: 1 })   // promote member
        .mockResolvedValueOnce({ rowCount: 1 });   // update gangs leader_id

      await expect(leave(1)).resolves.not.toThrow();

      // Check that promotion query ran
      expect(mocks.mockClientQuery).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE gang_members SET role = 'leader'"),
        [1, 2]
      );
      // Check that gangs table was updated
      expect(mocks.mockClientQuery).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE gangs SET leader_id"),
        [1, 2]
      );
    });

    it("throws NotFoundError when user is not in a gang", async () => {
      mocks.mockClientQuery.mockResolvedValueOnce({
        rows: [], rowCount: 0,
      });
      await expect(leave(99)).rejects.toThrow(NotFoundError);
    });
  });

  // ── kick ─────────────────────────────────────────────────

  describe("kick", () => {
    it("kicks a member when caller is leader", async () => {
      vi.mocked(pool.query)
        .mockResolvedValueOnce({
          rows: [{ gang_id: 1 }], rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rowCount: 1 } as never);

      await expect(kick(1, 2)).resolves.not.toThrow();
    });

    it("throws ValidationError if not a leader", async () => {
      vi.mocked(pool.query).mockResolvedValueOnce({
        rows: [], rowCount: 0,
      } as never);
      await expect(kick(1, 2)).rejects.toThrow(ValidationError);
    });
  });
});
