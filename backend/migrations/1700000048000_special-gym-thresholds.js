/* eslint-disable camelcase */

/**
 * Migration: set correct stat thresholds for special gyms
 * 
 * Per game design:
 * SP tier 1 (gym 41,43,45,47): requires 100M in matching stat + all diamond gyms
 * SP tier 2 (gym 42,44,46,48): requires 10B in matching stat + all platinum gyms
 * The Nexus (49): requires owning all 48 standard gyms (checked in code)
 * The Inner Circle (50): invite_only (monthly lottery)
 */

exports.up = (pgm) => {
  // SP tier 1: 100M stat requirement
  pgm.sql("UPDATE gyms SET energy_threshold = 100000000 WHERE id IN (41, 43, 45, 47)");
  
  // SP tier 2: 10B stat requirement
  pgm.sql("UPDATE gyms SET energy_threshold = 10000000000 WHERE id IN (42, 44, 46, 48)");
  
  // The Nexus: no stat threshold (checked in code via gym ownership)
  pgm.sql("UPDATE gyms SET energy_threshold = 0 WHERE id = 49");
  
  // The Inner Circle: invite_only already true, no threshold
  pgm.sql("UPDATE gyms SET energy_threshold = 0 WHERE id = 50");
};

exports.down = (pgm) => {
  pgm.sql("UPDATE gyms SET energy_threshold = 0 WHERE id IN (41,42,43,44,45,46,47,48,49,50)");
};
