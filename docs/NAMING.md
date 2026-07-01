# UNDERCITY — NAMING CONVENTIONS

This document locks every name in the game. Once a name is here, it does NOT change without a formal decision. Consistency matters more than perfection.

Last updated: 2026-07-01

---

## CURRENCY

| Concept          | Locked Name | DB Column | Notes                                  |
| :--------------- | :---------- | :-------- | :------------------------------------- |
| In-game money    | dollars     | `money`   | Displayed as "$"                       |
| Premium currency | credits     | `credits` | Earned via gameplay + purchase bonuses |

Credits earning sources:

- Crime specials (one-time discovery)
- Gang wars (participation)
- Gang crimes (participation)
- Mission completion
- Black Card pack purchase → +100 credits PER pack (100 packs = 10,000 credits)
- Golden Card pack purchase → +500 credits PER pack (100 packs = 50,000 credits)

TIER SYSTEM (redesigned for fairness — no subscriptions):

player → free (default tier)
black_card → citizen tier (activated from Black Card item)
golden_card → contributor tier (activated from Golden Card item)

Both cards work identically as products:

- Bought in packs (buyable quantity)
- Give credits bonus per pack purchased
- TRADEABLE on player market (creates economy)
- Use = activate 1 month of tier status
- Player can stockpile cards for future use

Credits CANNOT be bought directly (prevents pay-to-win).
They come as a BONUS with card purchases only.

The primary product is the CARD (activatable + tradeable item).
Credits are the bonus. Cards are the real value.

---

## COMBAT & LIFE RESOURCES

| Concept       | Locked Name   | DB Column                         | Range        |
| :------------ | :------------ | :-------------------------------- | :----------- |
| Health        | health        | `life` (legacy — DB column stays) | 0-100+       |
| Nerve         | nerve         | `nerve`                           | 0-max_nerve  |
| Energy        | energy        | `energy`                          | 0-max_energy |
| Happiness     | happiness     | `happiness`                       | 0-100        |
| Casino Tokens | casino tokens | `casino_tokens`                   | 0-100 daily  |

Note: The DB column is `life` for historical reasons. Frontend displays "Health". This is intentional — renaming DB column is high-risk for zero gain.

---

## PROGRESSION

| Concept    | Locked Name | DB Column            |
| :--------- | :---------- | :------------------- |
| Level      | level       | `level`              |
| Experience | experience  | (via crimes/actions) |

---

## SOCIAL UNITS

| Concept      | Locked Name  | Description                                                                    |
| :----------- | :----------- | :----------------------------------------------------------------------------- |
| Gang         | gang         | Player group, formed anytime                                                   |
| Alliance     | alliance     | Political grouping of gangs, no mechanical benefits, pure loyalty pledge       |
| Linked Gangs | linked_gangs | Earned status via respect + influence + avg battle stats — mechanical benefits |

---

## PLACES

| Concept      | Locked Name  | Notes                                                             |
| :----------- | :----------- | :---------------------------------------------------------------- |
| Main city    | Undercity    | The world                                                         |
| City jail    | city_jail    | Normal crime jail                                                 |
| Federal jail | federal_jail | Federal crime jail, no bail                                       |
| Hospital     | hospital     | Recovery from attacks/crimes                                      |
| The Pillar   | the_pillar   | Universal spiritual place (replaces "Church" — no religious bias) |

The Pillar features:

- Pledge (weekly donation for benefits — replaces "Tithe")
- Prayer (universal — kept)
- Blessing (universal — kept)
- Gang Gathering (replaces "Sunday Mass" — no day bias)
- Marriage / Ceremony (still happens here)

---

## ACTIONS

| Concept  | Locked Name | Notes                                         |
| :------- | :---------- | :-------------------------------------------- |
| Crime    | crime       | Solo player action                            |
| Attack   | attack      | PvP combat                                    |
| Headhunt | headhunt    | Bounty on player, claimed by hospitalising    |
| Contract | contract    | Player-to-player mission with standing stakes |
| Mission  | mission     | NPC-given task                                |

---

## ATTACK OUTCOMES (attacker chooses if they win)

1. **Leave** — walk away, no damage to opponent
2. **Mug** — steal money, opponent stays free
3. **Hospitalise** — send opponent to hospital
4. **Contract Complete** — fulfil an active contract on target

If attacker loses → no choice, may be hospitalised.

---

## CONTRACT STANDING SYSTEM

| Stars | Max Active Contracts | Access Level                  |
| :---: | :------------------: | :---------------------------- |
|   0   |          1           | Beginner contracts only       |
|   1   |          2           | Beginner + easy               |
|   2   |          3           | Up to medium                  |
|   3   |          4           | Up to hard                    |
|   4   |          5           | Up to expert                  |
|   5   |          6           | All contracts including elite |

Each star = merit unlocked + more perks.

---

## PLEDGE SYSTEM (replaces Tithe)

Weekly donation to The Pillar in exchange for benefits.

Rules:

- Minimum: $100,000/week
- Active pledge → 1.5x happiness regen (or similar benefit)
- Cancel anytime
- Auto-deducted weekly

---

## THINGS THAT ARE STILL TBD

These names/mechanics are NOT locked yet:

- What does Alliance actually DO gameplay-wise beyond politics?
- Linked Gangs mechanical benefits?
- Contract categories (hospitalise, mug, steal, deliver, other)?
- Standing decay over time?
- Contract expiry timing?
- Districts (Influence mechanic)?
- NPC gang assault mechanics?

We lock these as we get to them.
