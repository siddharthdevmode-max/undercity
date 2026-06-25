import { pool } from "../config/database";

export interface LeaderboardEntry {
  rank:     number;
  id:       number;
  username: string;
  level:    number;
  value:    number;
}

type LeaderboardType = "level" | "money" | "crimes" | "points";

const ORDER_MAP: Record<LeaderboardType, string> = {
  level:  "u.level DESC, u.points DESC",
  money:  "u.money DESC",
  points: "u.points DESC",
  crimes: "cp.total_crimes DESC",
};

const VALUE_COL_MAP: Record<LeaderboardType, string> = {
  level:  "u.level",
  money:  "u.money",
  points: "u.points",
  crimes: "cp.total_crimes",
};

export async function getLeaderboard(
  type:   LeaderboardType,
  limit  = 20,
  offset = 0
): Promise<{ entries: LeaderboardEntry[]; total: number }> {
  if (!ORDER_MAP[type]) {
    type = "level";
  }

  const orderCol = ORDER_MAP[type]!;
  const valueCol = VALUE_COL_MAP[type]!;

  const joinClause = type === "crimes"
    ? `JOIN (
         SELECT user_id, SUM(attempts) AS total_crimes
         FROM user_crime_progress
         GROUP BY user_id
       ) cp ON cp.user_id = u.id`
    : "";

  const [countR, rowsR] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM users u
       ${type === "crimes" ? joinClause : ""}
       WHERE u.deleted_at IS NULL`
    ),
    pool.query(
      `SELECT u.id, u.username, u.level, ${valueCol} AS value
       FROM users u ${joinClause}
       WHERE u.deleted_at IS NULL
       ORDER BY ${orderCol}
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
  ]);

  const entries: LeaderboardEntry[] = rowsR.rows.map(
    (row: Record<string, unknown>, i: number) => ({
      rank:     offset + i + 1,
      id:       row["id"]       as number,
      username: row["username"] as string,
      level:    row["level"]    as number,
      value:    Number(row["value"] ?? 0),
    })
  );

  return { entries, total: countR.rows[0]?.total ?? 0 };
}
