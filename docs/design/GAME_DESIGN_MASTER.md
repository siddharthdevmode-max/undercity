# UNDERCITY — GAME DESIGN MASTER DOCUMENT

This is the living design bible. Every game design decision you make is captured here so your vision is preserved.

Not code — vision.

Last updated: 2026-07-01

---

## CORE PHILOSOPHY

Undercity is not a Torn clone. It is a **modern, fair, culturally-neutral crime MMO** with deeper systems.

### What makes Undercity different from Torn

1. **The Pillar** (not Church) — universal, no religious bias
2. **Contracts system** — player-to-player missions with reputation stakes
3. **Influence + Districts** — fair gang war matchmaking based on activity, not just stats
4. **Alliance vs Linked Gangs** — separate concepts (political vs earned)
5. **Attack outcomes** — attacker chooses (leave/mug/hospitalise/contract)
6. **Credits cannot be bought directly** — earned or bonus only
7. **Standing/Stars system** — reputation matters
8. **Modern tech stack** — TypeScript, TanStack Query, real-time sockets

---

## CONTRACT SYSTEM (DEEP DIVE)

### Concept

Players place contracts on other players as public missions with rewards + reputation stakes.

### How it works

1. Player A opens contract board
2. Places a contract with:
   - Target player (or general — "any hospitalisation")
   - Condition (e.g. "mug me 10 times in a day")
   - Reward ($X)
   - Time limit
   - Optional: anonymous placement (extra fee)
3. Contract appears on public board
4. Only 1 accepter at a time (per contract)
5. Accepter must complete within time limit
6. On completion:
   - Reward paid
   - Standing gained
   - Contract moves to "Completed Board" — shows placer + completer
   - If anonymous → placer stays hidden even after completion
7. On failure:
   - No reward
   - Standing lost
   - Contract returns to board OR expires

### Standing System (Reputation)

Reputation is measured in stars (0-5).

| Stars | Max Active Contracts | Contract Access     |
| :---: | :------------------: | :------------------ |
|   0   |          1           | Beginner only       |
|   1   |          2           | Beginner + easy     |
|   2   |          3           | Up to medium        |
|   3   |          4           | Up to hard          |
|   4   |          5           | Up to expert        |
|   5   |          6           | All including elite |

Each star reached unlocks a merit + new perks.

### Difficulty scaling examples

**Beginner** (0 stars):

- "Mug me 10 times in a day" → $2M reward
- "Send player X to hospital once" → $500K reward

**Elite** (5 stars):

- "Hospitalise target for 8+ hours" → $50M reward
  - Normal hospital = 2.5-4 hours
  - Requires: merits + gang upgrades + education to extend hospital time
- "Complete 50 hospitalisations in a week" → $200M reward

### Anonymous placement

- Costs extra fee (scales with difficulty)
- Placer identity hidden on public board
- Placer identity hidden on completed board too
- No way to reveal (unlike headhunts where target can pay to reveal)

### Contract categories (TBD)

- hospitalise
- mug
- steal specific item
- deliver item
- destroy property
- others?

---

## GANG WAR FAIRNESS (DEEP DIVE)

### The problem with Torn

Wars matched purely on stats create unfair fights. A small hyper-active gang can be crushed by a bigger less-active gang.

### The Undercity solution

Match based on 3 factors:

1. **Respect** — earned from gang wars (win OR lose)
2. **Influence** — district-based activity metric
3. **Average Battle Stats** — mean of gang member stats

### Influence Mechanic

- Districts exist in Undercity
- Twice per week, NPC gangs assault districts
- Gang response measures activity
- High response rate → high influence
- Low response → low influence

Example:

- Gang A: 50 members, huge stats, low activity → low influence
- Gang B: 20 members, decent stats, high activity → high influence
- These can now war fairly

### Why this matters

Matchmaking becomes fair. A dedicated small gang can compete with a lazy big gang.

---

## LINKED GANGS vs ALLIANCE (CRITICAL DISTINCTION)

### Alliance

- **Formation:** Anytime, player choice
- **Threshold:** None
- **Benefits:** POLITICAL only, no game mechanics
- **Example:** 3 factions pledge loyalty to gang X → they protect X in wars

### Linked Gangs

- **Formation:** Requires leader/council decision
- **Threshold:** High respect + influence + avg battle stats
- **Benefits:** MECHANICAL (specific benefits TBD)
- **Concept:** Earned prestige, not political

---

## ATTACK SYSTEM (DEEP DIVE — TBD)

Deferred until later. High-level:

### Flow

1. Attacker initiates attack on target
2. Turn-based combat (max 30 turns each)
3. Combat ends when:
   - One player defeated
   - Both hit 30 turns
   - Attacker AFK 5 min → auto-timeout (attacker to hospital)

### Attacker wins → chooses outcome

1. **Leave** — walk away, no damage
2. **Mug** — steal money
3. **Hospitalise** — send to hospital
4. **Contract Complete** — fulfil active contract on target

### Attacker loses → no choice

- Takes damage
- May be hospitalised
- No reward

### Details TBD

- What determines turn outcomes?
- Can players flee mid-fight?
- Attack cost (energy? nerve?)
- Newbie protection?
- Concurrent attacks?

---

## PILLAR SYSTEM (RELIGIOUS-NEUTRAL SPIRITUALITY)

The Pillar is Undercity's spiritual/mystical hub. Universal, no cultural bias.

### Features

**Pledge** (replaces Tithe)

- Weekly donation for benefits
- Min $100K/week
- Benefit: 1.5x happiness regen
- Cancel anytime

**Prayer** (universal, kept)

- Prayer for gang member's jail release
- 25% chance success
- Costs 25% of bail amount

**Blessing** (universal, kept)

- Marriage blessing
- Both spouses visit The Pillar same day
- Grants +10% crime rewards, +5% XP

**Gang Gathering** (replaces Sunday Mass)

- Weekly gang attendance event
- If all members attend → gang gets weekly buff
- Leader can forgive absences

**Marriage / Ceremony**

- Full marriage system at The Pillar
- Rings, witnesses, reception
- Full ceremony flow with real-time events

**Charity Pool**

- Global tiered donations
- Server-wide buffs when thresholds hit

---

## CREDITS ECONOMY

Credits are the premium currency.

### Earning

- Crime specials (one-time discovery)
- Gang wars (participation)
- Gang crimes (participation)
- Missions
- Black Card pack purchase → +100 credits per pack
- Golden Card pack purchase → +500 credits per pack

### The Card System (why we don't do subscriptions)

Torn uses monthly subscriptions. This creates "sub anxiety" and players quit
when they can't renew.

Undercity uses CARDS — perishable, tradeable, stockpileable items.

**Black Card (Citizen tier):**

- Bought in packs
- Give +100 credits per pack
- Tradeable on player market
- Activation = 1 month of Citizen tier benefits

**Golden Card (Contributor tier):**

- Bought in packs
- Give +500 credits per pack
- Tradeable on player market
- Activation = 1 month of Contributor tier benefits

**Why this is better than subscriptions:**

1. No monthly renewal anxiety
2. Whales can bulk-buy 100 packs, use over years
3. Casual players can buy 1 card, save for special moments
4. Cards create player-to-player economy (they can be sold)
5. Both tiers are perishable — no "always-on" premium
6. Fair — even non-payers can get Citizen/Contributor by buying cards from other players with dollars

### Tier Rules

- Player = free default
- 1 card = 1 month of tier
- Multiple cards can stack (2 cards = 2 months)
- Cards remain in inventory until activated
- Once activated, timer counts down
- Cannot be transferred once activated (only in card form)

### Spending

- Energy refill (25 credits, once per day)
- Nerve refill (25 credits, once per day)
- Casino tokens refill (25 credits, once per day)
- Expand friend slots (+10 for 20 credits, unlimited)
- Expand enemy slots (+10 for 20 credits, unlimited)
- Expand target slots (+10 for 20 credits, unlimited)

### Rules

- CANNOT buy credits directly with money (no pay-to-win)
- Can be traded between players (future feature)
- Casino tokens: 100 daily free, PvP casino games are free, PvC costs tokens

---

## OPEN QUESTIONS (LOCKED WHEN ANSWERED)

- [ ] Alliance mechanical benefits — currently none, but could add small bonuses?
- [ ] Linked Gangs exact benefits?
- [ ] Contract categories complete list?
- [ ] Standing decay if inactive?
- [ ] Contract expiry rules?
- [ ] District system full spec?
- [ ] NPC gang assault mechanics?
- [ ] Merits list (contract standing rewards)?
- [ ] Gang upgrades list?
- [ ] Education system?

---

## TRAVEL SYSTEM (DEEP DIVE)

### Core Concept

40 cities worldwide. 10 available each week (fixed published rotation). Multiple transport modes tied to player progression. Trade goods for profit. Auto-return on Monday 00:00 GMT.

### 40 Cities (to be designed)

- Each city has unique features
- 4 have overseas banks
- 4 have rehab centers
- 1 has honeymoon (Hawaii)
- All have a gym (train abroad)
- Some have cheap goods for trade profit

### Transport — Air

| Transport    | Ticket Cost | Speed     | Carry    | Requirement                           | When         |
| :----------- | :---------- | :-------- | :------- | :------------------------------------ | :----------- |
| Economy      | full price  | base      | 5 items  | none                                  | every 30 min |
| Airstrip     | -25% ticket | -10% time | 8 items  | own airstrip property                 | anytime      |
| Private Jet  | free        | -20% time | 12 items | own from stock market                 | anytime      |
| Airstrip+Jet | free        | -30% time | 15 items | own both                              | anytime      |
| Business     | free        | -40% time | 20 items | company perks                         | anytime      |
| Super VIP    | free        | -50% time | 30 items | jet+airstrip+contributor+gang respect | anytime      |

Economy flights depart every 30 minutes. Players buy tickets in advance and wait for departure.

### Transport — Sea

| Transport | Cost | Speed     | Carry    | Requirement              |
| :-------- | :--- | :-------- | :------- | :----------------------- |
| Yacht     | free | -10% time | 10 items | own property upgrade     |
| Big Yacht | free | -25% time | 20 items | higher property upgrade  |
| Cruise    | free | -40% time | 30 items | highest property upgrade |

### Weekly Rotation

- 10 cities available per week (fixed published schedule)
- Week starts Monday 00:00 GMT
- Published in wiki for player planning
- Auto-return when week ends
- If player in active fight → return after fight ends

### City Features

- **Gym:** Same stat gains as Undercity. Use energy abroad.
- **Trade goods:** Buy cheap in city, sell at home for profit. Regular items + special trade items.
- **Overseas banks:** 4 cities (already built)
- **Rehab centers:** 4 cities. Pay money to recover from drug addiction.
- **Honeymoon:** Hawaii. Marriage feature.

### Drug Addiction

- Taking too many drugs = addiction stat increases
- High addiction = battle stat debuff
- Very high addiction = kicked from job + education
- Recovery: visit rehab center in specific cities, pay money

### Carrying Capacity

- Measured in item count
- Economy: 5 items
- Scales up with transport tier
- Super VIP / Cruise: 30 items

### Super VIP Access

- Requires: private jet (stock market) + airstrip (property) + contributor tier + gang respect threshold
- Gang respect unlock = tied to gang benefits system

### Rules

- No inter-city travel (must return home first)
- Future update: inter-city routes
- Trade creates economy (buy low, sell high)
