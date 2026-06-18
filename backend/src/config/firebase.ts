// ============================================================
// FIREBASE ADMIN CONFIG — UNDERCITY
// ============================================================
// Service account loaded from (priority order):
//
//   1. FIREBASE_SERVICE_ACCOUNT_JSON env var  ← always use this
//      Set this in .env (dev) or as a real env var (VPS/prod)
//      Paste the full JSON as a single-line string
//
//   2. firebase-service-account.json file     ← dev fallback only
//      Place in backend/ directory
//      This file is git-ignored — NEVER commit it
//      Blocked in production (throws if found)
//
//   3. Proxy stub                              ← test only
//      Throws a clear error if accidentally called
//      Mock with: vi.mock("../config/firebase")
//
// Uses named app ("undercity") to prevent hot-reload re-init.
// Validates service account shape before initializing.
// ============================================================

import admin from "firebase-admin";
import path  from "path";
import fs    from "fs";
import { logger } from "../utils/logger";
import { config } from "./index";

// ── Constants ─────────────────────────────────────────────

const APP_NAME          = "undercity";
const VERIFY_TIMEOUT_MS = 10_000;

// ── Service Account Validation ────────────────────────────

interface ServiceAccountShape {
  type:                        string;
  project_id:                  string;
  private_key_id:              string;
  private_key:                 string;
  client_email:                string;
  client_id:                   string;
  auth_uri:                    string;
  token_uri:                   string;
  auth_provider_x509_cert_url: string;
  client_x509_cert_url:        string;
}

function validateServiceAccount(raw: unknown): admin.ServiceAccount {
  if (!raw || typeof raw !== "object") {
    throw new Error("Service account must be a JSON object");
  }

  const sa = raw as Partial<ServiceAccountShape>;

  // Minimum required fields for Firebase Admin to function
  const requiredFields: Array<keyof ServiceAccountShape> = [
    "type",
    "project_id",
    "private_key",
    "client_email",
  ];

  const missing = requiredFields.filter((key) => !sa[key]);
  if (missing.length > 0) {
    throw new Error(
      `Service account is missing required fields: ${missing.join(", ")}`
    );
  }

  if (sa.type !== "service_account") {
    throw new Error(
      `Invalid service account type: "${sa.type}". Expected "service_account"`
    );
  }

  if (!sa.client_email?.endsWith(".iam.gserviceaccount.com")) {
    throw new Error(
      `Invalid client_email: "${sa.client_email}". ` +
      "Must end with .iam.gserviceaccount.com"
    );
  }

  // Validate private key is a real PEM key — catches copy-paste truncation
  const key            = sa.private_key ?? "";
  const validKeyHeaders = [
    "-----BEGIN RSA PRIVATE KEY-----",
    "-----BEGIN PRIVATE KEY-----",
  ];
  if (!validKeyHeaders.some((h) => key.includes(h))) {
    throw new Error(
      "private_key does not appear to be a valid PEM key. " +
      "Check for truncation or encoding issues when setting the env var."
    );
  }

  logger.info("[Firebase] Service account validated", {
    projectId:   sa.project_id,
    // Mask the local-part of the email for security
    clientEmail: sa.client_email?.replace(/^[^@]+/, "***"),
  });

  return raw as admin.ServiceAccount;
}

// ── Load Service Account ──────────────────────────────────

/**
 * Candidate file paths for the service account JSON file.
 * Checked in order — first existing file wins.
 *
 * backend/firebase-service-account.json  → standard dev location
 * ../firebase-service-account.json       → project root (VPS deploy scripts
 *                                          may place it here during CI)
 */
const SERVICE_ACCOUNT_FILE_CANDIDATES = [
  path.resolve(process.cwd(), "firebase-service-account.json"),
  path.resolve(process.cwd(), "../firebase-service-account.json"),
] as const;

function loadServiceAccount(): admin.ServiceAccount {
  // ── Method 1: Environment variable (recommended for all envs) ──
  const envJson = config.firebaseServiceAccountJson;

  if (envJson) {
    try {
      const parsed = JSON.parse(envJson) as unknown;
      return validateServiceAccount(parsed);
    } catch (err) {
      throw new Error(
        "FIREBASE_SERVICE_ACCOUNT_JSON contains invalid data: " +
        (err instanceof Error ? err.message : String(err))
      );
    }
  }

  // ── Method 2: File on disk ─────────────────────────────
  // Blocked in production — file-based credentials on a server
  // is an operational risk (file permissions, accidental exposure).
  // VPS deployments must use the env var method.
  if (config.isProduction) {
    for (const filePath of SERVICE_ACCOUNT_FILE_CANDIDATES) {
      if (fs.existsSync(filePath)) {
        throw new Error(
          `[Firebase] firebase-service-account.json found on disk in production.\n` +
          `  File: ${filePath}\n` +
          `  Use FIREBASE_SERVICE_ACCOUNT_JSON env var instead.\n` +
          `  Remove this file from the server.`
        );
      }
    }
    throw new Error(
      "[Firebase] No credentials found. " +
      "Set FIREBASE_SERVICE_ACCOUNT_JSON env var in production."
    );
  }

  // Dev/staging: check candidate file paths
  for (const filePath of SERVICE_ACCOUNT_FILE_CANDIDATES) {
    if (!fs.existsSync(filePath)) continue;

    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as unknown;

      logger.debug("[Firebase] Loading service account from file (dev only)", {
        filePath,
      });

      return validateServiceAccount(raw);
    } catch (err) {
      throw new Error(
        `[Firebase] Failed to parse ${filePath}: ` +
        (err instanceof Error ? err.message : String(err))
      );
    }
  }

  throw new Error(
    "[Firebase] Service account not found.\n" +
    "  Option 1 (recommended): Set FIREBASE_SERVICE_ACCOUNT_JSON env var\n" +
    "  Option 2 (dev only):    Place firebase-service-account.json in backend/\n" +
    "  NEVER commit firebase-service-account.json to git."
  );
}

// ── Token Verification ────────────────────────────────────
/**
 * Verifies a Firebase ID token with a hard timeout.
 * Always use this instead of authAdmin.verifyIdToken() directly.
 *
 * WHY: verifyIdToken makes a network call to fetch Google's
 * JWKS public keys on the first call (then caches them).
 * Without a timeout, a slow Google response hangs the request.
 */
export async function verifyFirebaseToken(
  token: string
): Promise<admin.auth.DecodedIdToken> {
  return Promise.race([
    authAdmin.verifyIdToken(token),
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error("[Firebase] Token verification timed out")),
        VERIFY_TIMEOUT_MS
      )
    ),
  ]);
}

// ── Initialize ────────────────────────────────────────────

function initFirebase(): admin.app.App | null {
  if (config.isTest) {
    logger.warn("[Firebase] Admin SDK skipped in test environment");
    return null;
  }

  // Reuse existing named app — prevents re-initialization on hot reload
  const existing = admin.apps
    .filter((a): a is admin.app.App => a !== null)
    .find((a) => a.name === APP_NAME);

  if (existing) {
    logger.debug("[Firebase] Reusing existing app", { name: APP_NAME });
    return existing;
  }

  try {
    const serviceAccount = loadServiceAccount();

    const app = admin.initializeApp(
      { credential: admin.credential.cert(serviceAccount) },
      APP_NAME
    );

    logger.info("[Firebase] Admin SDK initialized", { app: APP_NAME });
    return app;
  } catch (err) {
    if (config.isDevelopment) {
      logger.warn("[Firebase] Skipping init in dev mode — Firebase Auth unavailable", {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
    throw err;
  }
}

// ── Exports ───────────────────────────────────────────────

const firebaseApp = initFirebase();

/**
 * Firebase Auth admin instance.
 *
 * Production/dev: real Firebase Auth client
 * Test:           Proxy that throws on any access
 *                 (use vi.mock("../config/firebase") in tests)
 *
 * Always use verifyFirebaseToken() instead of
 * authAdmin.verifyIdToken() — it adds the timeout wrapper.
 */
export const authAdmin: admin.auth.Auth =
  firebaseApp
    ? firebaseApp.auth()
    : (new Proxy({} as admin.auth.Auth, {
        get(_target, prop) {
          throw new Error(
            `[Firebase] authAdmin.${String(prop)}() called in test environment.\n` +
            `  Add vi.mock("../config/firebase") to your test file.`
          );
        },
      }) as admin.auth.Auth);

export { firebaseApp };
