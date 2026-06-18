import { randomInt } from "crypto";
import { pool }      from "../config/database";
import { ValidationError } from "../utils/errors";

const STAT_COLUMNS = {
  strength:  "strength",
  speed:     "speed",
  defense:   "defense",
  dexterity: "dexterity",
} as const;

type StatKey = keyof typeof STAT_COLUMNS;

const STATS       = Object.keys(STAT_COLUMNS) as StatKey[];
const ENERGY_COST = 10;
const MIN_GAIN    = 1;
const MAX_GAIN    = 3;

function rollGain(): number {
  return randomInt(MIN_GAIN, MAX_GAIN + 1);
}

export async function train(
  userId: number,
  stat:   string
): Promise<{
  stat:     string;
  gained:   number;
  newValue: number;
  energy:   number;
}> {
  if (!STATS.includes(stat as StatKey)) {
    throw new ValidationError(`Invalid stat. Choose: ${STATS.join(", ")}`);
  }

  const column = STAT_COLUMNS[stat as StatKey];

  const userR = await pool.query<{
    energy:     number;
    max_energy: number;
    strength:   number;
    speed:      number;
    defense:    number;
    dexterity:  number;
  }>(
    `SELECT energy, max_energy, strength, speed, defense, dexterity
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId]
  );
  if (userR.rows.length === 0) throw new ValidationError("User not found");
  const user = userR.rows[0]!;

  if (user.energy < ENERGY_COST) {
    throw new ValidationError(
      `Need ${ENERGY_COST} energy to train. You have ${user.energy}.`
    );
  }

  const gained     = rollGain();
  const currentVal = user[column] as number;

  await pool.query(
    `UPDATE users SET ${column} = $2, energy = energy - $3, updated_at = NOW()
     WHERE id = $1`,
    [userId, currentVal + gained, ENERGY_COST]
  );

  return {
    stat,
    gained,
    newValue: currentVal + gained,
    energy:   user.energy - ENERGY_COST,
  };
}

export async function getStats(
  userId: number
): Promise<Record<string, number>> {
  const result = await pool.query(
    `SELECT strength, speed, defense, dexterity, energy, max_energy
     FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId]
  );
  if (result.rows.length === 0) throw new ValidationError("User not found");
  return result.rows[0]!;
}
