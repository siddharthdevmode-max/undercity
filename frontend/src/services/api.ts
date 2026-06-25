
import { getAuth }   from "firebase/auth";
import type { User, UserTier } from "../types";
import { ApiError }  from "../utils/apiError";
import { getVisitorId } from "./fingerprint";

const API_BASE_URL = (import.meta.env["VITE_API_URL"] as string | undefined)
  ?? "/api";

const REQUEST_TIMEOUT_MS  = 30_000;
const CHALLENGE_TIMEOUT_MS = 8_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new ApiError(`${label} timed out`, 408, "REQUEST_TIMEOUT")),
        ms
      )
    ),
  ]);
}


interface RawUser {
  id:                   number;
  firebase_uid:         string;
  username:             string;
  email:                string;
  level:                number;
  money:                string | number;
  points:               number;
  nerve:                number;
  max_nerve:            number;
  life:                 number;
  max_life:             number;
  energy:               number;
  max_energy:           number;
  happiness:            number;
  jail_until:           string | null;
  hospital_until:       string | null;
  federal_jail_until:   string | null;
  last_crime_at:        string | null;
  last_seen_at:         string | null;
  onboarding_completed: boolean;
  is_admin?:            boolean;
  is_developer?:        boolean;
  is_moderator?:        boolean;
  user_tier?:           UserTier;
  tier_expires_at?:     string | null;
  created_at:           string;
}

function transformUser(raw: RawUser): User {
  return {
    id:          raw.id,
    firebaseUid: raw.firebase_uid,
    username:    raw.username,
    email:       raw.email,
    level:       raw.level,
    money:       typeof raw.money === "string"
      ? parseInt(raw.money, 10)
      : raw.money,
    points:      raw.points,

    nerve:     raw.nerve,
    maxNerve:  raw.max_nerve,
    life:      raw.life,
    maxLife:   raw.max_life,
    energy:    raw.energy    ?? 100,
    maxEnergy: raw.max_energy ?? 100,
    happiness: raw.happiness  ?? 50,

    jailUntil:        raw.jail_until,
    hospitalUntil:    raw.hospital_until    ?? null,
    federalJailUntil: raw.federal_jail_until,
    lastCrimeAt:      raw.last_crime_at,
    lastSeenAt:       raw.last_seen_at      ?? null,

    onboardingCompleted: raw.onboarding_completed ?? false,

    isAdmin:     raw.is_admin     ?? false,
    isDeveloper: raw.is_developer ?? false,
    isModerator: raw.is_moderator ?? false,

    userTier:      raw.user_tier      ?? "player",
    tierExpiresAt: raw.tier_expires_at ?? null,

    createdAt: raw.created_at,
  };
}


const CHALLENGE_TTL_MS = 18_000;

let cachedToken:     { token: string; expiresAt: number } | null = null;
let challengePromise: Promise<string> | null = null;

async function getChallengeToken(firebaseToken: string): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token;
  }

  if (challengePromise) {
    return challengePromise;
  }

  challengePromise = withTimeout(
    fetchChallengeToken(firebaseToken),
    CHALLENGE_TIMEOUT_MS,
    "Challenge token fetch"
  ).finally(() => {
    challengePromise = null; // Clear so next expiry triggers fresh fetch
  });

  return challengePromise;
}

async function fetchChallengeToken(firebaseToken: string): Promise<string> {
  const response = await fetch(`${API_BASE_URL}/challenge`, {
    headers: { Authorization: `Bearer ${firebaseToken}` },
    signal:  AbortSignal.timeout(CHALLENGE_TIMEOUT_MS),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    throw new ApiError(
      String(data["message"] ?? "Failed to get security token"),
      response.status,
      String(data["code"]    ?? "CHALLENGE_ERROR")
    );
  }

  const data = await response.json() as { token: string };

  cachedToken = {
    token:     data.token,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  };

  return data.token;
}


export async function apiCall<T = unknown>(
  endpoint: string,
  options:  RequestInit = {}
): Promise<T> {
  const auth = getAuth();
  const user = auth.currentUser;

  if (!user) {
    throw new ApiError("Not authenticated", 401, "UNAUTHORIZED");
  }

  const firebaseToken = await withTimeout(
    user.getIdToken(),
    5_000,
    "Firebase token refresh"
  );

  const visitorId = await getVisitorId().catch((err: unknown) => {
    if (import.meta.env.DEV) {
       
      console.warn("[API] Fingerprint failed:", err);
    }
    return null;
  });

  const headers: Record<string, string> = {
    "Content-Type":  "application/json",
    "Authorization": `Bearer ${firebaseToken}`,
    ...(visitorId ? { "X-FP-Visitor": visitorId } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(
    (options.method ?? "GET").toUpperCase()
  );

  if (isMutation) {
    const challengeToken = await getChallengeToken(firebaseToken);
    headers["X-UAC-Challenge"]   = challengeToken;
    headers["X-Idempotency-Key"] = crypto.randomUUID();
  }

  const response = await withTimeout(
    fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers }),
    REQUEST_TIMEOUT_MS,
    `${options.method ?? "GET"} ${endpoint}`
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({})) as Record<string, unknown>;
    throw new ApiError(
      String(errorData["message"] ?? "API request failed"),
      response.status,
      String(errorData["code"]    ?? "UNKNOWN_ERROR"),
      errorData["details"]
    );
  }

  return response.json() as Promise<T>;
}


export async function publicCall<T = unknown>(
  endpoint: string,
  options:  RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };

  const response = await withTimeout(
    fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers }),
    REQUEST_TIMEOUT_MS,
    `${options.method ?? "GET"} ${endpoint}`
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({})) as Record<string, unknown>;
    throw new ApiError(
      String(errorData["message"] ?? "API request failed"),
      response.status,
      String(errorData["code"]    ?? "UNKNOWN_ERROR")
    );
  }

  return response.json() as Promise<T>;
}


export const authAPI = {
  sync: async (username?: string): Promise<User> => {
    const raw  = await apiCall<{ user?: RawUser } & RawUser>("/auth/sync", {
      method: "POST",
      body:   JSON.stringify({ username }),
    });
    return transformUser(raw.user ?? raw);
  },

  completeOnboarding: async (): Promise<void> => {
    await apiCall("/auth/onboarding-complete", { method: "POST" });
  },

  me: async (): Promise<User> => {
    const raw  = await apiCall<{ user?: RawUser } & RawUser>("/auth/me");
    return transformUser(raw.user ?? raw);
  },
};

export async function checkUsernameAvailable(
  username: string
): Promise<{ available: boolean; reason?: string }> {
  return publicCall<{ available: boolean; reason?: string }>(
    `/auth/check-username/${encodeURIComponent(username)}`
  );
}

export function __test_reset(): void {
  cachedToken     = null;
  challengePromise = null;
}
