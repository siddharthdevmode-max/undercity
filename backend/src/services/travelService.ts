import { pool, withTransaction } from "../config/database";
import { PoolClient } from "pg";
import { ValidationError, NotFoundError, InsufficientFundsError } from "../utils/errors";
import { logger } from "../utils/logger";

const TRAVEL_UNLOCK_LEVEL = 20;
const ECONOMY_DEPARTURE_INTERVAL_MIN = 30;

type TransportMode =
  | "economy"
  | "airstrip"
  | "private_jet"
  | "airstrip_jet"
  | "business"
  | "super_vip"
  | "yacht"
  | "big_yacht"
  | "cruise";

interface TransportConfig {
  mode: TransportMode;
  timeReduction: number;
  carryCapacity: number;
  costMultiplier: number;
  requiresAuth: boolean;
  type: "air" | "sea";
}

const TRANSPORT_CONFIGS: Record<TransportMode, TransportConfig> = {
  economy: {
    mode: "economy",
    timeReduction: 0,
    carryCapacity: 5,
    costMultiplier: 1.0,
    requiresAuth: false,
    type: "air",
  },
  airstrip: {
    mode: "airstrip",
    timeReduction: 0.1,
    carryCapacity: 8,
    costMultiplier: 0.5,
    requiresAuth: true,
    type: "air",
  },
  private_jet: {
    mode: "private_jet",
    timeReduction: 0.2,
    carryCapacity: 12,
    costMultiplier: 0,
    requiresAuth: true,
    type: "air",
  },
  airstrip_jet: {
    mode: "airstrip_jet",
    timeReduction: 0.3,
    carryCapacity: 15,
    costMultiplier: 0,
    requiresAuth: true,
    type: "air",
  },
  business: {
    mode: "business",
    timeReduction: 0.4,
    carryCapacity: 20,
    costMultiplier: 0,
    requiresAuth: true,
    type: "air",
  },
  super_vip: {
    mode: "super_vip",
    timeReduction: 0.5,
    carryCapacity: 30,
    costMultiplier: 0,
    requiresAuth: true,
    type: "air",
  },
  yacht: {
    mode: "yacht",
    timeReduction: 0.1,
    carryCapacity: 10,
    costMultiplier: 0,
    requiresAuth: true,
    type: "sea",
  },
  big_yacht: {
    mode: "big_yacht",
    timeReduction: 0.25,
    carryCapacity: 20,
    costMultiplier: 0,
    requiresAuth: true,
    type: "sea",
  },
  cruise: {
    mode: "cruise",
    timeReduction: 0.4,
    carryCapacity: 30,
    costMultiplier: 0,
    requiresAuth: true,
    type: "sea",
  },
};

function getNextDeparture(): Date {
  const now = new Date();
  const minutes = now.getUTCMinutes();
  const nextSlot =
    Math.ceil(minutes / ECONOMY_DEPARTURE_INTERVAL_MIN) * ECONOMY_DEPARTURE_INTERVAL_MIN;
  const departure = new Date(now);
  departure.setUTCMinutes(nextSlot, 0, 0);
  if (departure <= now) {
    departure.setUTCMinutes(departure.getUTCMinutes() + ECONOMY_DEPARTURE_INTERVAL_MIN);
  }
  return departure;
}

function getCurrentWeekGroup(): number {
  const epoch = new Date("2026-01-05T00:00:00Z");
  const now = new Date();
  const diffWeeks = Math.floor((now.getTime() - epoch.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return (diffWeeks % 4) + 1;
}

function getWeekEndTime(): Date {
  const now = new Date();
  const day = now.getUTCDay();
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  const weekEnd = new Date(now);
  weekEnd.setUTCDate(now.getUTCDate() + daysUntilMonday);
  weekEnd.setUTCHours(0, 0, 0, 0);
  return weekEnd;
}

export async function listCities(userId: number): Promise<{
  cities: unknown[];
  currentCity: string;
  currentWeek: number;
  weekEndsAt: string;
  availableTransports: string[];
}> {
  const userR = await pool.query<{
    level: number;
    current_city: string;
    arrived_at: string | null;
  }>(
    `SELECT level, current_city, arrived_at FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  if (!userR.rows[0]) throw new NotFoundError("User");

  const user = userR.rows[0];
  const weekGroup = getCurrentWeekGroup();

  const citiesR = await pool.query(
    `SELECT id, name, description, country, flight_cost, flight_time,
            min_level, region, transport_type, has_gym, has_bank,
            has_rehab, has_honeymoon, week_group
     FROM cities
     WHERE is_active = TRUE AND week_group = $1
     ORDER BY flight_cost ASC`,
    [weekGroup],
  );

  const cities = citiesR.rows.map((c: Record<string, unknown>) => ({
    ...c,
    unlocked: user.level >= TRAVEL_UNLOCK_LEVEL && user.level >= (c.min_level as number),
    travel_locked: user.level < TRAVEL_UNLOCK_LEVEL,
  }));

  const availableTransports = ["economy"];

  return {
    cities,
    currentCity: user.current_city === "undercity" ? "Undercity" : (user.current_city as string),
    currentWeek: weekGroup,
    weekEndsAt: getWeekEndTime().toISOString(),
    availableTransports,
  };
}

export async function buyTicket(
  userId: number,
  cityId: number,
  transportMode: TransportMode = "economy",
): Promise<{
  ticket: unknown;
  walletMoney: string;
  message: string;
}> {
  const config = TRANSPORT_CONFIGS[transportMode];
  if (!config) throw new ValidationError(`Invalid transport mode: ${transportMode}`);

  return withTransaction(async (client: PoolClient) => {
    const userR = await client.query<{
      id: number;
      level: number;
      money: string;
      current_city: string;
    }>(
      `SELECT id, level, money::text, current_city
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId],
    );
    if (!userR.rows[0]) throw new NotFoundError("User");
    const user = userR.rows[0];

    if (user.level < TRAVEL_UNLOCK_LEVEL) {
      throw new ValidationError(
        `Travel unlocks at level ${TRAVEL_UNLOCK_LEVEL}. You are level ${user.level}.`,
      );
    }

    if (user.current_city !== "undercity") {
      throw new ValidationError("You must return to Undercity before traveling again.");
    }

    const activeR = await client.query(
      `SELECT id FROM travel_tickets
       WHERE user_id = $1 AND status IN ('waiting', 'in_transit', 'arrived')
       LIMIT 1`,
      [userId],
    );
    if (activeR.rows[0]) {
      throw new ValidationError("You already have an active travel ticket.");
    }

    const cityR = await client.query<{
      id: number;
      name: string;
      flight_cost: string;
      flight_time: number;
      min_level: number;
      transport_type: string;
      week_group: number;
    }>(
      `SELECT id, name, flight_cost::text, flight_time, min_level,
              transport_type, week_group
       FROM cities WHERE id = $1 AND is_active = TRUE LIMIT 1`,
      [cityId],
    );
    if (!cityR.rows[0]) throw new NotFoundError("City");
    const city = cityR.rows[0];

    const currentWeek = getCurrentWeekGroup();
    if (city.week_group !== currentWeek) {
      throw new ValidationError(
        `${city.name} is not available this week. Available in week ${city.week_group}.`,
      );
    }

    if (user.level < city.min_level) {
      throw new ValidationError(
        `Level ${city.min_level} required for ${city.name}. You are level ${user.level}.`,
      );
    }

    if (config.type === "sea" && city.transport_type === "air") {
      throw new ValidationError(`${city.name} is not accessible by sea.`);
    }
    if (config.type === "air" && city.transport_type === "sea") {
      throw new ValidationError(`${city.name} is only accessible by sea.`);
    }

    const baseCost = BigInt(city.flight_cost);
    const cost = BigInt(Math.floor(Number(baseCost) * config.costMultiplier));
    const wallet = BigInt(user.money);

    if (cost > 0n && wallet < cost) {
      throw new InsufficientFundsError(Number(wallet), Number(cost));
    }

    const baseTime = city.flight_time;
    const actualTime = Math.floor(baseTime * (1 - config.timeReduction));

    let departureAt: Date;
    let arrivedAt: Date;

    if (transportMode === "economy") {
      departureAt = getNextDeparture();
      arrivedAt = new Date(departureAt.getTime() + actualTime * 1000);
    } else {
      departureAt = new Date();
      arrivedAt = new Date(Date.now() + actualTime * 1000);
    }

    if (cost > 0n) {
      await client.query(`UPDATE users SET money = money - $2, updated_at = NOW() WHERE id = $1`, [
        userId,
        cost.toString(),
      ]);

      await client.query(
        `INSERT INTO bank_transactions
           (user_id, type, amount, balance_before, balance_after, description)
         VALUES ($1, 'item_use', $2, $3, $4, $5)`,
        [
          userId,
          cost.toString(),
          wallet.toString(),
          (wallet - cost).toString(),
          `Flight ticket to ${city.name} (${transportMode})`,
        ],
      );
    }

    const ticketR = await client.query(
      `INSERT INTO travel_tickets
         (user_id, city_id, transport_mode, departure_at, arrived_at, cost, carry_capacity, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        userId,
        cityId,
        transportMode,
        departureAt.toISOString(),
        arrivedAt.toISOString(),
        cost.toString(),
        config.carryCapacity,
        transportMode === "economy" ? "waiting" : "in_transit",
      ],
    );

    await client.query(
      `UPDATE users
       SET current_city = $2, arrived_at = $3, updated_at = NOW()
       WHERE id = $1`,
      [userId, city.name.toLowerCase().replace(/\s+/g, "_"), arrivedAt.toISOString()],
    );

    logger.info("[Travel] Ticket purchased", {
      userId,
      city: city.name,
      transport: transportMode,
      cost: cost.toString(),
      departureAt: departureAt.toISOString(),
      arrivedAt: arrivedAt.toISOString(),
    });

    const walletAfter = cost > 0n ? (wallet - cost).toString() : wallet.toString();

    return {
      ticket: ticketR.rows[0],
      walletMoney: walletAfter,
      message:
        transportMode === "economy"
          ? `Ticket purchased for ${city.name}. Departure at ${departureAt.toLocaleTimeString()} UTC.`
          : `Flying to ${city.name} now. Arriving in ${Math.ceil(actualTime / 60)} minutes.`,
    };
  });
}

export async function getTravelStatus(userId: number): Promise<{
  hasTicket: boolean;
  status: string | null;
  city: string | null;
  transport: string | null;
  departureAt: string | null;
  arrivedAt: string | null;
  remainingSeconds: number;
  carryCapacity: number;
}> {
  const r = await pool.query<{
    status: string;
    transport_mode: string;
    departure_at: string;
    arrived_at: string;
    carry_capacity: number;
    city_name: string;
  }>(
    `SELECT t.status, t.transport_mode, t.departure_at, t.arrived_at,
            t.carry_capacity, c.name AS city_name
     FROM travel_tickets t
     JOIN cities c ON c.id = t.city_id
     WHERE t.user_id = $1 AND t.status IN ('waiting', 'in_transit', 'arrived')
     ORDER BY t.created_at DESC LIMIT 1`,
    [userId],
  );

  if (!r.rows[0]) {
    return {
      hasTicket: false,
      status: null,
      city: null,
      transport: null,
      departureAt: null,
      arrivedAt: null,
      remainingSeconds: 0,
      carryCapacity: 0,
    };
  }

  const ticket = r.rows[0];
  const now = Date.now();
  const arrivalTime = new Date(ticket.arrived_at).getTime();
  const departureTime = new Date(ticket.departure_at).getTime();
  const remaining = Math.max(0, Math.ceil((arrivalTime - now) / 1000));

  let currentStatus = ticket.status;
  if (currentStatus === "waiting" && now >= departureTime) {
    currentStatus = "in_transit";
    await pool.query(
      `UPDATE travel_tickets SET status = 'in_transit' WHERE user_id = $1 AND status = 'waiting'`,
      [userId],
    );
  }
  if (currentStatus === "in_transit" && now >= arrivalTime) {
    currentStatus = "arrived";
    await pool.query(
      `UPDATE travel_tickets SET status = 'arrived' WHERE user_id = $1 AND status = 'in_transit'`,
      [userId],
    );
  }

  return {
    hasTicket: true,
    status: currentStatus,
    city: ticket.city_name,
    transport: ticket.transport_mode,
    departureAt: ticket.departure_at,
    arrivedAt: ticket.arrived_at,
    remainingSeconds: remaining,
    carryCapacity: ticket.carry_capacity,
  };
}

export async function returnHome(userId: number): Promise<{ message: string }> {
  const ticketR = await pool.query<{
    id: number;
    arrived_at: string;
    status: string;
  }>(
    `SELECT id, arrived_at, status FROM travel_tickets
     WHERE user_id = $1 AND status IN ('waiting', 'in_transit', 'arrived')
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );

  if (!ticketR.rows[0]) throw new ValidationError("You are not traveling.");

  const ticket = ticketR.rows[0];

  if (ticket.status !== "arrived") {
    const remaining = Math.max(
      0,
      Math.ceil((new Date(ticket.arrived_at).getTime() - Date.now()) / 1000),
    );
    if (remaining > 0) {
      throw new ValidationError(
        `You haven't arrived yet. ${Math.ceil(remaining / 60)} minutes remaining.`,
      );
    }
  }

  await pool.query(`UPDATE travel_tickets SET status = 'returned' WHERE id = $1`, [ticket.id]);

  await pool.query(
    `UPDATE users
     SET current_city = 'undercity', arrived_at = NULL, return_flight_at = NULL, updated_at = NOW()
     WHERE id = $1`,
    [userId],
  );

  logger.info("[Travel] Returned home", { userId });

  return { message: "You have returned to Undercity." };
}

export async function processWeeklyAutoReturn(): Promise<{ returned: number }> {
  const weekEnd = getWeekEndTime();
  const now = new Date();

  if (now < weekEnd) return { returned: 0 };

  const r = await pool.query<{ user_id: number; id: number }>(
    `SELECT t.user_id, t.id FROM travel_tickets t
     WHERE t.status IN ('waiting', 'in_transit', 'arrived')
     AND t.created_at < $1`,
    [weekEnd.toISOString()],
  );

  let returned = 0;

  for (const row of r.rows) {
    await pool.query(`UPDATE travel_tickets SET status = 'expired' WHERE id = $1`, [row.id]);
    await pool.query(
      `UPDATE users SET current_city = 'undercity', arrived_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [row.user_id],
    );
    returned++;
  }

  if (returned > 0) {
    logger.info("[Travel] Weekly auto-return", { count: returned });
  }

  return { returned };
}

export { getCurrentWeekGroup, getWeekEndTime };
