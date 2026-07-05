/* eslint-disable camelcase */

/**
 * Migration: final gym prices + unlocks + stat thresholds
 *
 * IMPORTANT:
 * - energy_threshold = unlock energy requirement for normal gyms
 * - stat_threshold   = stat requirement for special gyms
 */

const BRONZE = [
  { n: 1,  cost: 0,        unlock: 0    },
  { n: 2,  cost: 250000,   unlock: 100  },
  { n: 3,  cost: 500000,   unlock: 250  },
  { n: 4,  cost: 900000,   unlock: 500  },
  { n: 5,  cost: 1500000,  unlock: 1000 },
  { n: 6,  cost: 2400000,  unlock: 1500 },
  { n: 7,  cost: 3700000,  unlock: 2000 },
  { n: 8,  cost: 5300000,  unlock: 2750 },
  { n: 9,  cost: 7200000,  unlock: 3500 },
  { n: 10, cost: 9500000,  unlock: 4500 },
];

const SILVER = [
  { n: 1,  cost: 13000000, unlock: 6500  },
  { n: 2,  cost: 17000000, unlock: 6750  },
  { n: 3,  cost: 22000000, unlock: 7250  },
  { n: 4,  cost: 28000000, unlock: 8000  },
  { n: 5,  cost: 35000000, unlock: 9500  },
  { n: 6,  cost: 43000000, unlock: 11000 },
  { n: 7,  cost: 52000000, unlock: 13000 },
  { n: 8,  cost: 63000000, unlock: 15500 },
  { n: 9,  cost: 75000000, unlock: 18500 },
  { n: 10, cost: 89000000, unlock: 22000 },
];

const DIAMOND = [
  { n: 1,  cost: 105000000, unlock: 25000 },
  { n: 2,  cost: 124000000, unlock: 26000 },
  { n: 3,  cost: 146000000, unlock: 28000 },
  { n: 4,  cost: 172000000, unlock: 31500 },
  { n: 5,  cost: 203000000, unlock: 37000 },
  { n: 6,  cost: 240000000, unlock: 43000 },
  { n: 7,  cost: 284000000, unlock: 51000 },
  { n: 8,  cost: 336000000, unlock: 61000 },
  { n: 9,  cost: 398000000, unlock: 73000 },
  { n: 10, cost: 472000000, unlock: 87000 },
];

const PLATINUM = [
  { n: 1,  cost: 560000000,  unlock: 91000  },
  { n: 2,  cost: 640000000,  unlock: 95000  },
  { n: 3,  cost: 710000000,  unlock: 102000 },
  { n: 4,  cost: 770000000,  unlock: 115000 },
  { n: 5,  cost: 820000000,  unlock: 135000 },
  { n: 6,  cost: 865000000,  unlock: 157000 },
  { n: 7,  cost: 905000000,  unlock: 186000 },
  { n: 8,  cost: 940000000,  unlock: 222000 },
  { n: 9,  cost: 970000000,  unlock: 265000 },
  { n: 10, cost: 1000000000, unlock: 317000 },
];

exports.up = (pgm) => {
  // Add stat_threshold for special gyms
  pgm.addColumns("gyms", {
    stat_threshold: {
      type: "bigint",
      notNull: true,
      default: 0,
    },
  });

  // NORMAL GYMS: prices + unlock energy
  for (const g of BRONZE) {
    pgm.sql(`
      UPDATE gyms
      SET subscription_cost = ${g.cost},
          energy_threshold  = ${g.unlock},
          stat_threshold    = 0
      WHERE tier = 1 AND gym_number = ${g.n}
    `);
  }

  for (const g of SILVER) {
    pgm.sql(`
      UPDATE gyms
      SET subscription_cost = ${g.cost},
          energy_threshold  = ${g.unlock},
          stat_threshold    = 0
      WHERE tier = 2 AND gym_number = ${g.n}
    `);
  }

  for (const g of DIAMOND) {
    pgm.sql(`
      UPDATE gyms
      SET subscription_cost = ${g.cost},
          energy_threshold  = ${g.unlock},
          stat_threshold    = 0
      WHERE tier = 3 AND gym_number = ${g.n}
    `);
  }

  for (const g of PLATINUM) {
    pgm.sql(`
      UPDATE gyms
      SET subscription_cost = ${g.cost},
          energy_threshold  = ${g.unlock},
          stat_threshold    = 0
      WHERE tier = 4 AND gym_number = ${g.n}
    `);
  }

  // SPECIAL GYMS 41-48
  // Gym 1 of each pair = 1b + 100M stat requirement
  // Gym 2 of each pair = 1.5b + 10B stat requirement

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1000000000,
        energy_threshold  = 0,
        stat_threshold    = 100000000,
        special_stat      = 'strength',
        invite_only       = FALSE
    WHERE id = 41
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1500000000,
        energy_threshold  = 0,
        stat_threshold    = 10000000000,
        special_stat      = 'strength',
        invite_only       = FALSE
    WHERE id = 42
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1000000000,
        energy_threshold  = 0,
        stat_threshold    = 100000000,
        special_stat      = 'defense',
        invite_only       = FALSE
    WHERE id = 43
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1500000000,
        energy_threshold  = 0,
        stat_threshold    = 10000000000,
        special_stat      = 'defense',
        invite_only       = FALSE
    WHERE id = 44
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1000000000,
        energy_threshold  = 0,
        stat_threshold    = 100000000,
        special_stat      = 'speed',
        invite_only       = FALSE
    WHERE id = 45
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1500000000,
        energy_threshold  = 0,
        stat_threshold    = 10000000000,
        special_stat      = 'speed',
        invite_only       = FALSE
    WHERE id = 46
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1000000000,
        energy_threshold  = 0,
        stat_threshold    = 100000000,
        special_stat      = 'dexterity',
        invite_only       = FALSE
    WHERE id = 47
  `);

  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 1500000000,
        energy_threshold  = 0,
        stat_threshold    = 10000000000,
        special_stat      = 'dexterity',
        invite_only       = FALSE
    WHERE id = 48
  `);

  // Gym 49 — The Nexus
  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 2000000000,
        energy_threshold  = 0,
        stat_threshold    = 0,
        special_stat      = NULL,
        invite_only       = FALSE
    WHERE id = 49
  `);

  // Gym 50 — The Inner Circle
  pgm.sql(`
    UPDATE gyms
    SET subscription_cost = 0,
        energy_threshold  = 0,
        stat_threshold    = 0,
        special_stat      = NULL,
        invite_only       = TRUE
    WHERE id = 50
  `);
};

exports.down = (pgm) => {
  pgm.dropColumns("gyms", ["stat_threshold"]);
};
