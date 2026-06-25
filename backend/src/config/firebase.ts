
import admin from "firebase-admin";
import path  from "path";
import fs    from "fs";
import { logger } from "../utils/logger";
import { config } from "./index";


const APP_NAME          = "undercity";
const VERIFY_TIMEOUT_MS = 10_000;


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
    clientEmail: sa.client_email?.replace(/^[^@]+/, "***"),
  });

  return raw as admin.ServiceAccount;
}


const SERVICE_ACCOUNT_FILE_CANDIDATES = [
  path.resolve(process.cwd(), "firebase-service-account.json"),
  path.resolve(process.cwd(), "../firebase-service-account.json"),
] as const;

function loadServiceAccount(): admin.ServiceAccount {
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


function initFirebase(): admin.app.App | null {
  if (config.isTest) {
    logger.warn("[Firebase] Admin SDK skipped in test environment");
    return null;
  }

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


const firebaseApp = initFirebase();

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
