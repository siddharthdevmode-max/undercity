/**
 * jail.ts — Frontend API for Jail/Bail system
 *
 * GET  /jail/status              → own jail + bail amount
 * GET  /jail/status/:username    → another player's jail status
 * POST /jail/bail                → post bail for self (100% cost, guaranteed)
 * POST /jail/bail/:username      → post bail for another player
 */
import { apiCall } from "./api";

export interface JailStatus {
  inJail:               boolean;
  inFederalJail:        boolean;
  jailRemaining:        number;
  federalJailRemaining: number;
  bailAmount:           string;
  bailAvailable:        boolean;
  username?:            string;
}

export const jailAPI = {
  getStatus: () =>
    apiCall<JailStatus>("/jail/status"),

  getStatusFor: (username: string) =>
    apiCall<JailStatus>(`/jail/status/${username}`),

  postBailSelf: () =>
    apiCall<{ message: string; walletMoney: string; bailAmount: string }>(
      "/jail/bail",
      { method: "POST", body: "{}" }
    ),

  postBailFor: (username: string) =>
    apiCall<{ message: string; walletMoney: string; bailAmount: string }>(
      `/jail/bail/${username}`,
      { method: "POST", body: "{}" }
    ),
};
