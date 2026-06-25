
const RESERVED_NAMES = new Set([
  "admin", "administrator", "moderator", "mod", "staff",
  "undercity", "support", "system", "root", "superuser",
  "developer", "dev", "owner", "god", "null", "undefined",
  "select", "insert", "delete", "drop", "update", "where",
  "anonymous", "user", "test", "guest", "official",
]);

const PROFANE_PARTS = new Set([
  "shit",
  "fuck",
  "bitch",
  "cunt",
  "nigger",
  "nigga",
  "fag",
  "faggot",
  "whore",
  "slut",
  "retard",
  "rape",
  "rapist",
  "hitler",
  "nazi",
]);


export function isProfane(username: string): boolean {
  const lower = username.toLowerCase();

  if (RESERVED_NAMES.has(lower)) return true;

  const parts = lower.split(/[_\-0-9]+/).filter(Boolean);

  for (const part of parts) {
    if (part.length >= 3 && PROFANE_PARTS.has(part)) {
      return true;
    }
  }

  return false;
}

export function isValidUsername(username: string): {
  valid:   boolean;
  reason?: string;
} {
  if (username.length < 3) {
    return { valid: false, reason: "Username must be at least 3 characters" };
  }

  if (username.length > 20) {
    return { valid: false, reason: "Username must be 20 characters or less" };
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    return {
      valid:  false,
      reason: "Username can only contain letters, numbers, underscores, and hyphens",
    };
  }

  if (isProfane(username)) {
    return { valid: false, reason: "Username is not allowed" };
  }

  return { valid: true };
}
