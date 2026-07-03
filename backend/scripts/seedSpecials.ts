import { pool } from "../src/config/database";

interface SpecialSeed {
  crimeKey: string;
  title: string;
  description: string;
  rewardMoney: number;
  rewardCredits: number;
  unlockCrimeLevel: number;
}

const specials: SpecialSeed[] = [
  {
    crimeKey: "beg_for_change",
    title: "Generous Businessman",
    description: "A wealthy businessman took pity on you and handed you a $100 bill.",
    rewardMoney: 100,
    rewardCredits: 5,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "beg_for_change",
    title: "Lost Wallet",
    description: "You found a wallet on the ground while begging. No ID inside, but $250 in cash.",
    rewardMoney: 250,
    rewardCredits: 10,
    unlockCrimeLevel: 5,
  },
  {
    crimeKey: "beg_for_change",
    title: "Street Performer's Tip",
    description: "A street performer shared their earnings with you. You got $500.",
    rewardMoney: 500,
    rewardCredits: 25,
    unlockCrimeLevel: 15,
  },
  {
    crimeKey: "pickpocket",
    title: "Diamond Ring",
    description: "You lifted a wallet and found a diamond ring tucked inside. Pawned it for $800.",
    rewardMoney: 800,
    rewardCredits: 15,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "pickpocket",
    title: "Crypto Whale's Phone",
    description: "The phone you snatched was unlocked with a crypto wallet. Transferred $1,500 before they noticed.",
    rewardMoney: 1500,
    rewardCredits: 30,
    unlockCrimeLevel: 10,
  },
  {
    crimeKey: "pickpocket",
    title: "Undercover Cop's Badge",
    description: "You pickpocketed an undercover cop and got their badge. Sold it to a crime boss for $3,000.",
    rewardMoney: 3000,
    rewardCredits: 50,
    unlockCrimeLevel: 25,
  },
  {
    crimeKey: "shoplift",
    title: "Rare Collectible",
    description: "You accidentally grabbed a rare collectible worth $600.",
    rewardMoney: 600,
    rewardCredits: 12,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "shoplift",
    title: "Designer Watch",
    description: "Hidden behind cheap watches was a Rolex. Fenced it for $2,000.",
    rewardMoney: 2000,
    rewardCredits: 35,
    unlockCrimeLevel: 12,
  },
  {
    crimeKey: "shoplift",
    title: "Store Safe Code",
    description: "You overheard the manager's safe code while hiding. Came back at night and grabbed $5,000.",
    rewardMoney: 5000,
    rewardCredits: 75,
    unlockCrimeLevel: 30,
  },
  {
    crimeKey: "vandalize_property",
    title: "Street Cred",
    description: "Your graffiti tag went viral. A local gang paid you $300 to tag their territory.",
    rewardMoney: 300,
    rewardCredits: 20,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "vandalize_property",
    title: "Art Collector",
    description: "A quirky art collector saw your work and bought the whole wall section for $1,200.",
    rewardMoney: 1200,
    rewardCredits: 40,
    unlockCrimeLevel: 10,
  },
  {
    crimeKey: "vandalize_property",
    title: "Insurance Scam Partner",
    description: "The building owner caught you but offered a deal. Cut: $4,000.",
    rewardMoney: 4000,
    rewardCredits: 60,
    unlockCrimeLevel: 25,
  },
  {
    crimeKey: "snatching",
    title: "Gold Chain",
    description: "That chain you snatched? Solid gold. Pawned it for $700.",
    rewardMoney: 700,
    rewardCredits: 15,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "snatching",
    title: "Celebrity's Bag",
    description: "You snatched a bag from a minor celebrity. Sold the story and contents for $2,500.",
    rewardMoney: 2500,
    rewardCredits: 45,
    unlockCrimeLevel: 12,
  },
  {
    crimeKey: "snatching",
    title: "Briefcase Full of Cash",
    description: "That briefcase had $8,000 cash and some documents you burned.",
    rewardMoney: 8000,
    rewardCredits: 100,
    unlockCrimeLevel: 35,
  },
  {
    crimeKey: "burglary",
    title: "Hidden Safe",
    description: "Behind a painting, you found a wall safe. Cracked it — $3,000 in cash and gold coins.",
    rewardMoney: 3000,
    rewardCredits: 50,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "burglary",
    title: "Drug Dealer's Stash",
    description: "Turns out you robbed a dealer's place. Found $10,000 and product you flipped fast.",
    rewardMoney: 10000,
    rewardCredits: 100,
    unlockCrimeLevel: 20,
  },
  {
    crimeKey: "street_drug_deal",
    title: "Repeat Customer",
    description: "Your buyer loved the product and bought double. Made $2,500 in one deal.",
    rewardMoney: 2500,
    rewardCredits: 40,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "street_drug_deal",
    title: "Cartel Connection",
    description: "A cartel scout noticed your hustle. Offered you a one-time deal worth $8,000.",
    rewardMoney: 8000,
    rewardCredits: 80,
    unlockCrimeLevel: 25,
  },
  {
    crimeKey: "hacking",
    title: "Corporate Secrets",
    description: "You stumbled onto trade secrets. A rival company paid $15,000 for the data.",
    rewardMoney: 15000,
    rewardCredits: 150,
    unlockCrimeLevel: 0,
  },
  {
    crimeKey: "hacking",
    title: "Crypto Wallet Drain",
    description: "Found an unsecured hot wallet. Drained $50,000 in crypto before they noticed.",
    rewardMoney: 50000,
    rewardCredits: 300,
    unlockCrimeLevel: 30,
  },
  {
    crimeKey: "armed_robbery",
    title: "Manager's Secret Stash",
    description: "The manager begged you not to check under the counter. You did. $40,000 in a duffel bag.",
    rewardMoney: 40000,
    rewardCredits: 200,
    unlockCrimeLevel: 10,
  },
  {
    crimeKey: "bank_heist",
    title: "Safety Deposit Jackpot",
    description: "One of the safety deposit boxes had bearer bonds worth $250,000. Untraceable.",
    rewardMoney: 250000,
    rewardCredits: 500,
    unlockCrimeLevel: 25,
  },
];

async function seedSpecials(): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const colResult = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'crime_specials'`
    );
    const columns = new Set(
      colResult.rows.map((r: { column_name: string }) => r.column_name)
    );
    const creditCol = columns.has("reward_credits") ? "reward_credits" : "reward_points";

    let inserted = 0;
    let skipped = 0;

    for (const special of specials) {
      const crimeResult = await client.query(
        `SELECT id FROM crimes WHERE crime_key = $1 LIMIT 1`,
        [special.crimeKey]
      );

      if (crimeResult.rows.length === 0) {
        console.log(`Crime not found: ${special.crimeKey}`);
        skipped++;
        continue;
      }

      const crimeId = crimeResult.rows[0].id;

      const existing = await client.query(
        `SELECT id FROM crime_specials WHERE crime_id = $1 AND title = $2 LIMIT 1`,
        [crimeId, special.title]
      );

      if (existing.rows.length > 0) {
        skipped++;
        continue;
      }

      await client.query(
        `INSERT INTO crime_specials (
          crime_id, title, description,
          reward_money, ${creditCol},
          unlock_crime_level, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [
          crimeId,
          special.title,
          special.description,
          special.rewardMoney,
          special.rewardCredits,
          special.unlockCrimeLevel,
        ]
      );

      inserted++;
    }

    await client.query("COMMIT");

    console.log(`Specials seeding completed — inserted: ${inserted}, skipped: ${skipped}`);

    const countResult = await client.query(`
      SELECT c.name, COUNT(cs.id)::int AS special_count
      FROM crimes c
      LEFT JOIN crime_specials cs ON cs.crime_id = c.id
      GROUP BY c.id, c.name
      ORDER BY c.tier, c.id
    `);

    for (const row of countResult.rows) {
      console.log(`   ${row.name}: ${row.special_count}`);
    }

  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Seeding failed:", error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

seedSpecials();
