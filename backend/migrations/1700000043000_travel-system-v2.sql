DO $$ BEGIN

IF NOT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_name = 'cities' AND column_name = 'region'
) THEN
  ALTER TABLE cities
    ADD COLUMN region VARCHAR(30) NOT NULL DEFAULT 'international',
    ADD COLUMN transport_type VARCHAR(20) NOT NULL DEFAULT 'air',
    ADD COLUMN week_group INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN has_gym BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN has_rehab BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN has_bank BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN has_honeymoon BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN special_items JSONB NOT NULL DEFAULT '[]';
END IF;

IF NOT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_name = 'cities' AND column_name = 'carry_base'
) THEN
  ALTER TABLE cities
    ADD COLUMN carry_base INTEGER NOT NULL DEFAULT 5;
END IF;

END $$;

ALTER TABLE cities DROP CONSTRAINT IF EXISTS cities_transport_check;
ALTER TABLE cities ADD CONSTRAINT cities_transport_check
  CHECK (transport_type IN ('air', 'sea', 'both'));

CREATE TABLE IF NOT EXISTS travel_tickets (
  id             BIGSERIAL    PRIMARY KEY,
  user_id        INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  city_id        INTEGER      NOT NULL REFERENCES cities(id),
  transport_mode VARCHAR(30)  NOT NULL,
  departure_at   TIMESTAMPTZ  NOT NULL,
  arrived_at     TIMESTAMPTZ  NOT NULL,
  cost           BIGINT       NOT NULL DEFAULT 0,
  carry_capacity INTEGER      NOT NULL DEFAULT 5,
  status         VARCHAR(20)  NOT NULL DEFAULT 'waiting',
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT ticket_status_check
    CHECK (status IN ('waiting', 'in_transit', 'arrived', 'returned', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_tickets_user_active
  ON travel_tickets(user_id, status)
  WHERE status IN ('waiting', 'in_transit', 'arrived');

CREATE INDEX IF NOT EXISTS idx_tickets_departure
  ON travel_tickets(departure_at)
  WHERE status = 'waiting';

CREATE TABLE IF NOT EXISTS city_weekly_schedule (
  id         SERIAL      PRIMARY KEY,
  week_start DATE        NOT NULL,
  city_id    INTEGER     NOT NULL REFERENCES cities(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(week_start, city_id)
);

CREATE INDEX IF NOT EXISTS idx_weekly_schedule_week
  ON city_weekly_schedule(week_start);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'carry_bonus'
  ) THEN
    ALTER TABLE users
      ADD COLUMN carry_bonus INTEGER NOT NULL DEFAULT 0;
  END IF;
END $$;

UPDATE cities SET
  region = 'europe',
  transport_type = 'air',
  has_bank = TRUE,
  week_group = 1
WHERE name = 'London';

UPDATE cities SET
  region = 'asia',
  transport_type = 'air',
  has_bank = TRUE,
  week_group = 1
WHERE name = 'Tokyo';

UPDATE cities SET
  region = 'middle_east',
  transport_type = 'air',
  has_bank = TRUE,
  week_group = 1
WHERE name = 'Dubai';

UPDATE cities SET
  region = 'south_america',
  transport_type = 'air',
  week_group = 2
WHERE name = 'Sao Paulo';

UPDATE cities SET
  region = 'europe',
  transport_type = 'air',
  week_group = 2
WHERE name = 'Moscow';

UPDATE cities SET
  region = 'asia',
  transport_type = 'both',
  has_bank = TRUE,
  week_group = 2
WHERE name = 'Bangkok';
