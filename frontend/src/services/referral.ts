import { apiCall } from "./api";

export interface ReferralMilestone {
  level_reached: number;
  reward_type: "citizen" | "contributor";
  reward_days: number;
  granted_at: string;
}

export interface ReferralEntry {
  username: string;
  level: number;
  joinedAt: string;
  lastMilestone: number | null;
}

export interface ReferralStats {
  referralCode: string | null;
  totalReferrals: number;
  milestonesGranted: number;
  totalCitizenDays: number;
  totalContributorDays: number;
  referrals: ReferralEntry[];
}

export const referralAPI = {
  getCode: (): Promise<{ referralCode: string }> =>
    apiCall("/referral/my-code"),

  applyCode: (code: string): Promise<{ applied: boolean; message: string }> =>
    apiCall("/referral/apply", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),

  getStats: (): Promise<ReferralStats> => apiCall("/referral/stats"),
};
