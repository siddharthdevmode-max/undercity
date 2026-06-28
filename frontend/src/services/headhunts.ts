/**
 * headhunts.ts — Frontend API service for Headhunt system
 */
import { apiCall, publicCall } from "./api";

export type HeadhuntColour = "red" | "green" | "blue" | "black";

export interface Headhunt {
  status: "active" | "claimed" | "expired";
  id: number;
  amount: string;
  total_cost: string;
  colour: HeadhuntColour;
  is_anonymous: boolean;
  is_npc: boolean;
  npc_name: string | null;
  revealed: boolean;
  expires_at: string;
  created_at: string;
  placer_name: string;
  target_name: string;
  target_level?: number;
  relationship?: string;
}

export interface HeadhuntStats {
  placed: number;
  received: number;
  claimed: number;
  survived: number;
  active: { count: number; totalValue: string };
}

export const headhuntAPI = {
  // Public board — red headhunts only
  getPublicBoard: (page = 1) =>
    publicCall<{
      data: Headhunt[];
      pagination: { total: number; totalPages: number; page: number };
    }>(`/v1/headhunt/board/public?page=${page}`),

  // Underworld board — friends/faction/NPC
  getUnderworldBoard: () =>
    apiCall<{ headhunts: Headhunt[] }>("/headhunt/board/underworld"),

  // Headhunts targeting me
  getOnMe: () =>
    apiCall<{ headhunts: Headhunt[]; totalValue: string; count: number }>(
      "/headhunt/on-me",
    ),

  // My placed headhunts
  getMy: () =>
    apiCall<{ active: Headhunt[]; history: Headhunt[] }>("/headhunt/my"),

  // Profile stats
  getStats: (username: string) =>
    apiCall<HeadhuntStats>(`/headhunt/stats/${username}`),

  // Place headhunt
  place: (targetUsername: string, amount: number) =>
    apiCall<{
      headhunt: Headhunt;
      walletMoney: string;
      colour: HeadhuntColour;
      totalCost: string;
      message: string;
    }>("/headhunt/place", {
      method: "POST",
      body: JSON.stringify({ targetUsername, amount }),
    }),

  // Reveal anonymous placer (church investigation)
  reveal: (headhuntId: number) =>
    apiCall<{
      succeeded: boolean;
      placerName: string | null;
      walletMoney: string;
      amountPaid: string;
    }>(`/headhunt/reveal/${headhuntId}`, { method: "POST", body: "{}" }),
};
