import { Router, Request, Response } from "express";
import { redis }                     from "../config/redis";
import { flagUser }                  from "../services/trustEngine";
import { logger }                    from "../utils/logger";
import { Alerts }                    from "../utils/alerts";


const router = Router();

const IP_BLACKLIST_TTL_SEC = 24 * 60 * 60; // 24 hours

const HONEYPOT_PATHS = [
  { method: "POST", path: "/admin/add-money"             },
  { method: "POST", path: "/admin/set-level"             },
  { method: "POST", path: "/admin/give-items"            },
  { method: "GET",  path: "/admin/user-dump"             },
  { method: "POST", path: "/debug/skip-jail"             },
  { method: "POST", path: "/debug/set-trust-score"       },
  { method: "GET",  path: "/internal/users-list"         },
  { method: "GET",  path: "/internal/config-dump"        },
  { method: "POST", path: "/api-v2/crimes/instant-success" },
  { method: "GET",  path: "/dev/give-points"             },
  { method: "POST", path: "/cheats/unlock-all"           },
  { method: "GET",  path: "/cheats/god-mode"             },
  { method: "POST", path: "/exploit/rce"                 },
  { method: "GET",  path: "/exploit/sqli"                },
] as const;


const honeypotHandler = async (req: Request, res: Response): Promise<void> => {
  const uid = req.firebaseUser?.uid; // may be undefined for unauthenticated hits
  const ip  = req.ip ?? req.socket?.remoteAddress ?? "unknown";

  const safePath   = req.path.substring(0, 200).replace(/[^\w/\-.]/g, "");
  const safeMethod = req.method.substring(0, 10).toUpperCase();

  if (uid) {
    logger.warn("🍯 HONEYPOT TRIGGERED (authenticated)", {
      uid:    uid.substring(0, 8),
      path:   safePath,
      method: safeMethod,
      ip,
    });

    void Alerts.honeypotTriggered(uid, safePath, ip);

    await flagUser({
      firebaseUid:   uid,
      violationType: "HONEYPOT_TRIGGERED",
      details: {
        path:   safePath,
        method: safeMethod,
      },
      ipAddress: ip,
      userAgent: req.headers["user-agent"],
    });

  } else {
    logger.warn("🍯 HONEYPOT TRIGGERED (anonymous)", {
      path:   safePath,
      method: safeMethod,
      ip,
    });

    void Alerts.honeypotTriggered("anonymous", safePath, ip);

    if (ip && ip !== "unknown") {
      await redis
        .set(
          `blacklist:ip:${ip}`,
          `Honeypot hit: ${safeMethod} ${safePath}`,
          "EX",
          IP_BLACKLIST_TTL_SEC
        )
        .catch((err) => {
          logger.error("Honeypot: IP blacklist write failed", {
            error: err instanceof Error ? err.message : String(err),
          });
        });
    }
  }

  res.status(404).json({ message: "Not found" });
};


for (const { method, path } of HONEYPOT_PATHS) {
  if (method === "POST") router.post(path, honeypotHandler);
  if (method === "GET")  router.get(path,  honeypotHandler);
}

export default router;
