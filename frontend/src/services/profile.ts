import { apiCall } from "./api";

export interface ProfileUser {
  id:            number;
  username:      string;
  level:         number;
  money:         number;
  points:        number;
  nerve:         number;
  max_nerve:     number;
  life:          number;
  max_life:      number;
  energy:        number;
  max_energy:    number;
  happiness:     number;
  created_at:    string;
  last_seen_at:  string | null;
  last_crime_at: string | null;
  current_city:  string;
  is_memorial:   boolean;
  memorial_message: string | null;
}

export interface CrimeStats {
  total_crimes:       number;
  total_attempts:     number;
  total_successes:    number;
  total_failures:     number;
  total_crit_failures: number;
}

export interface TopCrime {
  crime_id:   number;
  name:       string;
  crime_key:  string;
  attempts:   number;
  successes:  number;
  crime_level: number;
}

export interface MarriageInfo {
  marriage_id:           number;
  marriage_status:       "active" | "widowed";
  wedding_date:          string;
  wedding_donation:      string;
  is_church_day_wedding: boolean;
  honeymoon_completed:   boolean;
  blessing_expires_at:   string | null;
  ring_name:             string;
  ring_slug:             string;
  ring_rarity:           string;
  ring_color:            string;
  spouse_name:           string;
  spouse_id:             number;
  days_together:         number | null;
}

export interface PvpStats {
  total_attacks:      number;
  total_mugged:       number;
  total_hospitalized: number;
  total_stolen:       string;
}

export interface ProfileResponse {
  user:       ProfileUser;
  crimeStats: CrimeStats;
  topCrime:   TopCrime | null;
  marriage:   MarriageInfo | null;
  pvpStats:   PvpStats;
}

export const profileAPI = {
  get: (username: string): Promise<ProfileResponse> =>
    apiCall<ProfileResponse>(`/profile/${username}`),
};
