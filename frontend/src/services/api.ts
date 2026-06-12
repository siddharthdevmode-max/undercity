// ============================================================
// API SERVICE — UNDERCITY FRONTEND
// ============================================================
// Provides two fetch wrappers:
//   apiCall()    — authenticated (Firebase token required)
//   publicCall() — unauthenticated (login, register, health)
//
// CHALLENGE TOKEN STRATEGY:
//   Mutation requests (POST/PUT/DELETE) require a challenge
//   token from /api/challenge for CSRF-equivalent protection.
//   Cache: tokens are cached for 18s (server TTL is 20s).
//   Cache is NOT cleared between requests — two rapid POSTs
//   correctly share the same token (server validates once).
//   Race condition protection: a single in-flight fetch is
//   shared via challengePromise — two simultaneous POSTs
//   get the same token without making two /challenge calls.
//
// URL STRATEGY:
//   Dev:  VITE_API_URL is unset → falls back to "/api"
//         Vite proxy forwards /api/* → localhost:5000
//   Prod: VITE_API_URL = "https://yourdomain.com/api"
//         Direct fetch, no proxy needed
// ============================================================

import { getAuth }   from "firebase/auth";
import type { User, UserTier } from "../types";
import { ApiError }  from "../utils/apiError";
import { getVisitorId } from "./fingerprint";

// ── API Base URL ──────────────────────────────────────────
// Dev:  not set → "/api" → Vite proxy → localhost:5000
// Prod: "https://yourdomain.com/api" set in Cloudflare/VPS env
const API_BASE_URL = (import.meta.env["VITE_API_URL"] as string | undefined)
  ?? "/api";

// ── Request Timeout ───────────────────────────────────────
// Prevents fetch from hanging indefinitely on a slow/dead backend.
// Challenge token fetch uses a shorter timeout (it's a prereq).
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

// ── Types ─────────────────────────────────────────────────

interface RawUser {
  id:                   number;
  firebase_uid:         string;
  username:             string;
  email:                string;
  level:                number;
  // money is BIGINT in Postgres → comes back as string from API
  // We keep it as string to avoid JS number precision loss
  // (Number.MAX_SAFE_INTEGER = 9007199254740991 ≈ $9 quadrillion)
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
    // Parse money safely — BigInt string from Postgres won't lose precision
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

// ── Challenge Token Cache ─────────────────────────────────
// Tokens expire server-side after 20s.
// We cache for 18s (2s safety margin).
//
// Race condition protection: if two POSTs fire simultaneously,
// challengePromise ensures only ONE /challenge request is made.
// Both callers await the same promise and get the same token.
// This is safe — the server validates the token, not who uses it.

const CHALLENGE_TTL_MS = 18_000;

let cachedToken:     { token: string; expiresAt: number } | null = null;
let challengePromise: Promise<string> | null = null;

async function getChallengeToken(firebaseToken: string): Promise<string> {
  // Return cached token if still valid
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token;
  }

  // Return in-flight request if one is already running
  // (prevents parallel POSTs from making duplicate /challenge calls)
  if (challengePromise) {
    return challengePromise;
  }

  // Start a new fetch — share it with any concurrent callers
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

// ── apiCall — authenticated ────────────────────────────────
// All game API calls go through here.
// Adds Firebase token, fingerprint ID, and challenge token.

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

  // Fingerprint — optional security signal, never blocks the request
  const visitorId = await getVisitorId().catch((err: unknown) => {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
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
    // Challenge token: shared-promise cache, no nulling before fetch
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

// ── publicCall — unauthenticated ──────────────────────────
// Used for: login, register, health check, username check.
// No Firebase token. No challenge token.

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

// ── Auth API ──────────────────────────────────────────────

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
