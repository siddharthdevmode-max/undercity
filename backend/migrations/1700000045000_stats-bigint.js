/* eslint-disable camelcase */

/**
 * Migration: stats columns INTEGER → BIGINT
 * 
 * Reason: game design targets 10B stat values.
 * INTEGER max is ~2.1B. BIGINT max is ~9.2 quintillion.
 * 
 * Blueprint: Economy operations always use BIGINT for money.
 * Stat values follow the same rule.
 */

exports.up = (pgm) => {
  pgm.alterColumn("users", "strength",  { type: "bigint", notNull: true, default: 0 });
  pgm.alterColumn("users", "speed",     { type: "bigint", notNull: true, default: 0 });
  pgm.alterColumn("users", "defense",   { type: "bigint", notNull: true, default: 0 });
  pgm.alterColumn("users", "dexterity", { type: "bigint", notNull: true, default: 0 });
};

exports.down = (pgm) => {
  pgm.alterColumn("users", "strength",  { type: "integer", notNull: true, default: 0 });
  pgm.alterColumn("users", "speed",     { type: "integer", notNull: true, default: 0 });
  pgm.alterColumn("users", "defense",   { type: "integer", notNull: true, default: 0 });
  pgm.alterColumn("users", "dexterity", { type: "integer", notNull: true, default: 0 });
};
