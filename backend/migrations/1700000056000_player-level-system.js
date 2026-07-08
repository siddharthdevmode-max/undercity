/* eslint-disable camelcase */

/**
 * Migration: player level system
 * 
 * Adds total_xp BIGINT to users table.
 * Level is calculated from total_xp using calcLevel().
 * Display level capped at 100.
 * True level (uncapped) used for leaderboard only.
 */

exports.up = (pgm) => {
  pgm.addColumns("users", {
    total_xp: {
      type: "bigint",
      notNull: true,
      default: 0,
    },
  });

  pgm.createIndex("users", "total_xp", {
    name: "idx_users_total_xp",
    where: "deleted_at IS NULL",
  });

  // Set initial XP based on current level
  // level^2.5 * 250 = approximate XP for that level
  pgm.sql(`
    UPDATE users
    SET total_xp = FLOOR(250 * POWER(level::float, 2.5))
    WHERE deleted_at IS NULL AND level > 1
  `);
};

exports.down = (pgm) => {
  pgm.dropColumns("users", ["total_xp"]);
};
