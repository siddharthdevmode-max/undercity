
import { z } from "zod";
import {
  safeUsername,
  safeCrimeKey,
  safeUid,
  safeEmail,
  safeText,
  safeName,
  safeMessage,
  safeSearchQuery,
  safeCoercedInt,
  safeEnum,
  safeUuid,
  sanitizeString,
} from "./sanitize";

const requiredReason = (max: number) =>
  z.string()
    .trim()
    .min(1, "reason is required")
    .max(max, `Cannot exceed ${max} characters`)
    .transform(sanitizeString);

export const paginationQuery = z.object({
  page:  safeCoercedInt(1, 10000).default(1),
  limit: safeCoercedInt(1, 100).default(20),
});

export const sortQuery = z.object({
  sort:  z.string().max(50).optional(),
  order: safeEnum(["asc", "desc"]).default("desc"),
});

export const searchQuery = z.object({
  q: safeSearchQuery,
});

export const syncUserSchema = z.object({
  body: z.object({
    username: safeUsername.optional(),
    referral: safeUid.optional(),
  }),
});

export const checkUsernameSchema = z.object({
  params: z.object({ username: safeUsername }),
});

export const registerSchema = z.object({
  body: z.object({
    username: safeUsername,
    email:    safeEmail.optional(),
    referral: safeUid.optional(),
  }),
});

export const verifyEmailSchema = z.object({
  body: z.object({ email: safeEmail }),
});

export const attemptCrimeSchema = z.object({
  body: z.object({
    crimeKey:       safeCrimeKey,
    idempotencyKey: safeUuid.optional(),
  }),
});

export const adminUidParamSchema = z.object({
  params: z.object({ uid: safeUid }),
});

export const adminBanSchema = z.object({
  params: z.object({ uid: safeUid }),
  body: z.object({
    banType:      safeEnum(["soft", "hard", "shadow"]),
    reason:       requiredReason(500),
    expiresAt:    z.string().datetime().optional(),
    durationDays: z.number().int().min(1).max(365).optional(),
  }),
});

export const adminAdjustMoneySchema = z.object({
  params: z.object({ uid: safeUid }),
  body: z.object({
    amount: z.number().int().min(-1_000_000_000).max(1_000_000_000),
    reason: requiredReason(200),
  }),
});

export const adminSearchSchema = z.object({
  query: z.object({
    ...paginationQuery.shape,
    q:      safeSearchQuery.optional(),
    filter: z.string().max(50).optional(),
  }),
});

export const createSupportTicketSchema = z.object({
  body: z.object({
    subject:  safeName(3, 100),
    category: safeEnum(["bug", "appeal", "billing", "other"]),
    message:  safeMessage,
  }),
});

export const replyTicketSchema = z.object({
  params: z.object({ ticketId: safeCoercedInt(1) }),
  body:   z.object({ message: safeMessage }),
});

export const gdprDeleteSchema = z.object({
  body: z.object({
    confirmPhrase: z.literal("DELETE MY ACCOUNT"),
    reason:        safeText(500).optional(),
  }),
});

export const createCheckoutSchema = z.object({
  body: z.object({
    variantId: z.string().min(1).max(100),
  }),
});

export const sendMessageSchema = z.object({
  body: z.object({
    recipientUid: safeUid,
    subject:      safeName(1, 100),
    body:         safeMessage,
  }),
});

export const marketListingSchema = z.object({
  body: z.object({
    itemId:   safeCoercedInt(1),
    quantity: safeCoercedInt(1, 9_999),
    price:    safeCoercedInt(1, 1_000_000_000),
  }),
});

export const marketBuySchema = z.object({
  params: z.object({ listingId: safeCoercedInt(1) }),
  body:   z.object({ quantity: safeCoercedInt(1, 9_999).default(1) }),
});

export const marketCancelSchema = z.object({
  params: z.object({ listingId: safeCoercedInt(1) }),
});

export const bankDepositSchema = z.object({
  body: z.object({ amount: safeCoercedInt(1, 1_000_000_000) }),
});

export const bankWithdrawSchema = z.object({
  body: z.object({ amount: safeCoercedInt(1, 1_000_000_000) }),
});

export const bankTransferSchema = z.object({
  body: z.object({
    username: safeUsername,
    amount:   safeCoercedInt(1, 1_000_000_000),
  }),
});

export const inventoryActionSchema = z.object({
  body: z.object({
    itemId:   safeCoercedInt(1),
    quantity: safeCoercedInt(1, 9_999).default(1),
  }),
});

export const referralApplySchema = z.object({
  body: z.object({ code: z.string().trim().min(1).max(20) }),
});

export const mfaLogChangeSchema = z.object({
  body: z.object({
    action:   z.enum(["enrolled", "removed"]),
    factorId: z.string().max(100).optional(),
  }),
});

export const adminIpBlacklistSchema = z.object({
  body: z.object({
    ip:     z.string().ip({ version: "v4" }),
    reason: z.string().max(200).default("Manual admin blacklist"),
    days:   z.number().int().min(1).max(365).default(30),
  }),
});

export const adminIpBlacklistDeleteSchema = z.object({
  body: z.object({
    ip: z.string().ip({ version: "v4" }),
  }),
});

export const tradeSchema = z.object({
  params: z.object({ targetUid: safeUid }),
  body: z.object({
    offeredItemIds:   z.array(safeCoercedInt(1)).max(10),
    requestedItemIds: z.array(safeCoercedInt(1)).max(10),
    offeredMoney:     safeCoercedInt(0, 1_000_000_000).optional().default(0),
    requestedMoney:   safeCoercedInt(0, 1_000_000_000).optional().default(0),
  }),
});

export const gangApplicationSchema = z.object({
  params: z.object({ gangId: safeCoercedInt(1) }),
  body:   z.object({ message: safeText(300).optional() }),
});


export type AttemptCrimeInput     = z.infer<typeof attemptCrimeSchema>["body"];
export type RegisterInput         = z.infer<typeof registerSchema>["body"];
export type SyncUserInput         = z.infer<typeof syncUserSchema>["body"];
export type AdminBanInput         = z.infer<typeof adminBanSchema>["body"];
export type SupportTicketInput    = z.infer<typeof createSupportTicketSchema>["body"];
export type MarketListingInput    = z.infer<typeof marketListingSchema>["body"];
export type MarketBuyInput        = z.infer<typeof marketBuySchema>["body"];
export type BankDepositInput      = z.infer<typeof bankDepositSchema>["body"];
export type BankWithdrawInput     = z.infer<typeof bankWithdrawSchema>["body"];
export type BankTransferInput     = z.infer<typeof bankTransferSchema>["body"];
export type InventoryActionInput  = z.infer<typeof inventoryActionSchema>["body"];
export type SendMessageInput      = z.infer<typeof sendMessageSchema>["body"];

// ─────────────────────────────────────────────
// BANK SYSTEM SCHEMAS
// ─────────────────────────────────────────────

export const VAULT_LOCK_WEEKS = [1, 2, 4, 8, 16, 32] as const;
export type VaultLockWeeks = typeof VAULT_LOCK_WEEKS[number];

export const VAULT_INTEREST_RATES: Record<VaultLockWeeks, number> = {
  1:  0.010,  // 1.0%
  2:  0.019,  // 1.9%
  4:  0.028,  // 2.8%
  8:  0.037,  // 3.7%
  16: 0.046,  // 4.6%
  32: 0.055,  // 5.5%
} as const;

// Bank 1 — Vault
export const vaultDepositSchema = z.object({
  body: z.object({
    amount:    safeCoercedInt(1, 3_000_000_000),
    lockWeeks: z.coerce.number().refine(
      (v): v is VaultLockWeeks => VAULT_LOCK_WEEKS.includes(v as VaultLockWeeks),
      { message: "lockWeeks must be one of: 1, 2, 4, 8, 16, 32" }
    ),
  }),
});

// Bank 2 — Offshore
export const offshoreDepositSchema = z.object({
  body: z.object({
    amount: safeCoercedInt(1, 10_000_000_000),
  }),
});

export const offshoreWithdrawSchema = z.object({
  body: z.object({
    amount: safeCoercedInt(1, 10_000_000_000),
  }),
});

// Overseas banks
export const overseasDepositSchema = z.object({
  params: z.object({ bankId: safeCoercedInt(1, 4) }),
  body:   z.object({ amount: safeCoercedInt(1, 1_000_000_000_000) }),
});

export const overseasWithdrawSchema = z.object({
  params: z.object({ bankId: safeCoercedInt(1, 4) }),
  body:   z.object({ amount: safeCoercedInt(1, 1_000_000_000_000) }),
});

export type VaultDepositInput    = z.infer<typeof vaultDepositSchema>["body"];
export type OffshoreDepositInput = z.infer<typeof offshoreDepositSchema>["body"];
export type OffshoreWithdrawInput = z.infer<typeof offshoreWithdrawSchema>["body"];
