/* eslint-disable camelcase */

/**
 * Migration: add intra-tier progression to gain_multiplier
 * 
 * Gym #1 in each tier = base multiplier
 * Gym #10 in each tier = 1.4x the base
 * Linear interpolation between them.
 */

exports.up = (pgm) => {
  const tiers = [
    { tier: 1, base: 1.000, top: 1.400 },
    { tier: 2, base: 1.500, top: 2.100 },
    { tier: 3, base: 2.250, top: 3.150 },
    { tier: 4, base: 3.375, top: 4.725 },
    // tier 5 stays at 5.0 flat (special gyms are already differentiated)
  ];

  for (const t of tiers) {
    for (let i = 1; i <= 10; i++) {
      const mult = (t.base + (t.top - t.base) * ((i - 1) / 9)).toFixed(3);
      pgm.sql(
        "UPDATE gyms SET gain_multiplier = " + mult +
        " WHERE tier = " + t.tier + " AND gym_number = " + i
      );
    }
  }
};

exports.down = (pgm) => {
  pgm.sql("UPDATE gyms SET gain_multiplier = 1.000 WHERE tier = 1");
  pgm.sql("UPDATE gyms SET gain_multiplier = 1.500 WHERE tier = 2");
  pgm.sql("UPDATE gyms SET gain_multiplier = 2.250 WHERE tier = 3");
  pgm.sql("UPDATE gyms SET gain_multiplier = 3.375 WHERE tier = 4");
};
