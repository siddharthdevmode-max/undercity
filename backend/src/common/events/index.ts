/**
 * Central event registry.
 * Import domain events from here, never from module internals.
 * Blueprint §1.2 — barrel exports define the public interface.
 */

export { DomainEvent } from "./DomainEvent";
export { eventBus } from "./EventBus";

// ── Event Type Constants (no magic strings anywhere) ──────────
export const EventTypes = {
  // Identity
  USER_REGISTERED: "identity.user.registered",
  USER_LOGGED_IN: "identity.user.logged_in",
  USER_BANNED: "identity.user.banned",
  SESSION_REVOKED: "identity.session.revoked",

  // Economy
  MONEY_TRANSFERRED: "economy.money.transferred",
  TRADE_COMPLETED: "economy.trade.completed",
  MARKET_LISTING_ADDED: "economy.market.listing_added",

  // Combat
  CRIME_COMMITTED: "combat.crime.committed",
  PLAYER_ATTACKED: "combat.player.attacked",
  PLAYER_JAILED: "combat.player.jailed",

  // Social
  MESSAGE_SENT: "social.message.sent",
  GANG_FORMED: "social.gang.formed",

  // World
  PLAYER_TRAVELLED: "world.player.travelled",

  // Characters
  STAT_INCREASED: "characters.stat.increased",
  LEVEL_UP: "characters.level.up",

  // Systems
  GAME_TICK: "systems.game.tick",

  // Moderation
  PLAYER_REPORTED: "moderation.player.reported",
  ACTION_TAKEN: "moderation.action.taken",
} as const;

export type EventType = (typeof EventTypes)[keyof typeof EventTypes];
