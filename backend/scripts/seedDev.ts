import pg from "pg";
import crypto from "crypto";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

const POOL_SIZE = 10;
const TOTAL_USERS = 250;
const TOTAL_GANGS = 6;

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgresql://postgres:securepassword123@localhost:5432/undercity",
  max: POOL_SIZE,
});

interface Crime {
  id: number;
  crime_key: string;
  tier: number;
}

interface Item {
  id: number;
  category: string;
}

interface Job {
  id: number;
  name: string;
}

interface Property {
  id: number;
  name: string;
}

interface City {
  id: number;
  name: string;
}

const FIRST_NAMES = [
  "Shadow", "Viper", "Cipher", "Blade", "Ghost", "Raven", "Fang", "Wraith",
  "Neon", "Pixel", "Byte", "Hash", "Null", "Root", "Proxy", "Flux",
  "Lunar", "Solar", "Echo", "Axel", "Jade", "Onyx", "Ruby", "Sage",
  "Kane", "Rex", "Zane", "Cole", "Jett", "Finn", "Ash", "Ivy",
  "Mace", "Slade", "Orion", "Nova", "Kai", "Ryo", "Zero", "Ace",
];

const LAST_NAMES = [
  "Stryker", "Rogue", "Havoc", "Fury", "Storm", "Blitz", "Creed", "Dusk",
  "Xavier", "Knox", "Vex", "Grimm", "Spectre", "Reaper", "Warden", "Shade",
  "Void", "Cipher", "Phantom", "Saber", "Blaze", "Frost", "Thorn", "Wolfe",
  "Cross", "Drake", "Pierce", "Vance", "Stone", "Steele", "Fox", "Wolf",
];

const EMAIL_DOMAINS = [
  "shadowmail.net", "darkweb.io", "cipherspace.com", "neondrop.org",
  "pixelhost.net", "voidmail.com", "cyberpost.io", "datastorm.net",
  "quantumlink.org", "securimail.com",
];

const GANG_NAMES = [
  { name: "Nightfall Syndicate", tag: "NFS" },
  { name: "Crimson Vipers", tag: "CVIP" },
  { name: "Shadow Reapers", tag: "SREP" },
  { name: "Neon Dragons", tag: "DRGN" },
  { name: "Iron Fists", tag: "IRON" },
  { name: "Phantom Crew", tag: "PHNT" },
];

const GANG_DESCRIPTIONS = [
  "Masters of the night, controlling the black market since day one.",
  "Deadly assassins with a code of honor. Strike fast, strike hard.",
  "Ancient order of thieves and spies. No contract is too dangerous.",
  "High-tech criminals ruling the neon-lit underworld.",
  "Brute force specialists. When diplomacy fails, Iron Fists prevail.",
  "Elusive operators who strike from the shadows and vanish.",
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randFloat(min: number, max: number, decimals = 2): number {
  return parseFloat((Math.random() * (max - min) + min).toFixed(decimals));
}

function generateUsername(): string {
  const first = pick(FIRST_NAMES);
  const last = pick(LAST_NAMES);
  const suffix = Math.random() > 0.5 ? String(randInt(1, 999)) : "";
  return `${first}${last}${suffix}`;
}

function generateFirebaseUid(index: number): string {
  return `seed_${String(index).padStart(4, "0")}_${crypto.randomBytes(12).toString("hex")}`;
}

async function getExistingData(): Promise<{ crimes: Crime[]; items: Item[]; jobs: Job[]; properties: Property[]; cities: City[] }> {
  const crimes = (await pool.query("SELECT id, crime_key, tier FROM crimes WHERE is_active = TRUE")).rows;
  const items = (await pool.query("SELECT id, category FROM items WHERE is_active = TRUE")).rows;
  const jobs = (await pool.query("SELECT id, name FROM jobs WHERE is_active = TRUE")).rows;
  const properties = (await pool.query("SELECT id, name FROM properties WHERE is_active = TRUE")).rows;
  const cities = (await pool.query("SELECT id, name FROM cities WHERE is_active = TRUE")).rows;
  return { crimes, items, jobs, properties, cities };
}

interface SimUser {
  firebase_uid: string;
  email: string;
  username: string;
  level: number;
  money: number;
  points: number;
  nerve: number;
  max_nerve: number;
  energy: number;
  max_energy: number;
  happiness: number;
  max_happiness: number;
  life: number;
  max_life: number;
  strength: number;
  speed: number;
  defense: number;
  dexterity: number;
  unspent_stat_points: number;
  trust_score: number;
  is_shadow_banned: boolean;
  is_hard_banned: boolean;
  total_flags: number;
  jail_until: Date | null;
  hospital_until: Date | null;
  federal_jail_until: Date | null;
  user_tier: string;
  created_at: Date;
}

function generateUser(index: number, existingUsernames: Set<string>): SimUser {
  const levelBias = Math.random();
  let level: number;
  if (levelBias < 0.4) level = randInt(1, 5);
  else if (levelBias < 0.7) level = randInt(6, 15);
  else if (levelBias < 0.9) level = randInt(16, 30);
  else level = randInt(31, 60);

  const daysAgo = randInt(1, 180);
  const created = new Date(Date.now() - daysAgo * 86400000 - randInt(0, 86400) * 1000);

  let username: string;
  do { username = generateUsername(); } while (existingUsernames.has(username.toLowerCase()));
  existingUsernames.add(username.toLowerCase());

  const isJailed = Math.random() < 0.08;
  const isHosp = Math.random() < 0.05;
  const isFedJail = Math.random() < 0.02;
  const isShadowBanned = Math.random() < 0.03;
  const isHardBanned = Math.random() < 0.01;

  const statTotal = level * randInt(3, 5) + randInt(0, level * 2);
  const strPct = randFloat(0.15, 0.4);
  const spdPct = randFloat(0.15, 0.4);
  const defPct = randFloat(0.15, 0.4);
  const dexPct = 1 - strPct - spdPct - defPct;
  const strength = Math.floor(statTotal * strPct);
  const speed = Math.floor(statTotal * spdPct);
  const defense = Math.floor(statTotal * defPct);
  const dexterity = Math.floor(statTotal * dexPct);

  const tierRoll = Math.random();
  const userTier = tierRoll < 0.7 ? "player" : tierRoll < 0.92 ? "citizen" : "contributor";

  const jailed = isJailed ? new Date(Date.now() + randInt(3600, 86400) * 1000) : null;
  const hosp = isHosp ? new Date(Date.now() + randInt(1800, 43200) * 1000) : null;
  const fedJail = isFedJail ? new Date(Date.now() + randInt(86400, 604800) * 1000) : null;

  const maxMoney = Math.max(750, level * randInt(500, 5000) + randInt(0, 50000));
  const money = Math.max(0, maxMoney - randInt(0, Math.floor(maxMoney * 0.3)));

  return {
    firebase_uid: generateFirebaseUid(index),
    email: `player${index}_${Date.now()}@${pick(EMAIL_DOMAINS)}`,
    username,
    level,
    money: BigInt(money) as unknown as number,
    points: randInt(0, Math.min(5000, level * 50)),
    nerve: randInt(10, 30),
    max_nerve: 30 + Math.floor(level / 5) * 5,
    energy: randInt(20, 100),
    max_energy: 100 + Math.floor(level / 3) * 10,
    happiness: randInt(30, 100),
    max_happiness: 100,
    life: randInt(50, 100),
    max_life: 100,
    strength, speed, defense, dexterity,
    unspent_stat_points: randInt(0, Math.min(30, level * 3)),
    trust_score: isHardBanned ? 0 : isShadowBanned ? randInt(5, 25) : randInt(50, 100),
    is_shadow_banned: isShadowBanned,
    is_hard_banned: isHardBanned,
    total_flags: isHardBanned || isShadowBanned ? randInt(3, 15) : 0,
    jail_until: jailed,
    hospital_until: hosp,
    federal_jail_until: fedJail,
    user_tier: userTier,
    created_at: created,
  };
}

async function seed(): Promise<void> {
  console.log("=== SEED: Undercity Development Database ===");
  console.log("");

  const existing = await getExistingData();
  if (existing.crimes.length === 0) {
    console.log("⚠️  No crimes found — run 'npm run seed:crimes' first.");
    console.log("   Continuing with user seeding (crimes will be skipped).");
  }
  if (existing.items.length === 0) {
    console.log("ℹ️  No items found — item-related seeding will be skipped.");
  }

  const existingUsernames = new Set<string>();
  const existingResult = await pool.query("SELECT LOWER(username) as username FROM users");
  for (const row of existingResult.rows) {
    existingUsernames.add(row.username);
  }

  const existingCount = existingResult.rows.length;
  const usersToCreate = Math.max(0, TOTAL_USERS - existingCount);
  if (usersToCreate === 0) {
    console.log(`✅ Already have ${existingCount} users — skipping user creation.`);
    return;
  }

  console.log(`Creating ${usersToCreate} simulated users...`);

  const users: SimUser[] = [];
  for (let i = 0; i < usersToCreate; i++) {
    users.push(generateUser(existingCount + i + 1, existingUsernames));
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // ── 1. Insert Users ──────────────────────────────────
    console.log("  [1/6] Inserting users...");
    for (const u of users) {
      await client.query(
        `INSERT INTO users (
          firebase_uid, email, username, level, money, points,
          nerve, max_nerve, energy, max_energy,
          happiness, max_happiness, life, max_life,
          strength, speed, defense, dexterity, unspent_stat_points,
          trust_score, is_shadow_banned, is_hard_banned, total_flags,
          jail_until, hospital_until, federal_jail_until,
          user_tier, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,NOW())
        ON CONFLICT (firebase_uid) DO NOTHING`,
        [
          u.firebase_uid, u.email, u.username, u.level, u.money, u.points,
          u.nerve, u.max_nerve, u.energy, u.max_energy,
          u.happiness, u.max_happiness, u.life, u.max_life,
          u.strength, u.speed, u.defense, u.dexterity, u.unspent_stat_points,
          u.trust_score, u.is_shadow_banned, u.is_hard_banned, u.total_flags,
          u.jail_until, u.hospital_until, u.federal_jail_until,
          u.user_tier, u.created_at,
        ]
      );
    }
    console.log(`     Inserted ${users.length} users`);

    // ── 2. Get inserted user IDs ──────────────────────────
    const result = await client.query(
      "SELECT id, firebase_uid, level, created_at, money FROM users WHERE firebase_uid LIKE 'seed_%' ORDER BY id"
    );
    const insertedUsers = result.rows;
    console.log(`  [2/6] Found ${insertedUsers.length} seed users in DB`);

    // ── 3. User Settings ──────────────────────────────────
    console.log("  [3/6] Creating user settings...");
    let settingsCount = 0;
    for (const u of insertedUsers) {
      await client.query(
        `INSERT INTO user_settings (user_id, email_notifications, show_online)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO NOTHING`,
        [u.id, Math.random() > 0.2, Math.random() > 0.1]
      );
      settingsCount++;
    }
    console.log(`     Created ${settingsCount} user settings`);

    // ── 4. Crime Progress & Bank Transactions ─────────────
    console.log("  [4/6] Creating crime progress and bank transactions...");
    let crimeProgCount = 0;
    let txCount = 0;

    for (const u of insertedUsers) {
      if (existing.crimes.length > 0) {
        const userCrimes = existing.crimes.filter(() => Math.random() < 0.6);
        for (const crime of userCrimes) {
          const attempts = randInt(0, 100);
          const successes = Math.floor(attempts * randFloat(0.4, 0.9));
          const failures = attempts - successes;
          const xp = successes * randInt(5, 50);
          await client.query(
            `INSERT INTO user_crime_progress (
              user_id, crime_id, crime_xp, crime_level, hidden_cpl,
              attempts, successes, failures, crit_failures, specials_found_count
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            ON CONFLICT (user_id, crime_id) DO NOTHING`,
            [
              u.id, crime.id, xp,
              Math.min(20, Math.floor(xp / 100)),
              randFloat(0, 50),
              attempts, successes, failures,
              Math.floor(failures * randFloat(0.01, 0.05)),
              randInt(0, Math.min(5, successes)),
            ]
          );
          crimeProgCount++;
        }
      }

      const numTxs = randInt(0, 30);
      let balance = Number(u.money);
      for (let t = 0; t < numTxs; t++) {
        const txTypes = ["deposit", "withdraw", "crime_reward", "market_sale", "market_purchase", "referral_bonus"];
        const txType = pick(txTypes);
        const amount = BigInt(randInt(100, 50000)) as unknown as number;
        const before = balance;
        const isCredit = Math.random() > 0.4;
        balance = isCredit ? balance + Number(amount) : Math.max(0, balance - Number(amount));
        const after = balance;

        await client.query(
          `INSERT INTO bank_transactions (user_id, type, amount, balance_before, balance_after, description, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            u.id, txType, amount, before, after,
            `Seed: ${txType}`,
            new Date(u.created_at.getTime() + randInt(0, 86400000 * 30)),
          ]
        );
        txCount++;
      }
    }
    console.log(`     Created ${crimeProgCount} crime progress records`);
    console.log(`     Created ${txCount} bank transactions`);

    // ── 5. Gangs ──────────────────────────────────────────
    console.log("  [5/6] Creating gangs...");
    const gangResult = await client.query("SELECT COUNT(*) as count FROM gangs");
    const gangCount = parseInt(gangResult.rows[0].count, 10);

    let newGangs = 0;
    if (gangCount < TOTAL_GANGS && insertedUsers.length >= TOTAL_GANGS) {
      for (let g = 0; g < TOTAL_GANGS - gangCount; g++) {
        const leader = insertedUsers[randInt(0, insertedUsers.length - 1)];
        await client.query(
          `INSERT INTO gangs (name, tag, description, leader_id, bank, respect, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (name) DO NOTHING`,
          [
            GANG_NAMES[g].name, GANG_NAMES[g].tag,
            GANG_DESCRIPTIONS[g],
            leader.id,
            randInt(10000, 500000),
            randInt(0, 1000),
          ]
        );
        newGangs++;
      }
      console.log(`     Created ${newGangs} new gangs`);
    } else {
      console.log(`     ${gangCount} gangs already exist — skipping`);
    }

    const allGangs = (await client.query("SELECT id, name FROM gangs")).rows;

    if (allGangs.length > 0) {
      const memberResult = await client.query("SELECT COUNT(*) as count FROM gang_members");
      const memberCount = parseInt(memberResult.rows[0].count, 10);
      if (memberCount === 0) {
        let membersAdded = 0;
        for (const gang of allGangs) {
          const memberCount = Math.min(randInt(3, 10), Math.floor(insertedUsers.length / allGangs.length));
          const shuffled = [...insertedUsers].sort(() => Math.random() - 0.5);
          for (let m = 0; m < memberCount && m < shuffled.length; m++) {
            const role = m === 0 ? "leader" : Math.random() < 0.2 ? "lieutenant" : "member";
            await client.query(
              `INSERT INTO gang_members (gang_id, user_id, role, joined_at)
               VALUES ($1, $2, $3, NOW())
               ON CONFLICT (gang_id, user_id) DO NOTHING`,
              [gang.id, shuffled[m].id, role]
            );
            membersAdded++;
          }
        }
        console.log(`     Added ${membersAdded} gang members`);
      } else {
        console.log(`     ${memberCount} gang members already exist — skipping`);
      }
    }

    // ── 6. Forum threads + messages ───────────────────────
    console.log("  [6/6] Creating forum content and messages...");

    const categories = await client.query("SELECT id, name FROM forum_categories ORDER BY id");
    if (categories.rows.length > 0 && insertedUsers.length > 0) {
      const threadResult = await client.query("SELECT COUNT(*) as count FROM forum_threads");
      const threadCount = parseInt(threadResult.rows[0].count, 10);

      if (threadCount < 10) {
        const threadTopics = [
          "Hello from the shadows!",
          "Best crime for new players?",
          "Looking for active gang members",
          "Tips for making quick cash",
          "Anyone tried the casino yet?",
          "Market prices are crazy today",
          "New player guide — what I wish I knew",
          "Gym training: strength vs speed?",
          "Travel destinations — which is best?",
          "Property investment guide",
        ];

        for (let t = 0; t < threadTopics.length; t++) {
          const author = pick(insertedUsers);
          const category = pick(categories.rows);
          const thread = await client.query(
            `INSERT INTO forum_threads (category_id, user_id, title, content, created_at, updated_at)
             VALUES ($1, $2, $3, $4, NOW(), NOW())
             RETURNING id`,
            [
              category.id, author.id, threadTopics[t],
              `Just wanted to share my thoughts on this. Been playing for a while and figured I'd start a discussion. What does everyone else think?`,
            ]
          );

          const threadId = thread.rows[0].id;
          const numPosts = randInt(1, 5);
          for (let p = 0; p < numPosts; p++) {
            const poster = pick(insertedUsers);
            const replies = [
              "Great point! I totally agree with this.",
              "Hmm, I see it differently. Let me explain why...",
              "Thanks for sharing! Very helpful.",
              "Anyone else have experience with this?",
              "I've been doing this for a while and it works.",
              "Not sure I agree. Here's what happened to me...",
              "Solid advice. Keep it coming!",
              "This changed everything for me.",
            ];
            await client.query(
              `INSERT INTO forum_posts (thread_id, user_id, content, created_at)
               VALUES ($1, $2, $3, NOW())`,
              [threadId, poster.id, pick(replies)]
            );
          }
        }
        console.log(`     Created ${threadTopics.length} forum threads with replies`);
      } else {
        console.log(`     ${threadCount} forum threads already exist — skipping`);
      }
    }

    const msgResult = await client.query("SELECT COUNT(*) as count FROM user_messages");
    const msgCount = parseInt(msgResult.rows[0].count, 10);

    if (msgCount < 20 && insertedUsers.length >= 4) {
      let msgsCreated = 0;
      const msgSubjects = [
        "Hey, how's it going?",
        "Want to team up?",
        "Check out this deal",
        "Thanks for the help!",
        "Gang invitation",
        "Market trade?",
      ];
      const msgBodies = [
        "Hey man, saw you around the city. Want to collaborate sometime?",
        "I noticed you're active in the same areas as me. Let's team up for some jobs.",
        "There's a great deal on the market right now. Check it out before it's gone.",
        "Thanks for having my back in that fight. I owe you one.",
        "We'd love to have you in the crew. Let me know if you're interested.",
        "I've got some items I'm looking to offload. Interested in a trade?",
      ];

      for (let m = 0; m < 20; m++) {
        const sender = pick(insertedUsers);
        let recipient = pick(insertedUsers);
        while (recipient.id === sender.id) recipient = pick(insertedUsers);

        await client.query(
          `INSERT INTO user_messages (sender_id, recipient_id, subject, body, created_at)
           VALUES ($1, $2, $3, $4, NOW())`,
          [sender.id, recipient.id, pick(msgSubjects), pick(msgBodies)]
        );
        msgsCreated++;
      }
      console.log(`     Created ${msgsCreated} private messages`);
    } else {
      console.log(`     ${msgCount} messages already exist — skipping`);
    }

    await client.query("COMMIT");
    console.log("");
    console.log("=== SEED COMPLETE ===");
    console.log(`   ${insertedUsers.length} users (${TOTAL_USERS} total target)`);
    console.log(`   ${allGangs.length} gangs`);
    console.log(`   ${categories.rows.length} forum categories`);
    console.log(`   Crime progress, bank transactions, settings created`);
    console.log("");

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Seed failed:", err);
    throw err;
  } finally {
    client.release();
  }

  await pool.end();
}

seed().catch((err) => {
  console.error("Fatal seed error:", err);
  process.exit(1);
});
