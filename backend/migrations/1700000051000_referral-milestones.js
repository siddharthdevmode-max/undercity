/* eslint-disable camelcase */

/**
 * Migration: referral milestone rewards
 * 
 * Referrers get tier status when referred player hits level milestones.
 * Level 5-60 (every 5): 7 days citizen
 * Level 65-100 (every 5): 7 days contributor
 */

exports.up = (pgm) => {
  pgm.createTable("referral_milestones", {
    id:           { type: "bigserial",    primaryKey: true },
    referral_id:  { type: "integer",      notNull: true, references: "referrals" },
    referrer_id:  { type: "integer",      notNull: true, references: "users" },
    referred_id:  { type: "integer",      notNull: true, references: "users" },
    level_reached: { type: "integer",     notNull: true },
    reward_type:  { type: "varchar(20)",  notNull: true }, // 'citizen' or 'contributor'
    reward_days:  { type: "integer",      notNull: true, default: 7 },
    granted_at:   { type: "timestamptz",  notNull: true, default: pgm.func("NOW()") },
  });

  pgm.createIndex("referral_milestones", ["referral_id", "level_reached"], {
    unique: true,
    name: "idx_referral_milestone_unique",
  });

  pgm.createIndex("referral_milestones", "referrer_id", {
    name: "idx_referral_milestone_referrer",
  });
};

exports.down = (pgm) => {
  pgm.dropTable("referral_milestones");
};
