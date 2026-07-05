/* eslint-disable camelcase */

/**
 * Migration: fix pvp_attacks result constraint
 * 
 * Old names:  attacker_win, target_win, mugged, hospitalized, stalemate
 * New names:  win, loss, mug, hospitalise, claim, stalemate
 * 
 * Reason: matches final game design language.
 * 'claim' is new — fulfills headhunt contracts via attack.
 */

exports.up = (pgm) => {
  // Drop old constraint
  pgm.dropConstraint("pvp_attacks", "pvp_attacks_result_check");

  // Rename existing result values
  pgm.sql(`
    UPDATE pvp_attacks SET result = 'win'        WHERE result = 'attacker_win';
    UPDATE pvp_attacks SET result = 'loss'       WHERE result = 'target_win';
    UPDATE pvp_attacks SET result = 'mug'        WHERE result = 'mugged';
    UPDATE pvp_attacks SET result = 'hospitalise' WHERE result = 'hospitalized';
  `);

  // Add new constraint with correct names
  pgm.addConstraint("pvp_attacks", "pvp_attacks_result_check",
    `CHECK (result IN ('win','loss','mug','hospitalise','claim','stalemate'))`
  );
};

exports.down = (pgm) => {
  pgm.dropConstraint("pvp_attacks", "pvp_attacks_result_check");

  pgm.sql(`
    UPDATE pvp_attacks SET result = 'attacker_win'  WHERE result = 'win';
    UPDATE pvp_attacks SET result = 'target_win'    WHERE result = 'loss';
    UPDATE pvp_attacks SET result = 'mugged'        WHERE result = 'mug';
    UPDATE pvp_attacks SET result = 'hospitalized'  WHERE result = 'hospitalise';
    DELETE FROM pvp_attacks                         WHERE result = 'claim';
  `);

  pgm.addConstraint("pvp_attacks", "pvp_attacks_result_check",
    `CHECK (result IN ('attacker_win','target_win','mugged','hospitalized','stalemate'))`
  );
};
