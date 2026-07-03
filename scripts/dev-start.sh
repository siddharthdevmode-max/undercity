#!/usr/bin/env bash
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/infra/docker-compose.local.yml"
COMPOSE="docker compose -f $COMPOSE_FILE"
START_TIME=$(date +%s)

NO_BUILD=false
for arg in "$@"; do
  case $arg in
    --no-build) NO_BUILD=true ;;
  esac
done

log_step() { echo -e "\n${BOLD}${BLUE}[$1]${NC} ${BOLD}$2${NC}"; }
log_ok()   { echo -e "  ${GREEN}✅ $1${NC}"; }
log_warn() { echo -e "  ${YELLOW}⚠️  $1${NC}"; }
log_error(){ echo -e "  ${RED}❌ $1${NC}"; }
log_info() { echo -e "  ${CYAN}→  $1${NC}"; }

wait_for_service() {
  local name="$1"
  local check_cmd="$2"
  local max_attempts="${3:-30}"
  local attempt=0
  while [ $attempt -lt $max_attempts ]; do
    if eval "$check_cmd" > /dev/null 2>&1; then
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 2
  done
  return 1
}

echo ""
echo -e "${BOLD}${RED}"
echo "  ██╗   ██╗███╗   ██╗██████╗ ███████╗██████╗  ██████╗██╗████████╗██╗   ██╗"
echo "  ██║   ██║████╗  ██║██╔══██╗██╔════╝██╔══██╗██╔════╝██║╚══██╔══╝╚██╗ ██╔╝"
echo "  ██║   ██║██╔██╗ ██║██║  ██║█████╗  ██████╔╝██║     ██║   ██║    ╚████╔╝ "
echo "  ██║   ██║██║╚██╗██║██║  ██║██╔══╝  ██╔══██╗██║     ██║   ██║     ╚██╔╝  "
echo "  ╚██████╔╝██║ ╚████║██████╔╝███████╗██║  ██║╚██████╗██║   ██║      ██║   "
echo "   ╚═════╝ ╚═╝  ╚═══╝╚═════╝ ╚══════╝╚═╝  ╚═╝ ╚═════╝╚═╝   ╚═╝      ╚═╝  "
echo -e "${NC}"
echo -e "${CYAN}  Crime MMO — Local Development Environment${NC}"
echo -e "${CYAN}  $(date '+%Y-%m-%d %H:%M:%S')${NC}"
echo ""

log_step "1/8" "Pre-flight checks"

if ! docker info > /dev/null 2>&1; then
  log_error "Docker daemon is not running. Start Docker Desktop or dockerd first."
  exit 1
fi
log_ok "Docker daemon running"

if [ ! -f "$ROOT_DIR/backend/.env" ]; then
  log_warn "backend/.env not found — copying from .env.example"
  if [ -f "$ROOT_DIR/backend/.env.example" ]; then
    cp "$ROOT_DIR/backend/.env.example" "$ROOT_DIR/backend/.env"
    log_ok "backend/.env created from example"
  else
    log_error "backend/.env.example not found. Cannot continue."
    exit 1
  fi
else
  log_ok "backend/.env exists"
fi

if [ ! -f "$ROOT_DIR/frontend/.env.local" ]; then
  log_warn "frontend/.env.local not found — creating with defaults"
  cat > "$ROOT_DIR/frontend/.env.local" << 'ENVEOF'
VITE_API_URL=http://localhost:5000/api/v1
VITE_WS_URL=http://localhost:5000
VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
ENVEOF
  log_ok "frontend/.env.local created with defaults"
else
  log_ok "frontend/.env.local exists"
fi

PORTS=(5432 6379 5000 5173 5050 8081 8025 1025 8083 9090 3002 8080)
PORT_CONFLICT=0
for port in "${PORTS[@]}"; do
  if lsof -i :"$port" > /dev/null 2>&1; then
    log_warn "Port $port is already in use"
    PORT_CONFLICT=1
  fi
done
[ $PORT_CONFLICT -eq 0 ] && log_ok "All ports available"

log_step "2/8" "Starting infrastructure (db + redis)"

if [ "$NO_BUILD" = true ]; then
  $COMPOSE up -d --no-build db redis 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
else
  $COMPOSE up -d --build db redis 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
fi

log_step "3/8" "Waiting for infrastructure"

log_info "Waiting for PostgreSQL..."
if wait_for_service "PostgreSQL" "$COMPOSE exec -T db pg_isready -U postgres -d undercity" 30; then
  log_ok "PostgreSQL is healthy"
else
  log_error "PostgreSQL failed to become healthy"
  echo -e "\n${RED}  Run: $COMPOSE logs db${NC}"
  exit 1
fi

log_info "Waiting for Redis..."
if wait_for_service "Redis" "$COMPOSE exec -T redis redis-cli ping" 20; then
  log_ok "Redis is healthy"
else
  log_error "Redis failed to become healthy"
  echo -e "\n${RED}  Run: $COMPOSE logs redis${NC}"
  exit 1
fi

log_step "4/8" "Running database migrations"

if [ "$NO_BUILD" = true ]; then
  $COMPOSE up -d --no-build backend 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
else
  $COMPOSE up -d --build backend 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
fi

log_info "Waiting for backend to accept connections..."
if wait_for_service "Backend" "curl -sf http://localhost:5000/api/v1/health" 40; then
  log_ok "Backend is up"
else
  log_error "Backend failed to start before migrations"
  echo -e "\n${RED}  Run: $COMPOSE logs backend${NC}"
  exit 1
fi

if $COMPOSE exec -T backend npm run migrate 2>&1 | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done; then
  log_ok "Migrations complete"
else
  log_error "Migrations failed"
  exit 1
fi

log_step "5/8" "Seeding game data"

CRIME_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM crimes" 2>/dev/null | tr -d '[:space:]' || echo "0")

if [ "$CRIME_COUNT" -lt 25 ]; then
  log_info "Seeding crimes..."
  $COMPOSE exec -T db psql -U postgres -d undercity << 'SQLEOF' > /dev/null 2>&1
INSERT INTO crimes (crime_key, name, tier, unlock_level, nerve_cost, min_reward, max_reward, jail_min_seconds, jail_max_seconds, is_federal) VALUES
  ('beg_for_change',       'Beg for Change',         1,  1,  2,  0,          500,        0,       0,       false),
  ('pickpocket',           'Pickpocket',              1,  1,  3,  450,        1200,       1500,    2700,    false),
  ('shoplift',             'Shoplift',                1,  1,  4,  1080,       2000,       2400,    5400,    false),
  ('vandalize_property',   'Vandalize Property',      1,  1,  5,  1800,       3200,       3600,    9000,    false),
  ('snatching',            'Snatching',               1,  1,  6,  2880,       5000,       5400,    10800,   false),
  ('burglary',             'Burglary',                2,  5,  7,  5000,       10000,      7200,    18000,   false),
  ('street_drug_deal',     'Street Drug Deal',        2,  5,  8,  9000,       18000,      10800,   25200,   false),
  ('run_numbers',          'Run Numbers',             2,  5,  9,  16200,      28000,      14400,   28800,   false),
  ('card_skimming',        'Card Skimming',           2,  5,  10, 25200,      40000,      18000,   36000,   false),
  ('carjacking',           'Carjacking',              2,  5,  11, 36000,      50000,      21600,   43200,   false),
  ('hacking',              'Hacking',                 3,  10, 12, 50000,      100000,     28800,   57600,   false),
  ('counterfeiting',       'Counterfeiting',          3,  10, 13, 90000,      180000,     36000,   72000,   false),
  ('extortion_racket',     'Extortion Racket',        3,  10, 14, 162000,     300000,     43200,   86400,   false),
  ('crypto_scam',          'Crypto Scam',             3,  10, 15, 270000,     420000,     50400,   100800,  false),
  ('illegal_casino',       'Illegal Casino',          3,  10, 16, 378000,     500000,     57600,   115200,  false),
  ('armed_robbery',        'Armed Robbery',           4,  15, 17, 500000,     900000,     43200,   172800,  true),
  ('arson_for_hire',       'Arson for Hire',          4,  15, 18, 810000,     1400000,    86400,   259200,  true),
  ('gang_war',             'Gang War',                4,  15, 19, 1260000,    1800000,    172800,  345600,  true),
  ('train_robbery',        'Train Robbery',           4,  15, 20, 1620000,    2200000,    259200,  432000,  true),
  ('hit_on_rival',         'Hit on Rival',            4,  15, 21, 1980000,    2500000,    345600,  604800,  true),
  ('plane_hijacking',      'Plane Hijacking',         5,  20, 22, 2500000,    4000000,    432000,  604800,  true),
  ('bank_heist',           'Bank Heist',              5,  20, 23, 3600000,    5500000,    432000,  604800,  true),
  ('arms_smuggling',       'Arms Smuggling',          5,  20, 24, 4950000,    7000000,    432000,  604800,  true),
  ('crypto_exchange_hack', 'Crypto Exchange Hack',    5,  20, 25, 6300000,    8500000,    432000,  604800,  true),
  ('assassination',        'Assassination',           5,  20, 26, 7650000,    10000000,   518400,  604800,  true)
ON CONFLICT (crime_key) DO UPDATE SET
  name               = EXCLUDED.name,
  tier               = EXCLUDED.tier,
  unlock_level       = EXCLUDED.unlock_level,
  nerve_cost         = EXCLUDED.nerve_cost,
  min_reward         = EXCLUDED.min_reward,
  max_reward         = EXCLUDED.max_reward,
  jail_min_seconds   = EXCLUDED.jail_min_seconds,
  jail_max_seconds   = EXCLUDED.jail_max_seconds,
  is_federal         = EXCLUDED.is_federal;
SQLEOF
  CRIME_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM crimes" 2>/dev/null | tr -d '[:space:]' || echo "0")
  log_ok "Crimes seeded ($CRIME_COUNT total)"
else
  log_ok "Crimes already seeded ($CRIME_COUNT total) — skipping"
fi

log_info "Seeding crime specials..."
if ! $COMPOSE exec -T backend npm run seed:specials 2>&1 | tail -2; then
  log_warn "Crime specials seed had warnings — check manually if needed"
fi
log_ok "Crime specials done"

NEWS_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM newspaper_articles" 2>/dev/null | tr -d '[:space:]' || echo "0")
if [ "$NEWS_COUNT" -lt 7 ]; then
  log_info "Seeding newspaper articles..."
  $COMPOSE exec -T db psql -U postgres -d undercity << 'NEWSEOF' > /dev/null 2>&1
INSERT INTO newspaper_articles (title, content, category, important) VALUES
  ('Welcome to Undercity',             'The city never sleeps. Crime rates are up, the streets are dangerous, and opportunity is everywhere for those bold enough to take it.',   'general',    true),
  ('Church Reports Record Donations',  'Father Matthias announced record donations this month.',                                                                                   'community',  false),
  ('New Banking Options Available',    'The Undercity Banking Authority has announced expanded services including offshore vaults and overseas investment accounts.',              'finance',    false),
  ('Crime Rates Surge Across the City','Authorities report a 340% increase in criminal activity. Citizens are advised to keep their wallets close.',                              'crime',      true),
  ('Gang Alliances Shifting',          'Intelligence sources suggest major realignments among the city criminal factions. Tensions remain high.',                                  'underworld', false),
  ('Headhunt Board Sets New Record',   'The city underground reports the highest single-week headhunt volume in Undercity history.',                                              'underworld', false),
  ('Travel Advisory: Routes Open',     'New flight routes open to London, Tokyo, Dubai, Sao Paulo, Bangkok and Moscow. All citizens may now travel internationally.',            'general',    false)
ON CONFLICT DO NOTHING;
NEWSEOF
  log_ok "Newspaper articles seeded"
else
  log_ok "Newspaper articles already seeded ($NEWS_COUNT total) — skipping"
fi

log_info "Configuring cities for development..."
$COMPOSE exec -T db psql -U postgres -d undercity << 'CITYEOF' > /dev/null 2>&1
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'cities') THEN
    UPDATE cities SET min_level = 1 WHERE name IN ('London', 'Sao Paulo', 'Bangkok');
    UPDATE cities SET min_level = 5 WHERE name IN ('Tokyo', 'Dubai');
    UPDATE cities SET min_level = 10 WHERE name = 'Moscow';
  END IF;
END $$;
CITYEOF
log_ok "Cities configured"

USER_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM users" 2>/dev/null | tr -d '[:space:]' || echo "0")
if [ "$USER_COUNT" -lt 5 ]; then
  log_info "Seeding dev users, gangs and forum..."
  if ! $COMPOSE exec -T backend npm run seed:dev 2>&1 | tail -3; then
    log_warn "Dev seed had warnings — check manually if needed"
  fi
  log_ok "Dev data seeded"
else
  log_ok "Dev users already exist ($USER_COUNT total) — skipping"
fi

log_step "6/8" "Starting remaining services"

if [ "$NO_BUILD" = true ]; then
  $COMPOSE up -d --no-build --remove-orphans 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
else
  $COMPOSE up -d --build --remove-orphans 2>&1 | grep -v "^$" | while IFS= read -r line; do echo -e "  ${CYAN}${line}${NC}"; done
fi
log_ok "All services started"

log_step "7/8" "Waiting for full stack"

SERVICES_TO_CHECK=(
  "Frontend:http://localhost:5173"
  "pgAdmin:http://localhost:5050"
  "MailHog:http://localhost:8025"
  "Prometheus:http://localhost:9090/-/healthy"
  "Grafana:http://localhost:3002/api/health"
)

for svc in "${SERVICES_TO_CHECK[@]}"; do
  NAME=$(echo "$svc" | cut -d: -f1)
  URL=$(echo "$svc" | cut -d: -f2-)
  log_info "Waiting for $NAME..."
  if wait_for_service "$NAME" "curl -sf $URL" 20; then
    log_ok "$NAME is ready"
  else
    log_warn "$NAME did not respond in time — may still be starting"
  fi
done

log_step "8/8" "Stack summary"

HEALTH_STATUS=$(curl -sf http://localhost:5000/api/v1/health 2>/dev/null | grep -o '"status":"[^"]*"' | cut -d'"' -f4 || echo "unreachable")
TICK_RAW=$($COMPOSE exec -T redis redis-cli get "gametick:count" 2>/dev/null | tr -d '[:space:]' || echo "")
TICK_COUNT=${TICK_RAW:-0}
CRIME_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM crimes" 2>/dev/null | tr -d '[:space:]' || echo "0")
USER_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM users" 2>/dev/null | tr -d '[:space:]' || echo "0")
MIGRATION_COUNT=$($COMPOSE exec -T db psql -U postgres -d undercity -tAc "SELECT COUNT(*) FROM pgmigrations" 2>/dev/null | tr -d '[:space:]' || echo "0")

END_TIME=$(date +%s)
ELAPSED=$((END_TIME - START_TIME))

echo ""
echo -e "${BOLD}${GREEN}"
echo "  ╔══════════════════════════════════════════════════════════════╗"
echo "  ║              UNDERCITY IS READY                              ║"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  GAME                                                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Frontend   →  ${CYAN}http://localhost:5173${NC}                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    API        →  ${CYAN}http://localhost:5000/api/v1${NC}                  ${BOLD}${GREEN}║"
echo -e "  ║${NC}    API Docs   →  ${CYAN}http://localhost:5000/api/docs${NC}                ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Nginx      →  ${CYAN}http://localhost:8080${NC}                         ${BOLD}${GREEN}║"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  DEV TOOLS                                                    ${BOLD}${GREEN}║"
echo -e "  ║${NC}    pgAdmin    →  ${CYAN}http://localhost:5050${NC}                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Redis GUI  →  ${CYAN}http://localhost:8081${NC}                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    MailHog    →  ${CYAN}http://localhost:8025${NC}                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    BullBoard  →  ${CYAN}http://localhost:8083${NC}                         ${BOLD}${GREEN}║"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  MONITORING                                                   ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Prometheus →  ${CYAN}http://localhost:9090${NC}                         ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Grafana    →  ${CYAN}http://localhost:3002${NC}                         ${BOLD}${GREEN}║"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  STATUS                                                       ${BOLD}${GREEN}║"
printf  "  ║${NC}    Backend      %-44s${BOLD}${GREEN}║\n" "$HEALTH_STATUS"
printf  "  ║${NC}    Migrations   %-44s${BOLD}${GREEN}║\n" "$MIGRATION_COUNT applied"
printf  "  ║${NC}    Crimes       %-44s${BOLD}${GREEN}║\n" "$CRIME_COUNT seeded"
printf  "  ║${NC}    Users        %-44s${BOLD}${GREEN}║\n" "$USER_COUNT in DB"
printf  "  ║${NC}    Game tick    %-44s${BOLD}${GREEN}║\n" "#${TICK_COUNT}"
printf  "  ║${NC}    Boot time    %-44s${BOLD}${GREEN}║\n" "${ELAPSED}s"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  CREDENTIALS                                                  ${BOLD}${GREEN}║"
echo -e "  ║${NC}    pgAdmin    admin@undercity.gg / undercity_admin             ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Redis GUI  admin / undercity_admin                          ${BOLD}${GREEN}║"
echo -e "  ║${NC}    BullBoard  admin / undercity_admin                          ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Grafana    admin / undercity_admin                          ${BOLD}${GREEN}║"
echo "  ╠══════════════════════════════════════════════════════════════╣"
echo -e "  ║${NC}  COMMANDS                                                     ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Stop    →  bash scripts/dev-stop.sh                        ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Reset   →  bash scripts/dev-stop.sh --reset                ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Health  →  bash scripts/dev-health.sh                      ${BOLD}${GREEN}║"
echo -e "  ║${NC}    Verify  →  bash scripts/verify-localhost.sh                ${BOLD}${GREEN}║"
echo "  ╚══════════════════════════════════════════════════════════════╝"
echo -e "${NC}"
