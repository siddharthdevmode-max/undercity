
import path    from "path";
import fs      from "fs";
import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { config } from "../config";


const LOG_DIR = path.resolve(process.cwd(), config.logDir || "logs");

if (!config.isTest) {
  try {
    if (!fs.existsSync(LOG_DIR)) {
      fs.mkdirSync(LOG_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn(
      `[Logger] Could not create log directory "${LOG_DIR}": ` +
        (err instanceof Error ? err.message : String(err)) +
        " — file logging disabled, console only."
    );
  }
}


const SENSITIVE_KEYS = new Set([
  "password",     "token",        "secret",
  "key",          "apikey",       "api_key",
  "authorization","cookie",       "private_key",
  "privatekey",   "accesstoken",  "refreshtoken",
  "idtoken",      "credential",   "auth",
]);

function redactSensitive(obj: unknown, depth = 0): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object" && !Array.isArray(obj)) return obj;
  if (depth > 5) return "[MaxDepth]";

  if (Array.isArray(obj)) {
    return obj.map((v) => redactSensitive(v, depth + 1));
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEYS.has(key.toLowerCase())
      ? "[REDACTED]"
      : redactSensitive(value, depth + 1);
  }
  return result;
}


const {
  combine,
  timestamp,
  printf,
  colorize,
  errors,
  json,
  splat,
} = winston.format;

const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "HH:mm:ss" }),
  errors({ stack: true }),
  splat(),
  printf(({
    level,
    message,
    timestamp: ts,
    requestId,
    stack,
    ...meta
  }) => {
    const reqPart   = requestId ? `[${String(requestId).slice(0, 8)}] ` : "";
    const cleaned   = redactSensitive(meta);
    const metaKeys  = Object.keys(cleaned as object);
    const metaPart  = metaKeys.length > 0
      ? ` ${JSON.stringify(cleaned)}`
      : "";
    const stackPart = stack ? `\n${stack}` : "";
    return `${ts} ${level}: ${reqPart}${message}${metaPart}${stackPart}`;
  })
);

const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  splat(),
  winston.format((info) => {
    const { level, message, timestamp: ts, stack, ...meta } = info;
    return {
      level,
      message,
      timestamp: ts,
      stack,
      ...(redactSensitive(meta) as object),
    };
  })(),
  json()
);


function buildTransports(): winston.transport[] {
  const transports: winston.transport[] = [
    new winston.transports.Console({
      silent: config.isTest,
      format: config.isProduction ? prodFormat : devFormat,
    }),
  ];

  if (config.isProduction) {
    const logDirExists = (() => {
      try { return fs.existsSync(LOG_DIR); }
      catch { return false; }
    })();

    if (logDirExists) {
      transports.push(
        new DailyRotateFile({
          filename:      path.join(LOG_DIR, "error-%DATE%.log"),
          datePattern:   "YYYY-MM-DD",
          level:         "error",
          maxSize:       "20m",
          maxFiles:      "14d",
          zippedArchive: true,
          format:        prodFormat,
        }),
        new DailyRotateFile({
          filename:      path.join(LOG_DIR, "combined-%DATE%.log"),
          datePattern:   "YYYY-MM-DD",
          maxSize:       "50m",
          maxFiles:      "7d",
          zippedArchive: true,
          format:        prodFormat,
        })
      );
    }
  }

  return transports;
}


export const logger = winston.createLogger({
  level:       config.isTest ? "silent" : config.logLevel,
  format:      prodFormat,
  transports:  buildTransports(),
  exitOnError: false,
});


type SendAlertFn = (payload: {
  title:     string;
  message:   string;
  severity:  "critical";
  fields:    Record<string, string | number | boolean>;
  dedupeKey: string;
}) => Promise<void>;

let cachedSendAlert: SendAlertFn | null = null;

async function getSendAlert(): Promise<SendAlertFn | null> {
  if (cachedSendAlert) return cachedSendAlert;
  try {
    const mod = await import("./alerts") as { sendAlert: SendAlertFn };
    cachedSendAlert = mod.sendAlert;
    return cachedSendAlert;
  } catch {
    return null;
  }
}

const ERROR_RATE_THRESHOLD  = 50;
const ERROR_RATE_WINDOW_MS  = 60_000;
const ERROR_ALERT_COOLDOWN  = 300_000; // 5 minutes between alerts

let errorCount      = 0;
let alertCooldown   = false;

if (config.isProduction) {
  setInterval(() => {
    errorCount = 0;
  }, ERROR_RATE_WINDOW_MS).unref();
}

function trackErrorRate(): void {
  if (!config.isProduction || alertCooldown) return;

  errorCount++;

  if (errorCount < ERROR_RATE_THRESHOLD) return;

  alertCooldown = true;
  const currentCount = errorCount;

  void getSendAlert().then((sendAlert) => {
    if (!sendAlert) return;
    return sendAlert({
      title:     "High Error Rate",
      message:   `${currentCount} errors in the last minute`,
      severity:  "critical",
      fields:    {
        errors:     currentCount,
        windowMins: 1,
        action:     "Check Sentry for details",
      },
      dedupeKey: "high-error-rate",
    });
  }).catch(() => {
  });

  setTimeout(() => {
    alertCooldown = false;
  }, ERROR_ALERT_COOLDOWN).unref();
}


const _originalError = logger.error.bind(logger);

logger.error = function errorWithRateTracking(
  messageOrInfo: string | winston.LogEntry,
  ...args: any[]
): winston.Logger {
  trackErrorRate();
  return _originalError(messageOrInfo as string, ...args);
} as typeof logger.error;


export function getRequestLogger(requestId: string | undefined) {
  return logger.child({ requestId });
}

export type RequestLogger = ReturnType<typeof getRequestLogger>;
