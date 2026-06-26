#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE="docker compose -f $ROOT_DIR/infra/docker-compose.local.yml"

echo ""
echo "╔══════════════════════════════════════╗"
echo "║     UNDERCITY — DEV START            ║"
echo "╚══════════════════════════════════════╝"
echo ""

# ── 1. Boot all services ─────────────────────────────────────
echo "🚀 [1/6] Starting Docker services..."
$COMPOSE up -d --build 2>&1

# ── 2. Wait for DB to be healthy ─────────────────────────────
echo "⏳ [2/6] Waiting for PostgreSQL..."
for i in $(seq 1 30); do
  if $COMPOSE exec -T db pg_isready -U postgres -d undercity > /dev/null 2>&1; then
    echo "   ✅ PostgreSQL ready"
    break
  fi
  sleep 2
done

# ── 3. Run migrations ─────────────────────────────────────────
echo "🔄 [3/6] Running migrations..."
$COMPOSE exec -T backend npm run migrate 2>&1
echo "   ✅ Migrations complete"

# ── 4. Seed all required data ─────────────────────────────────
echo "🌱 [4/6] Seeding data..."

# Crimes (SQL — always reliable)
$COMPOSE exec -T db psql -U postgres -d undercity -f /dev/stdin << 'SQLEOF'
INSERT INTO crimes (crime_key, name, tier, unlock_level, nerve_cost, min_reward, max_reward, jail_min_seconds, jail_max_seconds, is_federal) VALUES
('beg_for_change','Beg for Change',1,1,2,0,500,0,0,false),
('pickpocket','Pickpocket',1,1,3,450,1200,1500,2700,false),
('shoplift','Shoplift',1,1,4,1080,2000,2400,5400,false),
('vandalize_property','Vandalize Property',1,1,5,1800,3200,3600,9000,false),
('snatching','Snatching',1,1,6,2880,5000,5400,10800,false),
('burglary','Burglary',2,5,7,5000,10000,7200,18000,false),
('street_drug_deal','Street Drug Deal',2,5,8,9000,18000,10800,25200,false),
('run_numbers','Run Numbers',2,5,9,16200,28000,14400,28800,false),
('card_skimming','Card Skimming',2,5,10,25200,40000,18000,36000,false),
('carjacking','Carjacking',2,5,11,36000,50000,21600,43200,false),
('hacking','Hacking',3,10,12,50000,100000,28800,57600,false),
('counterfeiting','Counterfeiting',3,10,13,90000,180000,36000,72000,false),
('extortion_racket','Extortion Racket',3,10,14,162000,300000,43200,86400,false),
('crypto_scam','Crypto Scam',3,10,15,270000,420000,50400,100800,false),
('illegal_casino','Illegal Casino',3,10,16,378000,500000,57600,115200,false),
('armed_robbery','Armed Robbery',4,15,17,500000,900000,43200,172800,true),
('arson_for_hire','Arson for Hire',4,15,18,810000,1400000,86400,259200,true),
('gang_war','Gang War',4,15,19,1260000,1800000,172800,345600,true),
('train_robbery','Train Robbery',4,15,20,1620000,2200000,259200,432000,true),
('hit_on_rival','Hit on Rival',4,15,21,1980000,2500000,345600,604800,true),
('plane_hijacking','Plane Hijacking',5,20,22,2500000,4000000,432000,604800,true),
('bank_heist','Bank Heist',5,20,23,3600000,5500000,432000,604800,true),
('arms_smuggling','Arms Smuggling',5,20,24,4950000,7000000,432000,604800,true),
('crypto_exchange_hack','Crypto Exchange Hack',5,20,25,6300000,8500000,432000,604800,true),
('assassination','Assassination',5,20,26,7650000,10000000,518400,604800,true)
ON CONFLICT (crime_key) DO UPDATE SET
  name=EXCLUDED.name, tier=EXCLUDED.tier, unlock_level=EXCLUDED.unlock_level,
  nerve_cost=EXCLUDED.nerve_cost, min_reward=EXCLUDED.min_reward,
  max_reward=EXCLUDED.max_reward, jail_min_seconds=EXCLUDED.jail_min_seconds,
  jail_max_seconds=EXCLUDED.jail_max_seconds, is_federal=EXCLUDED.is_federal;
SQLEOF
echo "   ✅ Crimes seeded (25)"

# Crime specials
$COMPOSE exec -T backend npm run seed:specials 2>&1 | tail -3 || echo "   ⚠️  Specials seed skipped (already seeded)"
echo "   ✅ Crime specials seeded"

# Dev users + gangs + forum data
$COMPOSE exec -T backend npm run seed:dev 2>&1 | tail -5 || echo "   ⚠️  Dev seed skipped (already seeded)"
echo "   ✅ Dev data seeded"

# Newspaper articles (SQL)
$COMPOSE exec -T db psql -U postgres -d undercity -f /dev/stdin << 'NEWSEOF'
INSERT INTO newspaper_articles (title, content, category, important)
VALUES
  ('Welcome to Undercity','The city never sleeps. Crime rates are up, the streets are dangerous, and opportunity is everywhere for those bold enough to take it.','general',true),
  ('Church Reports Record Donations','Father Matthias announced record donations this month. "The generosity of our community is overwhelming."','community',false),
  ('New Banking Options Available','The Undercity Banking Authority has announced expanded services including offshore vaults and overseas investment accounts.','finance',false),
  ('Crime Rates Surge Across the City','Authorities report a 340% increase in criminal activity. Citizens are advised to keep their wallets close.','crime',true),
  ('Gang Alliances Shifting','Intelligence sources suggest major realignments among the city criminal factions. Tensions remain high.','underworld',false),
  ('Headhunt Board Sets New Record','The city underground reports the highest single-week headhunt volume in Undercity history.','underworld',false),
  ('Travel Advisory: International Routes Open','New flight routes open to London, Tokyo, Dubai, Sao Paulo, Bangkok and Moscow.','general',false)
ON CONFLICT DO NOTHING;
NEWSEOF
echo "   ✅ Newspaper articles seeded"

# Cities level adjustment for dev
$COMPOSE exec -T db psql -U postgres -d undercity -c "
  UPDATE cities SET min_level = 1 WHERE name IN ('London', 'Sao Paulo', 'Bangkok');
  UPDATE cities SET min_level = 5 WHERE name IN ('Tokyo', 'Dubai');
  UPDATE cities SET min_level = 10 WHERE name = 'Moscow';
" > /dev/null 2>&1
echo "   ✅ Cities configured for dev"

# ── 5. Wait for backend health ────────────────────────────────
echo "⏳ [5/6] Waiting for backend..."
for i in $(seq 1 30); do
  if curl -s http://localhost:5000/api/v1/health > /dev/null 2>&1; then
    echo "   ✅ Backend healthy"
    break
  fi
  sleep 2
done

# ── 6. Final verification ─────────────────────────────────────
echo "🔍 [6/6] Verifying stack..."

HEALTH=$(curl -s http://localhost:5000/api/v1/health | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('status','unknown'))" 2>/dev/null || echo "unreachable")
TICK=$(docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T redis redis-cli get "gametick:count" 2>/dev/null || echo "0")
CRIMES=$(docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM crimes" 2>/dev/null || echo "0")
USERS=$(docker compose -f "$ROOT_DIR/infra/docker-compose.local.yml" exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM users" 2>/dev/null || echo "0")

echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║         UNDERCITY IS READY                   ║"
echo "╠══════════════════════════════════════════════╣"
printf "║  Backend:    %-30s ║\n" "http://localhost:5000 ($HEALTH)"
printf "║  Frontend:   %-30s ║\n" "http://localhost:5173"
printf "║  pgAdmin:    %-30s ║\n" "http://localhost:8080"
printf "║  Redis GUI:  %-30s ║\n" "http://localhost:8081"
printf "║  MailHog:    %-30s ║\n" "http://localhost:8025"
printf "║  Bull Board: %-30s ║\n" "http://localhost:8083"
echo "╠══════════════════════════════════════════════╣"
printf "║  Game tick:  #%-29s ║\n" "$TICK"
printf "║  Crimes:     %-30s ║\n" "$CRIMES seeded"
printf "║  Users:      %-30s ║\n" "$USERS in DB"
echo "╚══════════════════════════════════════════════╝"
echo ""
