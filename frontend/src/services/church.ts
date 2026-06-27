/**
 * church.ts — Frontend API service for Church system
 *
 * Features:
 *   Rings              → GET /church/rings (public)
 *   Charity Fund       → tiered daily pool (5 tiers)
 *   Marriage Records   → GET /church/records (public)
 *   Attack Reveal      → $1M, 35% chance, ONE-SHOT
 *   Tithe              → $100K/week minimum
 *   Gang Bail Prayer   → gang-only, 25% cost, 25% chance
 *   Charity Donate     → min $1K, 5 tiers
 *   Marriage Proposal  → rings, accept/reject/delay
 *   Wedding Ceremony   → both donate, church day bonus
 *   Monthly Blessing   → both visit church same day
 *   Divorce            → filer loses donation
 *   Honeymoon          → both in Hawaii, monthly renewal
 */
import { apiCall, publicCall } from "./api";

// ─── Types ────────────────────────────────────────────────────

export interface RingType {
  id:         number;
  name:       string;
  slug:       string;
  cost:       string;
  rarity:     "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";
  icon_color: string;
  sort_order: number;
}

export interface MarriageProposal {
  id:             number;
  proposer_id:    number;
  recipient_id:   number;
  ring_type_id:   number;
  ring_name:      string;
  ring_slug:      string;
  status:         string;
  message:        string | null;
  expires_at:     string;
  proposer_name?: string;
  recipient_name?: string;
  created_at:     string;
}

export interface Marriage {
  id:                    number;
  player1_id:            number;
  player2_id:            number;
  player1_name:          string;
  player2_name:          string;
  ring_name:             string;
  ring_slug:             string;
  ring_rarity:           string;
  ring_color:            string;
  wedding_donation:      string;
  is_church_day_wedding: boolean;
  blessing_last_renewed: string | null;
  blessing_expires_at:   string | null;
  honeymoon_completed:   boolean;
  status:                "active" | "divorced" | "widowed";
  wedding_date:          string;
  days_together:         number | null;
}

export interface CharityTier {
  threshold: string;
  label:     string;
  perk:      string;
}

export interface CharityPool {
  totalPool:      string;
  threshold:      string;  // kept for backwards compat
  percentFull:    number;
  buffActive:     boolean;
  buffExpires:    string | null;
  topDonors:      { username: string; total: string }[];
  // new tiered fields
  currentTier?:   number;
  nextTierAt?:    string | null;
  nextTierName?:  string | null;
  tiersUnlocked?: number[];
}

export interface ChurchStatus {
  isChurchDay:          boolean;
  nextChurchDay:        string;
  marriage:             Marriage | null;
  pendingProposals:     MarriageProposal[];
  sentProposals:        MarriageProposal[];
  activeTithe:          { weekly_amount: string; next_deduction_at: string } | null;
  charityPool:          CharityPool;
  jailPrayerCooldown:   string | null;
  rings:                RingType[];
}

export interface MarriageRecord {
  marriage_id:           number;
  player1_name:          string;
  player2_name:          string;
  ring_name:             string;
  ring_slug:             string;
  ring_rarity:           string;
  ring_color:            string;
  wedding_donation:      string;
  is_church_day_wedding: boolean;
  wedding_date:          string;
  status:                string;
  honeymoon_completed:   boolean;
  days_together:         number | null;
}

// ─── API ──────────────────────────────────────────────────────

export const churchAPI = {
  // Public
  getRings: () =>
    publicCall<{ rings: RingType[] }>("/v1/church/rings"),

  getCharity: () =>
    publicCall<CharityPool>("/v1/church/charity"),

  getRecords: (page = 1) =>
    publicCall<{ data: MarriageRecord[]; pagination: { total: number; page: number } }>(
      `/v1/church/records?page=${page}`
    ),

  // Auth required
  getStatus: () =>
    apiCall<ChurchStatus>("/church/status"),

  // Attack reveal — $1M, 35% chance, ONE-SHOT ONLY
  revealAttacker: (attackId: number) =>
    apiCall<{ revealed: boolean; attackerName: string | null; walletMoney: string }>(
      "/church/reveal-attacker",
      { method: "POST", body: JSON.stringify({ attackId }) }
    ),

  // Tithe — $100K/week minimum
  setupTithe: (weeklyAmount: number) =>
    apiCall<{ tithe: unknown; message: string }>(
      "/church/tithe",
      { method: "POST", body: JSON.stringify({ weeklyAmount }) }
    ),

  cancelTithe: () =>
    apiCall<{ message: string }>("/church/tithe", { method: "DELETE" }),

  // Gang bail prayer — requires targetUsername (gang member only)
  pray: (targetUsername: string) =>
    apiCall<{ succeeded: boolean; message: string; walletMoney: string; bailAmount: string }>(
      "/church/pray",
      { method: "POST", body: JSON.stringify({ targetUsername }) }
    ),

  // Charity — tiered daily system, min $1K
  donateToCharity: (amount: number) =>
    apiCall<{
      totalPool:     string;
      currentTier:   number;
      nextTierAt:    string | null;
      nextTierName:  string | null;
      percentToNext: number;
      tiersUnlocked: number[];
      walletMoney:   string;
    }>(
      "/church/charity/donate",
      { method: "POST", body: JSON.stringify({ amount }) }
    ),

  // Marriage
  propose: (recipientUsername: string, ringSlug: string, message?: string) =>
    apiCall<{ proposal: MarriageProposal; message: string }>(
      "/church/propose",
      { method: "POST", body: JSON.stringify({ recipientUsername, ringSlug, message }) }
    ),

  respond: (proposalId: number, response: "accepted" | "rejected" | "delayed") =>
    apiCall<{ message: string }>(
      `/church/proposal/${proposalId}/respond`,
      { method: "POST", body: JSON.stringify({ response }) }
    ),

  completeCeremony: (proposalId: number, donation: number) =>
    apiCall<{ marriage: Marriage; message: string; walletMoney: string }>(
      `/church/ceremony/${proposalId}`,
      { method: "POST", body: JSON.stringify({ donation }) }
    ),

  renewBlessing: () =>
    apiCall<{ message: string; bothVisited: boolean; expires: string | null }>(
      "/church/blessing/renew",
      { method: "POST", body: JSON.stringify({}) }
    ),

  divorce: () =>
    apiCall<{ message: string; payoutTo: string; payoutAmount: string }>(
      "/church/divorce",
      { method: "POST", body: JSON.stringify({}) }
    ),

  checkHoneymoon: () =>
    apiCall<{
      eligible: boolean; completed: boolean;
      bothInHawaii: boolean; spouseInHawaii: boolean;
      message: string; monthlyActive?: boolean;
    }>("/church/honeymoon"),
  // Respond to divorce proposal
  respondToDivorce: (response: "accept" | "reject") =>
    apiCall<{ message: string; payoutAmount?: string }>( 
      "/church/divorce/respond",
      { method: "POST", body: JSON.stringify({ response }) }
    ),

  // Sunday Mass
  getSundayMassStatus: () =>
    apiCall<{
      isChurchDay: boolean; inGang: boolean; attended: boolean;
      gangId: number | null; attendedCount: number; totalMembers: number;
      threshold: number; buffActive: boolean;
    }>("/church/sunday-mass"),

  attendSundayMass: () =>
    apiCall<{ message: string; buffActivated: boolean }>(
      "/church/sunday-mass/attend",
      { method: "POST", body: "{}" }
    ),

  forgiveMassAbsence: (targetUserId: number) =>
    apiCall<{ message: string }>(
      "/church/sunday-mass/forgive",
      { method: "POST", body: JSON.stringify({ targetUserId }) }
    ),

  // Settlement (mutual divorce)
  agreeToSettlement: () =>
    apiCall<{ message: string; bothAgreed: boolean; cooldownUntil?: string }>(
      "/church/settlement",
      { method: "POST", body: "{}" }
    ),

  // Solo blessing (widowed)
  activateSoloBlessing: () =>
    apiCall<{ message: string }>(
      "/church/solo-blessing/activate",
      { method: "POST", body: "{}" }
    ),

  renewSoloBlessing: () =>
    apiCall<{ message: string; expires: string }>(
      "/church/solo-blessing/renew",
      { method: "POST", body: "{}" }
    ),

  // Veteran support
  sponsorMarriage: (newbieUsername: string, ringSlug: string, donationAmount: number) =>
    apiCall<{ message: string; walletMoney: string }>(
      "/church/sponsor-marriage",
      { method: "POST", body: JSON.stringify({ newbieUsername, ringSlug, donationAmount }) }
    ),
};
