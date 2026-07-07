/* eslint-disable camelcase */

exports.up = (pgm) => {
  // 1. Create wallet_transactions table
  pgm.createTable("wallet_transactions", {
    id:             { type: "bigserial",    primaryKey: true },
    user_id:        { type: "integer",      notNull: true, references: "users" },
    type:           { type: "varchar(30)",  notNull: true },
    amount:         { type: "bigint",       notNull: true },
    balance_before: { type: "bigint",       notNull: true },
    balance_after:  { type: "bigint",       notNull: true },
    reference_type: { type: "varchar(30)" },
    reference_id:   { type: "varchar(100)" },
    description:    { type: "text" },
    created_at:     { type: "timestamptz",  notNull: true, default: pgm.func("NOW()") },
  });

  pgm.createIndex("wallet_transactions", "user_id");
  pgm.createIndex("wallet_transactions", "type");
  pgm.createIndex("wallet_transactions", "created_at");

  // 2. Fix City Bank flags (1 per week)
  // Week 1: London ONLY
  pgm.sql("UPDATE cities SET has_bank = FALSE WHERE week_group = 1");
  pgm.sql("UPDATE cities SET has_bank = TRUE WHERE name = 'London'");

  // Week 2: Bangkok ONLY (already true, but clean up others)
  pgm.sql("UPDATE cities SET has_bank = FALSE WHERE week_group = 2");
  pgm.sql("UPDATE cities SET has_bank = TRUE WHERE name = 'Bangkok'");

  // Week 3: Amsterdam
  pgm.sql("UPDATE cities SET has_bank = FALSE WHERE week_group = 3");
  pgm.sql("UPDATE cities SET has_bank = TRUE WHERE name = 'Amsterdam'");

  // Week 4: Hong Kong
  pgm.sql("UPDATE cities SET has_bank = FALSE WHERE week_group = 4");
  pgm.sql("UPDATE cities SET has_bank = TRUE WHERE name = 'Hong Kong'");

  // 3. Rename and Link Overseas Banks to their permanent cities
  // Bank IDs based on your previous SELECT: 1, 2, 3, 4
  const banks = [
    { id: 2, name: "Sterling Underground Vault", city: "London" },
    { id: 1, name: "Mekong Offshore Reserve",    city: "Bangkok" },
    { id: 3, name: "Canal Street Deposits",      city: "Amsterdam" },
    { id: 4, name: "Dragon Harbour Holdings",    city: "Hong Kong" }
  ];

  for (const b of banks) {
    pgm.sql(`
      UPDATE overseas_banks 
      SET name = '${b.name}', 
          city_ids = ARRAY[(SELECT id FROM cities WHERE name = '${b.city}')] 
      WHERE id = ${b.id}
    `);
  }
};

exports.down = (pgm) => {
  pgm.dropTable("wallet_transactions");
};
