/* eslint-disable camelcase */

/**
 * Migration placeholder.
 *
 * Original version attempted to store 10B in gyms.energy_threshold,
 * which is an INTEGER column and caused overflow.
 *
 * The final design now uses:
 *   - energy_threshold = unlock energy requirement for normal gyms
 *   - stat_threshold   = BIGINT stat requirement for special gyms
 *
 * That logic is implemented in:
 *   1700000050000_gym-final-prices-and-unlocks.js
 *
 * This migration is intentionally a no-op so historical ordering remains stable.
 */

exports.up = () => {};
exports.down = () => {};
