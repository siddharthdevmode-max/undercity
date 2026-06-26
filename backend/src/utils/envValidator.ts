
import { z }          from "zod";
import { existsSync } from "fs";
import path           from "path";
import * as dotenv    from "dotenv";
import { logger }     from "./logger";


const numericString = z
  .string()
  .regex(/^-?\d+$/, "Must be a numeric string (integer)");

const urlString  = z.string().url("Must be a valid URL");
const boolString = z.enum(["true", "false", "1", "0"]);

const postgresUrl = z
  .string()
  .min(1, "DATABASE_URL is required")
  .refine(
    (val) => val.startsWith("postgres://") || val.startsWith("postgresql://"),
    { message: "DATABASE_URL must start with postgres:// or postgresql://" }
  );

const jsonString = z.string().refine(
  (val) => {
    try { JSON.parse(val); return true; }
    catch { return false; }
  },
  { message: "Must be valid JSON" }
);

function optionalEnv<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() === "") return undefined;
    return value;
  }, schema.optional());
}


const envSchema = z.object({

  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT:     numericString.default("5000"),

  DATABASE_URL: postgresUrl,

  REDIS_HOST:     z.string().default("127.0.0.1"),
  REDIS_PORT:     numericString.default("6379"),
  REDIS_PASSWORD: optionalEnv(z.string()),
  REDIS_TLS:      optionalEnv(boolString),

  ALLOWED_ORIGINS: optionalEnv(z.string()),

  LOG_LEVEL: z
    .enum(["error", "warn", "info", "http", "debug"])
    .default("info"),

  FIREBASE_SERVICE_ACCOUNT_JSON: optionalEnv(jsonString),

  TURNSTILE_SECRET_KEY: optionalEnv(z.string()),

  SENTRY_DSN:                optionalEnv(urlString),
  SENTRY_RELEASE:            optionalEnv(z.string()),
  SENTRY_TRACES_SAMPLE_RATE: optionalEnv(z.string()),

  LEMONSQUEEZY_API_KEY:              optionalEnv(z.string()),
  LEMONSQUEEZY_STORE_ID:             optionalEnv(z.string()),
  LEMONSQUEEZY_WEBHOOK_SECRET:       optionalEnv(z.string()),
  LEMONSQUEEZY_BLACK_CARD_VARIANT_ID:  optionalEnv(z.string()),
  LEMONSQUEEZY_CONTRIBUTOR_VARIANT_ID: optionalEnv(z.string()),
  LEMONSQUEEZY_BLACK_CARD_URL:         optionalEnv(z.string()),
  LEMONSQUEEZY_CONTRIBUTOR_URL:        optionalEnv(z.string()),

  DISCORD_ALERT_WEBHOOK: optionalEnv(urlString),
  SLACK_ALERT_WEBHOOK:   optionalEnv(urlString),
  FORCE_ALERTS:          optionalEnv(boolString),

  BLOCKED_COUNTRIES: optionalEnv(z.string()),
  CSP_REPORT_URI:    optionalEnv(urlString),
  FINGERPRINT_SALT:  optionalEnv(z.string()),

  RATE_LIMIT_WINDOW_MS:      optionalEnv(numericString),
  RATE_LIMIT_MAX:            optionalEnv(numericString),
  RATE_LIMIT_AUTH_WINDOW_MS: optionalEnv(numericString),
  RATE_LIMIT_AUTH_MAX:       optionalEnv(numericString),

  GAME_TICK_MS:       optionalEnv(numericString),
  IDEMPOTENCY_TTL_MS: optionalEnv(numericString),
  MAX_ENERGY_DEFAULT: optionalEnv(numericString),
  MAX_NERVE_DEFAULT:  optionalEnv(numericString),
  ENERGY_REGEN_SEC:   optionalEnv(numericString),
  NERVE_REGEN_SEC:    optionalEnv(numericString),

  EMAIL_FROM:     optionalEnv(z.string().min(5)),
  EMAIL_PROVIDER: optionalEnv(z.enum(["console", "sendgrid", "resend", "smtp"])),
  EMAIL_API_KEY:  optionalEnv(z.string()),
  RESEND_API_KEY: optionalEnv(z.string()),

  DATABASE_POOL_MAX:       optionalEnv(numericString),
  DATABASE_POOL_MIN:       optionalEnv(numericString),
  DATABASE_POOL_ACQUIRE_MS: optionalEnv(numericString),

  DATABASE_SSL:                     optionalEnv(boolString),
  DATABASE_SSL_REJECT_UNAUTHORIZED: optionalEnv(boolString),

  FEATURE_MAINTENANCE:  optionalEnv(boolString),
  FEATURE_REGISTRATION: optionalEnv(boolString),
  FEATURE_PAYMENTS:     optionalEnv(boolString),
  FEATURE_VPN_CHECK:    optionalEnv(boolString),
  FEATURE_API_DOCS:     optionalEnv(boolString),

  ADMIN_UIDS:     optionalEnv(z.string()),
  DEV_UIDS:       optionalEnv(z.string()),
  MODERATOR_UIDS: optionalEnv(z.string()),

  ENABLE_GAME_TICK: optionalEnv(boolString),
  LOG_DIR:          optionalEnv(z.string()),
});


const PROD_REQUIRED: Array<keyof z.infer<typeof envSchema>> = [
  "DATABASE_URL",
  "ALLOWED_ORIGINS",
  "TURNSTILE_SECRET_KEY",
  "FINGERPRINT_SALT",
];


export function validateEnv(): void {
  dotenv.config({ path: path.resolve(process.cwd(), ".env") });

  const isProduction = process.env["NODE_ENV"] === "production";
  const isTest       = process.env["NODE_ENV"] === "test";

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `  • ${issue.path.join(".")}: ${issue.message}`
    );
    logger.error(
      "Environment validation failed:\n" + errors.join("\n")
    );
    process.exit(1);
  }

  const env = result.data;

  if (isProduction) {
    const missing = PROD_REQUIRED.filter(
      (key) => !process.env[key]?.trim()
    );

    if (missing.length > 0) {
      logger.error(
        "Missing required production environment variables:\n" +
        missing.map((k) => `  • ${k}`).join("\n")
      );
      process.exit(1);
    }
  }

  if (isProduction) {
    const hasEnvJson = !!process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim();
    const hasFile    = existsSync("firebase-service-account.json");

    if (!hasEnvJson && !hasFile) {
      logger.error(
        "Firebase credentials missing.\n" +
        "  Set FIREBASE_SERVICE_ACCOUNT_JSON env var\n" +
        "  or place firebase-service-account.json in backend/\n" +
        "  NEVER commit firebase-service-account.json to git."
      );
      process.exit(1);
    }
  }


  if (isProduction) {
    if (!env.SENTRY_DSN) {
      logger.warn("SENTRY_DSN not set — error monitoring disabled");
    }
    if (!env.DISCORD_ALERT_WEBHOOK && !env.SLACK_ALERT_WEBHOOK) {
      logger.warn(
        "No alert webhooks configured — " +
        "set DISCORD_ALERT_WEBHOOK or SLACK_ALERT_WEBHOOK"
      );
    }
    if (!env.LEMONSQUEEZY_API_KEY) {
      logger.warn("LEMONSQUEEZY_API_KEY not set — payments disabled");
    }
    if (!env.RESEND_API_KEY && !env.EMAIL_API_KEY) {
      logger.warn("No email API key set — transactional emails disabled");
    }
  }

  if (!isProduction && !isTest) {
    if (!env.TURNSTILE_SECRET_KEY) {
      logger.warn("TURNSTILE_SECRET_KEY not set — using test bypass token");
    }
  }

  logger.info("Environment variables validated", {
    env:         env.NODE_ENV,
    port:        env.PORT,
    firebase:    isTest ? "skipped" : "configured",
    sentry:      !!env.SENTRY_DSN,
    alerts:      !!(env.DISCORD_ALERT_WEBHOOK || env.SLACK_ALERT_WEBHOOK),
    payments:    !!env.LEMONSQUEEZY_API_KEY,
    maintenance: env.FEATURE_MAINTENANCE === "true",
    apiDocs:     env.FEATURE_API_DOCS === "true",
  });
}
