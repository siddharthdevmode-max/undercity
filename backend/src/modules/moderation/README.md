# Moderation Module — The Justice Module

**Responsibility:** Bans, mutes, reports, audit logging, admin tooling, shadow punish.

**Owns:** audit_log (append-only), reports, ban records, moderator actions.

**Publishes:** `PLAYER_REPORTED`, `ACTION_TAKEN`

**Subscribes to:** `USER_BANNED`, `TRADE_COMPLETED` (economy anomaly flags)

**Special rules:**
- Audit log is APPEND-ONLY. No UPDATE/DELETE path in application code.
- Every moderator action is logged with actor, target, reason, timestamp.
- Undo tooling is backed by audit log, not by reversing DB state.
