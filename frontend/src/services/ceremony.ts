/**
 * ceremony.ts — Frontend API for Wedding Ceremony system
 *
 * Witness Management:
 *   POST /ceremony/invite-witness
 *   POST /ceremony/accept-invite
 *   POST /ceremony/decline-invite
 *   GET  /ceremony/:id/witnesses
 *
 * Ceremony Flow:
 *   POST /ceremony/:id/ready
 *   POST /ceremony/:id/chat
 *   POST /ceremony/:id/start-reception
 *
 * Reception Games:
 *   POST /ceremony/:id/trivia
 *   POST /ceremony/:id/coin
 *   POST /ceremony/:id/donate
 *
 * Album:
 *   GET  /ceremony/:id/album
 */
import { apiCall } from "./api";

export interface WitnessInfo {
  id:       number;
  username: string;
  status:   "pending" | "accepted" | "declined" | "attended";
}

export interface WitnessList {
  player1Side: WitnessInfo[];
  player2Side: WitnessInfo[];
  maxPerSide:  number;
}

export interface ChatMessage {
  id:        number;
  userId:    number;
  username:  string;
  message:   string;
  type:      "vow" | "chat" | "system" | "toast";
  timestamp: string;
}

export interface CoinFlipResult {
  id:      number;
  player1: string;
  player2: string;
  bet:     number;
  winner:  string;
  side:    "heads" | "tails";
}

export interface MarriageAlbum {
  album: {
    marriage_id:          number;
    chat_log:             ChatMessage[];
    trivia_qa:            unknown[];
    coin_results:         CoinFlipResult[];
    witness_list:         string[];
    total_donated:        string;
    reception_started_at: string | null;
    reception_ended_at:   string | null;
  };
  witnesses: WitnessInfo[];
  marriage:  {
    player1_name:     string;
    player2_name:     string;
    ring_name:        string;
    wedding_donation: string;
    wedding_date:     string;
    reception_minutes: number;
  };
}

export const ceremonyAPI = {
  // Witness management
  inviteWitness: (marriageId: number, witnessUsername: string, side: "player1" | "player2") =>
    apiCall<{ message: string }>("/ceremony/invite-witness", {
      method: "POST",
      body: JSON.stringify({ marriageId, witnessUsername, side }),
    }),

  acceptInvite: (marriageId: number) =>
    apiCall<{ message: string }>("/ceremony/accept-invite", {
      method: "POST",
      body: JSON.stringify({ marriageId }),
    }),

  declineInvite: (marriageId: number) =>
    apiCall<{ message: string }>("/ceremony/decline-invite", {
      method: "POST",
      body: JSON.stringify({ marriageId }),
    }),

  getWitnesses: (marriageId: number) =>
    apiCall<WitnessList>(`/ceremony/${marriageId}/witnesses`),

  // Ceremony flow
  signalReady: (marriageId: number) =>
    apiCall<{ message: string }>(`/ceremony/${marriageId}/ready`, {
      method: "POST",
      body: "{}",
    }),

  sendChat: (marriageId: number, message: string, type: "vow" | "chat" | "toast" = "chat") =>
    apiCall<{ message: string; chatMessage: ChatMessage }>(
      `/ceremony/${marriageId}/chat`,
      { method: "POST", body: JSON.stringify({ message, type }) }
    ),

  startReception: (marriageId: number) =>
    apiCall<{ receptionEndsAt: string; minutes: number }>(
      `/ceremony/${marriageId}/start-reception`,
      { method: "POST", body: "{}" }
    ),

  // Games
  submitTrivia: (marriageId: number, question: string) =>
    apiCall<{ message: string }>(`/ceremony/${marriageId}/trivia`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  coinFlip: (marriageId: number, player1Name: string, player2Name: string, betAmount: number) =>
    apiCall<CoinFlipResult>(`/ceremony/${marriageId}/coin`, {
      method: "POST",
      body: JSON.stringify({ player1Name, player2Name, betAmount }),
    }),

  donate: (marriageId: number, amount: number) =>
    apiCall<{ message: string; walletMoney: string }>(
      `/ceremony/${marriageId}/donate`,
      { method: "POST", body: JSON.stringify({ amount }) }
    ),

  // Album
  getAlbum: (marriageId: number) =>
    apiCall<MarriageAlbum>(`/ceremony/${marriageId}/album`),
};
