

function required(key: string): string {
  const value = process.env[key];
  if (!value || value.trim() === "") {
    throw new Error(`[Config] Missing required environment variable: ${key}`);
  }
  return value.trim();
}

function optional(key: string, fallback: string): string {
  return process.env[key]?.trim() || fallback;
}

function optionalSecret(key: string): string | undefined {
  return process.env[key]?.trim() || undefined;
}

function optionalList(key: string): string[] {
  return (process.env[key] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function optionalBool(key: string, fallback: boolean): boolean {
  const val = process.env[key]?.trim().toLowerCase();
  if (!val) return fallback;
  if (val === "true"  || val === "1") return true;
  if (val === "false" || val === "0") return false;
  throw new Error(`[Config] ${key} must be true/false/1/0, got: "${val}"`);
}

function optionalInt(
  key: string,
  fallback: number,
  min?: number,
  max?: number
): number {
  const val = process.env[key];
  if (!val || val.trim() === "") return fallback;
  const parsed = parseInt(val, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`[Config] ${key} must be an integer, got: "${val}"`);
  }
  if (min !== undefined && parsed < min) {
    throw new Error(`[Config] ${key} must be >= ${min}, got: ${parsed}`);
  }
  if (max !== undefined && parsed > max) {
    throw new Error(`[Config] ${key} must be <= ${max}, got: ${parsed}`);
  }
  return parsed;
}

function optionalFloat(
  key: string,
  fallback: number,
  min?: number,
  max?: number
): number {
  const val = process.env[key];
  if (!val || val.trim() === "") return fallback;
  const parsed = parseFloat(val);
  if (Number.isNaN(parsed)) {
    throw new Error(`[Config] ${key} must be a float, got: "${val}"`);
  }
  if (min !== undefined && parsed < min) {
    throw new Error(`[Config] ${key} must be >= ${min}, got: ${parsed}`);
  }
  if (max !== undefined && parsed > max) {
    throw new Error(`[Config] ${key} must be <= ${max}, got: ${parsed}`);
  }
  return parsed;
}


const nodeEnv = optional("NODE_ENV", "development") as
  | "production"
  | "development"
  | "test";

const isProduction  = nodeEnv === "production";
const isDevelopment = nodeEnv === "development";
const isTest        = nodeEnv === "test";


function buildConfig() {

  const originList = optionalList("ALLOWED_ORIGINS");

  const allowedOrigins: string[] = (() => {
    if (isProduction) {
      if (originList.length === 0) {
        throw new Error(
          "[Config] ALLOWED_ORIGINS is required in production.\n" +
          "  Example: https://yourdomain.com,https://www.yourdomain.com"
        );
      }
      return originList;
    }
    return originList.length > 0
      ? originList
      : ["http://localhost:5173", "http://localhost:3000"];
  })();

  const emailProvider = optional("EMAIL_PROVIDER", "console") as
    | "console"
    | "resend"
    | "sendgrid"
    | "smtp";

  const emailApiKey =
    optionalSecret("RESEND_API_KEY") ?? optionalSecret("EMAIL_API_KEY");

  if (isProduction && emailProvider !== "console" && !emailApiKey) {
    throw new Error(
      `[Config] EMAIL_PROVIDER is "${emailProvider}" but no API key was found.\n` +
      "  Set RESEND_API_KEY or EMAIL_API_KEY."
    );
  }

  const paymentsEnabled  = optionalBool("FEATURE_PAYMENTS", false);
  const lsWebhookSecret  = optionalSecret("LEMONSQUEEZY_WEBHOOK_SECRET");
  const rzWebhookSecret  = optionalSecret("RAZORPAY_WEBHOOK_SECRET");

  if (isProduction && paymentsEnabled) {
    const lsKey = optionalSecret("LEMONSQUEEZY_API_KEY");
    const rzKey = optionalSecret("RAZORPAY_KEY_ID");

    if (!lsKey && !rzKey) {
      throw new Error(
        "[Config] FEATURE_PAYMENTS=true but no payment provider is configured.\n" +
        "  Set LEMONSQUEEZY_API_KEY and/or RAZORPAY_KEY_ID."
      );
    }
    if (lsKey && !lsWebhookSecret) {
      throw new Error(
        "[Config] LEMONSQUEEZY_API_KEY is set but LEMONSQUEEZY_WEBHOOK_SECRET is missing."
      );
    }
    if (rzKey && !rzWebhookSecret) {
      throw new Error(
        "[Config] RAZORPAY_KEY_ID is set but RAZORPAY_WEBHOOK_SECRET is missing."
      );
    }
  }

  const tickIntervalMs = optionalInt("GAME_TICK_MS", 60_000, 10_000, 3_600_000);

  return {

    nodeEnv,
    isProduction,
    isDevelopment,
    isTest,
    port: optionalInt("PORT", 5000, 1, 65535),

    appUrl: isProduction
      ? required("APP_URL")
      : optional("APP_URL", "http://localhost:5173"),

    allowedOrigins,

    databaseUrl: isTest
      ? optional("DATABASE_URL", "postgres://localhost:5432/undercity_test")
      : required("DATABASE_URL"),

    databasePool: {
      max:       optionalInt("DATABASE_POOL_MAX",       isTest ? 5  : 75,     1, 500),
      min:       optionalInt("DATABASE_POOL_MIN",       isTest ? 1  : 5,      0, 500),
      acquireMs: optionalInt("DATABASE_POOL_ACQUIRE_MS", 10_000, 1_000, 60_000),
    },

    databaseSsl:                    optionalBool("DATABASE_SSL",                     false),
    databaseSslRejectUnauthorized:  optionalBool("DATABASE_SSL_REJECT_UNAUTHORIZED",  true),

    redis: {
      host:     optional("REDIS_HOST", "127.0.0.1"),
      port:     optionalInt("REDIS_PORT", 6379, 1, 65535),
      password: optionalSecret("REDIS_PASSWORD"),
      tls:      optionalBool("REDIS_TLS", false),
    },

    firebaseServiceAccountJson: optionalSecret("FIREBASE_SERVICE_ACCOUNT_JSON"),

    turnstileSecretKey: isProduction
      ? required("TURNSTILE_SECRET_KEY")
      : optional("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA"),

    sentry: {
      dsn:              optionalSecret("SENTRY_DSN"),
      release:          optional("SENTRY_RELEASE", "undercity-backend@dev"),
      tracesSampleRate: isProduction
        ? optionalFloat("SENTRY_TRACES_SAMPLE_RATE", 0.1, 0.0, 1.0)
        : 1.0,
    },

    email: {
      provider: emailProvider,
      from:     optional("EMAIL_FROM", "noreply@yourdomain.com"),
      apiKey:   emailApiKey,
    },

    lemonSqueezy: {
      apiKey:               optionalSecret("LEMONSQUEEZY_API_KEY"),
      storeId:              optionalSecret("LEMONSQUEEZY_STORE_ID"),
      webhookSecret:        lsWebhookSecret,
      blackCardVariantId:   optionalSecret("LEMONSQUEEZY_BLACK_CARD_VARIANT_ID"),
      contributorVariantId: optionalSecret("LEMONSQUEEZY_CONTRIBUTOR_VARIANT_ID"),
      blackCardUrl:         optionalSecret("LEMONSQUEEZY_BLACK_CARD_URL"),
      contributorUrl:       optionalSecret("LEMONSQUEEZY_CONTRIBUTOR_URL"),
    },

    razorpay: {
      keyId:         optionalSecret("RAZORPAY_KEY_ID"),
      keySecret:     optionalSecret("RAZORPAY_KEY_SECRET"),
      webhookSecret: rzWebhookSecret,
    },

    discordAlertWebhook: optionalSecret("DISCORD_ALERT_WEBHOOK"),
    slackAlertWebhook:   optionalSecret("SLACK_ALERT_WEBHOOK"),
    forceAlerts:         optionalBool("FORCE_ALERTS", false),

    fingerprintSalt: isProduction
      ? required("FINGERPRINT_SALT")
      : optional("FINGERPRINT_SALT", "dev-salt-change-in-production-minimum-32-chars"),

    blockedCountries: optionalList("BLOCKED_COUNTRIES"),
    cspReportUri:     optionalSecret("CSP_REPORT_URI"),

    rateLimit: {
      windowMs:        optionalInt("RATE_LIMIT_WINDOW_MS",      60_000,  1_000),
      maxRequests:     optionalInt("RATE_LIMIT_MAX",            100,     1),
      authWindowMs:    optionalInt("RATE_LIMIT_AUTH_WINDOW_MS", 900_000, 1_000),
      authMaxRequests: optionalInt("RATE_LIMIT_AUTH_MAX",       10,      1),
    },

    adminUids:     optionalList("ADMIN_UIDS"),
    devUids:       optionalList("DEV_UIDS"),
    moderatorUids: optionalList("MODERATOR_UIDS"),

    game: {
      tickIntervalMs,
      tickEnabled:      optionalBool("ENABLE_GAME_TICK", true),
      idempotencyTtlMs: optionalInt("IDEMPOTENCY_TTL_MS", 300_000, 1_000),
      maxNerveDefault:  optionalInt("MAX_NERVE_DEFAULT",  30, 1, 1000),
      maxEnergyDefault: optionalInt("MAX_ENERGY_DEFAULT", 100, 1, 1000),
      energyRegenSec:   optionalInt("ENERGY_REGEN_SEC",   300, 1),
      nerveRegenSec:    optionalInt("NERVE_REGEN_SEC",    300, 1),
    },

    features: {
      maintenanceMode:  optionalBool("FEATURE_MAINTENANCE",  false),
      registrationOpen: optionalBool("FEATURE_REGISTRATION", true),
      paymentsEnabled,
      vpnCheckEnabled:  optionalBool("FEATURE_VPN_CHECK",    false),
      apiDocsEnabled:   optionalBool("FEATURE_API_DOCS",     !isProduction),
    },

    logLevel: optional("LOG_LEVEL", isProduction ? "info" : "debug") as
      | "error"
      | "warn"
      | "info"
      | "http"
      | "debug",

    logDir: optional("LOG_DIR", "logs"),

  } as const;
}


export const config = buildConfig();
export type Config  = typeof config;
