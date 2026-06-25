/**
 * church.ts — Frontend API service for Church system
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

export interface ChurchStatus {
  isChurchDay:          boolean;
  nextChurchDay:        string;
  marriage:             Marriage | null;
  pendingProposals:     MarriageProposal[];
  sentProposals:        MarriageProposal[];
  activeTithe:          { weekly_amount: string; next_deduction_at: string } | null;
  charityPool:          CharityPool;
  confesssionCooldown:  string | null;
  jailPrayerCooldown:   string | null;
  rings:                RingType[];
}

export interface CharityPool {
  totalPool:    string;
  threshold:    string;
  percentFull:  number;
  buffActive:   boolean;
  buffExpires:  string | null;
  topDonors:    { username: string; total: string }[];
}

export interface MarriageRecord {
  marriage_id:           number;
  player1_name:          string;
  player2_name:          string;
  ring_name:             string;
  ring_slug:             string;
  ring_rarity:           string;
  ring_color:            string;
  ring_cost:             string;
  wedding_donation:      string;
  is_church_day_wedding: boolean;
  wedding_date:          string;
  status:                string;
  honeymoon_completed:   boolean;
  days_together:         number | null;
}

// ─── API ──────────────────────────────────────────────────────

export const churchAPI = {
  // Public endpoints
  getRings: () =>
    publicCall<{ rings: RingType[] }>("/v1/church/rings"),

  getCharity: () =>
    publicCall<CharityPool>("/v1/church/charity"),

  getRecords: (page = 1) =>
    publicCall<{ data: MarriageRecord[]; pagination: { total: number; page: number } }>(
      `/v1/church/records?page=${page}`
    ),

  // Auth endpoints
  getStatus: () =>
    apiCall<ChurchStatus>("/church/status"),

  // Confession
  confess: (amount: number) =>
    apiCall<{ trustGained: number; cooldownUntil: string; walletMoney: string }>(
      "/church/confess",
      { method: "POST", body: JSON.stringify({ amount }) }
    ),

  // Attack reveal
  revealAttacker: (attackId: number) =>
    apiCall<{ revealed: boolean; attackerName: string | null; walletMoney: string }>(
      "/church/reveal-attacker",
      { method: "POST", body: JSON.stringify({ attackId }) }
    ),

  // Tithe
  setupTithe: (weeklyAmount: number) =>
    apiCall<{ tithe: unknown; message: string }>(
      "/church/tithe",
      { method: "POST", body: JSON.stringify({ weeklyAmount }) }
    ),

  cancelTithe: () =>
    apiCall<{ message: string }>("/church/tithe", { method: "DELETE" }),

  // Jail prayer
  pray: () =>
    apiCall<{ succeeded: boolean; message: string; walletMoney: string; nextChance: number }>(
      "/church/pray",
      { method: "POST", body: JSON.stringify({}) }
    ),

  // Charity
  donateToCharity: (amount: number) =>
    apiCall<{ totalPool: string; percentFull: number; buffTriggered: boolean; walletMoney: string }>(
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
    apiCall<{ eligible: boolean; completed: boolean; message: string }>(
      "/church/honeymoon"
    ),
};
