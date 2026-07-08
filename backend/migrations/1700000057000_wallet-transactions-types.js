/* eslint-disable camelcase */

/**
 * Migration: add type constraint to wallet_transactions
 * and clean up bank_transactions to bank ops only
 */

exports.up = (pgm) => {
  pgm.addConstraint("wallet_transactions", "wallet_transactions_type_check",
    `CHECK (type IN (
      'transfer_in', 'transfer_out', 'wire_fee',
      'crime_reward', 'crime_penalty',
      'attack_reward', 'attack_loss',
      'market_sale', 'market_purchase',
      'job_pay', 'property_income',
      'casino_win', 'casino_loss',
      'headhunt_place', 'headhunt_claim',
      'referral_bonus', 'item_use',
      'admin_adjust', 'upkeep',
      'contract_pay', 'credit_purchase',
      'mission_reward'
    ))`
  );
};

exports.down = (pgm) => {
  pgm.dropConstraint("wallet_transactions", "wallet_transactions_type_check");
};
