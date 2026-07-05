/* eslint-disable camelcase */

/**
 * Migration: gym tier name mapping + attack hospital times
 * 
 * Gym tiers 1-5 map to:
 *   1 = Bronze, 2 = Silver, 3 = Diamond, 4 = Platinum, 5 = Special
 * 
 * Add tier_name column for display.
 * Add hospital_minutes to pvp_attacks for time tracking.
 */

exports.up = (pgm) => {
  // Add tier_name display column to gyms
  pgm.addColumns("gyms", {
    tier_name: {
      type: "varchar(20)",
      notNull: true,
      default: "Bronze",
    },
    is_abroad: {
      type: "boolean",
      notNull: true,
      default: false,
    },
  });

  // Set tier names based on tier number
  pgm.sql(`
    UPDATE gyms SET tier_name = 'Bronze'   WHERE tier = 1;
    UPDATE gyms SET tier_name = 'Silver'   WHERE tier = 2;
    UPDATE gyms SET tier_name = 'Diamond'  WHERE tier = 3;
    UPDATE gyms SET tier_name = 'Platinum' WHERE tier = 4;
    UPDATE gyms SET tier_name = 'Special'  WHERE tier = 5;
  `);

  // Add hospital_minutes to pvp_attacks
  pgm.addColumns("pvp_attacks", {
    hospital_minutes: {
      type: "integer",
      notNull: true,
      default: 0,
    },
    outcome_chosen: {
      type: "varchar(20)",
      notNull: false,
    },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("gyms", ["tier_name", "is_abroad"]);
  pgm.dropColumns("pvp_attacks", ["hospital_minutes", "outcome_chosen"]);
};
