import type { Application } from "express";

import { bruteForceProtection } from "../middleware/rateLimiter";

// Infrastructure
import healthRoutes from "./healthRoutes";
import honeypotRoutes from "./honeypotRoutes";
import challengeRoutes from "./challengeRoutes";

// Auth & account
import authRoutes from "./authRoutes";
import mfaRoutes from "./mfaRoutes";
import gdprRoutes from "./gdprRoutes";
import supportRoutes from "./supportRoutes";

// Core gameplay
import crimeRoutes from "./crimeRoutes";
import gymRoutes from "./gymRoutes";
import attackRoutes from "./attackRoutes";
import statsRoutes from "./statsRoutes";
import battleStatRoutes from "./battleStatRoutes";
import jailRoutes from "./jailRoutes";

// Economy
import bankRoutes from "./bankRoutes";
import marketRoutes from "./marketRoutes";
import inventoryRoutes from "./inventoryRoutes";
import jobRoutes from "./jobRoutes";
import propertyRoutes from "./propertyRoutes";
import casinoRoutes from "./casinoRoutes";
import travelRoutes from "./travelRoutes";

// Social
import gangRoutes from "./gangRoutes";
import linkedGangsRoutes from "./linkedGangsRoutes";
import gangWarsRoutes from "./gangWarsRoutes";
import churchRoutes from "./churchRoutes";
import ceremonyRoutes from "./ceremonyRoutes";
import relationshipRoutes from "./relationshipRoutes";
import headhuntRoutes from "./headhuntRoutes";
import messageRoutes from "./messageRoutes";
import notificationRoutes from "./notificationRoutes";
import forumRoutes from "./forumRoutes";
import newspaperRoutes from "./newspaperRoutes";

// Meta
import missionRoutes from "./missionRoutes";
import calendarRoutes from "./calendarRoutes";
import leaderboardRoutes from "./leaderboardRoutes";
import profileRoutes from "./profileRoutes";
import referralRoutes from "./referralRoutes";
import creditRoutes from "./creditRoutes";
import announcementsRoutes from "./announcementsRoutes";
import gameConfigRoutes from "./gameConfigRoutes";

// Platform
import paymentRoutes from "./paymentRoutes";
import adminRoutes from "./adminRoutes";

export function registerApiRoutes(app: Application): void {
  // Infrastructure
  app.use("/api/v1/health", healthRoutes);
  app.use("/api/health", healthRoutes);

  // Auth & account
  app.use("/api/v1/auth", bruteForceProtection, authRoutes);
  app.use("/api/v1/mfa", mfaRoutes);
  app.use("/api/v1/gdpr", gdprRoutes);
  app.use("/api/v1/support", supportRoutes);

  // Core gameplay
  app.use("/api/v1/crimes", crimeRoutes);
  app.use("/api/v1/gym", gymRoutes);
  app.use("/api/v1/attack", attackRoutes);
  app.use("/api/v1/stats", statsRoutes);
  app.use("/api/v1/battle-stats", battleStatRoutes);
  app.use("/api/v1/jail", jailRoutes);

  // Economy
  app.use("/api/v1/bank", bankRoutes);
  app.use("/api/v1/market", marketRoutes);
  app.use("/api/v1/inventory", inventoryRoutes);
  app.use("/api/v1/jobs", jobRoutes);
  app.use("/api/v1/properties", propertyRoutes);
  app.use("/api/v1/casino", casinoRoutes);
  app.use("/api/v1/travel", travelRoutes);

  // Social
  app.use("/api/v1/gang", gangRoutes);
  app.use("/api/v1/linked-gangs", linkedGangsRoutes);
  app.use("/api/v1/gang-wars", gangWarsRoutes);
  app.use("/api/v1/church", churchRoutes);
  app.use("/api/v1/ceremony", ceremonyRoutes);
  app.use("/api/v1/relationships", relationshipRoutes);
  app.use("/api/v1/headhunt", headhuntRoutes);
  app.use("/api/v1/messages", messageRoutes);
  app.use("/api/v1/notifications", notificationRoutes);
  app.use("/api/v1/forum", forumRoutes);
  app.use("/api/v1/newspaper", newspaperRoutes);

  // Meta
  app.use("/api/v1/missions", missionRoutes);
  app.use("/api/v1/calendar", calendarRoutes);
  app.use("/api/v1/leaderboard", leaderboardRoutes);
  app.use("/api/v1/profile", profileRoutes);
  app.use("/api/v1/referral", referralRoutes);
  app.use("/api/v1/credits", creditRoutes);
  app.use("/api/v1/announcements", announcementsRoutes);
  app.use("/api/v1/game-config", gameConfigRoutes);

  // Platform
  app.use("/api/v1/payments", paymentRoutes);
  app.use("/api/v1/challenge", challengeRoutes);
  app.use("/api/v1/admin", adminRoutes);

  // Must stay last among real routes
  app.use(honeypotRoutes);
}
