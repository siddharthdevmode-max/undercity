/* eslint-disable camelcase */

/**
 * Migration: drop orphan tables
 * 
 * These tables are empty and no longer part of the game design:
 * - church_confessions (removed from Pillar system)
 * - city_weekly_schedule (replaced by general calendar events)
 * - friends (replaced by player_relationships)
 * - slow_queries (was a debug tool, not needed in schema)
 * - training_injuries (gym injury system not being built)
 */

exports.up = (pgm) => {
  pgm.dropTable("church_confessions",   { ifExists: true });
  pgm.dropTable("city_weekly_schedule", { ifExists: true });
  pgm.dropTable("friends",              { ifExists: true });
  pgm.dropTable("slow_queries",         { ifExists: true });
  pgm.dropTable("training_injuries",    { ifExists: true });
};

exports.down = (pgm) => {
  // These tables are intentionally not restored
  // They were orphaned from removed/changed systems
  pgm.sql("-- orphan tables not restored intentionally");
};
