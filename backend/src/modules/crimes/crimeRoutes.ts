import { Router }                    from "express";
import { verifyFirebaseToken }        from "../../middleware/firebaseAuth";
import { checkBanStatus }             from "../../middleware/banCheck";
import { crimeLimiter }               from "../../middleware/rateLimiter";
import { verifyTurnstile }            from "../../middleware/turnstileVerifier";
import { verifyChallenge }            from "../../middleware/challengeVerifier";
import { idempotencyCheck }           from "../../middleware/idempotency";
import { validate }                   from "../../middleware/validate";
import { noCache, privateCache }      from "../../middleware/cacheHeaders";
import { asyncHandler }               from "../../utils/asyncHandler";
import { attemptCrimeSchema }         from "../../utils/schemas";
import { getCrimes, attemptCrime }    from "./crimeController";

const router = Router();

router.get(
  "/",
  verifyFirebaseToken,
  checkBanStatus,
  privateCache,
  asyncHandler(getCrimes)
);

router.post(
  "/attempt",
  verifyFirebaseToken,
  checkBanStatus,
  crimeLimiter,
  verifyTurnstile,
  verifyChallenge,
  idempotencyCheck,
  validate(attemptCrimeSchema),
  noCache,
  asyncHandler(attemptCrime)
);

export default router;
