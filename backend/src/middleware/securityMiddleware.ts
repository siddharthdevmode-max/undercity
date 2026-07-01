import { Express, Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { config } from "../config";
import { logger } from "../utils/logger";

type CspDirectives = NonNullable<
  NonNullable<Parameters<typeof helmet.contentSecurityPolicy>[0]>["directives"]
>;

export function setupSecurityMiddleware(app: Express): void {
  const apiOrigins = config.isProduction
    ? config.allowedOrigins.flatMap((origin) => [
        origin,
        origin.replace("https://", "wss://"),
        origin.replace("http://", "ws://"),
      ])
    : [
        "http://localhost:5000",
        "ws://localhost:5000",
        "http://localhost:3000",
        "ws://localhost:3000",
      ];

  const cspDirectives: CspDirectives = {
    defaultSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:", "https:"],
    connectSrc: ["'self'", ...apiOrigins],
    fontSrc: ["'self'"],
    objectSrc: ["'none'"],
    mediaSrc: ["'none'"],
    frameSrc: ["'none'"],
    scriptSrc: ["'self'"],
    baseUri: ["'self'"],
    ...(config.isProduction ? { upgradeInsecureRequests: [] } : {}),
  };

  if (config.cspReportUri) {
    cspDirectives["reportUri"] = [config.cspReportUri];
  }

  app.use(
    helmet({
      contentSecurityPolicy: { directives: cspDirectives },
      frameguard: { action: "deny" }, // X-Frame-Options: DENY
      noSniff: true, // X-Content-Type-Options: nosniff
      xssFilter: false, // X-XSS-Protection: 0 (modern browsers use CSP)
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      hsts: config.isProduction
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    next();
  });

  logger.info("Security middleware configured", {
    hsts: config.isProduction,
    cspReport: !!config.cspReportUri,
  });
}
