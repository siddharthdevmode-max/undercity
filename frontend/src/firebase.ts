// ============================================================
// FIREBASE CLIENT CONFIG — UNDERCITY FRONTEND
// ============================================================
// Firebase config values are PUBLIC — they identify your Firebase
// project but do not grant access. Security is enforced by
// Firebase Auth rules and your backend's token verification.
//
// IMPORTANT: These are NOT secret. They CAN be committed to git
// if hardcoded (many projects do this). We use env vars here
// for flexibility (dev vs prod Firebase projects).
//
// ENV VARS (required — set in frontend/.env):
//   VITE_FIREBASE_API_KEY
//   VITE_FIREBASE_AUTH_DOMAIN
//   VITE_FIREBASE_PROJECT_ID
//   VITE_FIREBASE_APP_ID
//
// Optional (for Analytics/Storage/Messaging — not used yet):
//   VITE_FIREBASE_STORAGE_BUCKET
//   VITE_FIREBASE_MESSAGING_SENDER_ID
//   VITE_FIREBASE_MEASUREMENT_ID
// ============================================================

import { initializeApp }        from "firebase/app";
import { getAuth }              from "firebase/auth";

// ── Validate required vars at startup ─────────────────────
// Fail loudly with a specific message rather than a cryptic
// Firebase SDK error deep in the auth flow.

const REQUIRED_VARS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
] as const;

const missing = REQUIRED_VARS.filter(
  (key) => !import.meta.env[key]?.trim()
);

if (missing.length > 0) {
  throw new Error(
    `[Firebase] Missing required environment variables:\n` +
    missing.map((k) => `  • ${k}`).join("\n") +
    `\n\nFix: copy frontend/.env.example to frontend/.env and fill in values.` +
    `\nGet values from: Firebase Console → Project Settings → Your apps`
  );
}

// ── Config ────────────────────────────────────────────────

const firebaseConfig = {
  apiKey:            import.meta.env["VITE_FIREBASE_API_KEY"]            as string,
  authDomain:        import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"]        as string,
  projectId:         import.meta.env["VITE_FIREBASE_PROJECT_ID"]         as string,
  appId:             import.meta.env["VITE_FIREBASE_APP_ID"]             as string,

  // Optional — safe to leave blank, no effect if not set
  storageBucket:     import.meta.env["VITE_FIREBASE_STORAGE_BUCKET"]     as string | undefined,
  messagingSenderId: import.meta.env["VITE_FIREBASE_MESSAGING_SENDER_ID"] as string | undefined,
  measurementId:     import.meta.env["VITE_FIREBASE_MEASUREMENT_ID"]     as string | undefined,
};

// ── Initialize ────────────────────────────────────────────

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export default app;
