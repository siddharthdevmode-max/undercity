/**
 * emailService.ts
 *
 * Email delivery with multiple provider support:
 *   - "resend"    → Resend API (production)
 *   - "smtp"      → Nodemailer via SMTP (localhost MailHog)
 *   - "console"   → Log to console only (test/fallback)
 *
 * Set EMAIL_PROVIDER in .env:
 *   EMAIL_PROVIDER=smtp    → uses SMTP_HOST:SMTP_PORT (MailHog)
 *   EMAIL_PROVIDER=resend  → uses RESEND_API_KEY
 *   EMAIL_PROVIDER=console → logs only, no delivery
 */

import { logger }  from "../utils/logger";
import { config }  from "../config";
import type { EmailJob } from "../queues/index";

const FROM_EMAIL = config.email.from;
const GAME_NAME  = "Undercity";
const APP_URL    = process.env.APP_URL?.trim() || "http://localhost:5173";

// ─── Provider setup ───────────────────────────────────────────

type Provider = "resend" | "smtp" | "console";

const provider: Provider = (() => {
  const p = config.email.provider as string;
  if (p === "resend" || p === "smtp" || p === "console") return p;
  return "console";
})();

// Resend client (synchronous init)
let resend: import("resend").Resend | null = null;
if (provider === "resend" && config.email.apiKey) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Resend } = require("resend") as typeof import("resend");
    resend = new Resend(config.email.apiKey!);
    logger.info("📧 Email provider: Resend");
  } catch {
    logger.warn("📧 Failed to load Resend");
  }
}

// Nodemailer transporter (synchronous init)
let transporter: import("nodemailer").Transporter | null = null;
if (provider === "smtp") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodemailer = require("nodemailer") as typeof import("nodemailer");
    transporter = nodemailer.createTransport({
      host:      process.env.SMTP_HOST || "mailhog",
      port:      parseInt(process.env.SMTP_PORT || "1025", 10),
      secure:    false,
      ignoreTLS: true,
    });
    logger.info("📧 Email provider: SMTP (MailHog)", {
      host: process.env.SMTP_HOST || "mailhog",
      port: process.env.SMTP_PORT || "1025",
    });
  } catch {
    logger.warn("📧 nodemailer not available — emails disabled");
  }
}

if (provider === "console") {
  logger.info("📧 Email provider: console (emails logged, not sent)");
}

// ─── Main send function ───────────────────────────────────────

export async function sendEmail(job: EmailJob): Promise<boolean> {
  let subject = "";
  let html    = "";

  switch (job.type) {
    case "welcome":
      subject = `Welcome to ${GAME_NAME}, ${job.username}!`;
      html    = welcomeHtml(job.username);
      break;
    case "security_alert":
      subject = `Security Alert — ${GAME_NAME}`;
      html    = securityAlertHtml(job.username, job.event, job.ip);
      break;
    case "purchase_confirm":
      subject = `Purchase Confirmed — ${job.points} Points Added`;
      html    = purchaseHtml(job.username, job.points, job.packName, job.amountCents);
      break;
    case "ban_notice":
      subject = `Account Notice — ${GAME_NAME}`;
      html    = banNoticeHtml(job.username, job.reason, job.expiresAt);
      break;
    case "email_verify":
      subject = `Verify your email — ${GAME_NAME}`;
      html    = verifyHtml(job.username, job.link);
      break;
    case "password_reset":
      subject = `Reset your password — ${GAME_NAME}`;
      html    = resetHtml(job.username, job.link);
      break;
    case "support_reply":
      subject = `Support Reply — Ticket #${job.ticketId}`;
      html    = supportReplyHtml(job.username, job.ticketId, job.message);
      break;
    default:
      logger.warn("📧 Unknown email job type", { job });
      return false;
  }

  // Console provider — just log it
  if (provider === "console") {
    logger.info("📧 [console] Email would be sent", {
      to:      job.to,
      type:    job.type,
      subject,
    });
    return true;
  }

  // SMTP provider — nodemailer → MailHog
  if (provider === "smtp") {
    if (!transporter) {
      logger.warn("📧 SMTP transporter not ready yet");
      return false;
    }
    try {
      await transporter.sendMail({
        from:    FROM_EMAIL,
        to:      job.to,
        subject,
        html,
      });
      logger.info("📧 Email sent via SMTP", { to: job.to, type: job.type });
      return true;
    } catch (err) {
      logger.error("📧 SMTP send failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  // Resend provider
  if (!resend) {
    logger.warn("📧 Resend not initialized — RESEND_API_KEY missing");
    return false;
  }

  try {
    const { error } = await resend.emails.send({
      from:    FROM_EMAIL,
      to:      job.to,
      subject,
      html,
    });
    if (error) {
      logger.error("📧 Resend send failed", { error, to: job.to });
      return false;
    }
    logger.info("📧 Email sent via Resend", { to: job.to, type: job.type });
    return true;
  } catch (err) {
    logger.error("📧 Resend exception", {
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

// ─── HTML templates ───────────────────────────────────────────

function baseHtml(content: string): string {
  return `<!DOCTYPE html>
<html>
<body style="font-family:sans-serif;background:#0a0a0a;color:#fff;padding:40px;">
  <div style="max-width:600px;margin:0 auto;background:#111;border:1px solid #333;border-radius:8px;padding:40px;">
    <h1 style="color:#e63946;letter-spacing:4px;">UNDERCITY</h1>
    ${content}
    <p style="color:#666;font-size:12px;margin-top:40px;">
      © ${new Date().getFullYear()} Undercity. All rights reserved.
    </p>
  </div>
</body>
</html>`;
}

function welcomeHtml(username: string): string {
  return baseHtml(`
    <h2>Welcome, ${username}.</h2>
    <p style="color:#ccc;line-height:1.6;">
      You've entered the Undercity. Start as a nobody.<br/>
      Hustle, fight, and steal your way to the top.
    </p>
    <a href="${APP_URL}/home"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;margin-top:20px;">
      ENTER THE CITY →
    </a>
  `);
}

function securityAlertHtml(username: string, event: string, ip?: string): string {
  return baseHtml(`
    <h2 style="color:#e63946;">⚠️ Security Alert</h2>
    <p>Hello <strong>${username}</strong>,</p>
    <div style="background:#1a1a1a;border:1px solid #333;border-radius:4px;padding:20px;margin:20px 0;">
      <strong style="color:#e63946;">${event}</strong>
      ${ip ? `<br/><span style="color:#666;font-size:12px;">IP: ${ip}</span>` : ""}
    </div>
    <p style="color:#ccc;">If this wasn't you, secure your account immediately.</p>
    <a href="${APP_URL}/settings"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;">
      SECURE MY ACCOUNT →
    </a>
  `);
}

function purchaseHtml(username: string, points: number, packName: string, amountCents: number): string {
  return baseHtml(`
    <h2>✅ Purchase Confirmed</h2>
    <p>Hello <strong>${username}</strong>,</p>
    <div style="background:#1a1a1a;border:1px solid #333;border-radius:4px;padding:20px;margin:20px 0;">
      <p style="margin:0;"><strong>${packName}</strong></p>
      <p style="margin:4px 0;color:#e63946;font-size:24px;font-weight:bold;">+${points} Points</p>
      <p style="margin:0;color:#666;">$${(amountCents / 100).toFixed(2)} USD</p>
    </div>
    <a href="${APP_URL}/home"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;">
      PLAY NOW →
    </a>
  `);
}

function banNoticeHtml(username: string, reason: string, expiresAt?: string): string {
  return baseHtml(`
    <h2>⛔ Account Notice</h2>
    <p>Hello <strong>${username}</strong>,</p>
    <p style="color:#ccc;">Your account has been restricted.</p>
    <div style="background:#1a1a1a;border:1px solid #e63946;border-radius:4px;padding:20px;margin:20px 0;">
      <strong>Reason:</strong> ${reason}<br/>
      ${expiresAt
        ? `<strong>Expires:</strong> ${new Date(expiresAt).toUTCString()}`
        : "<strong>Duration:</strong> Permanent"}
    </div>
    <p style="color:#ccc;">To appeal, contact support.</p>
  `);
}

function verifyHtml(username: string, link: string): string {
  return baseHtml(`
    <h2>Verify your email</h2>
    <p>Hello <strong>${username}</strong>, click below to verify your email.</p>
    <a href="${link}"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;">
      VERIFY EMAIL →
    </a>
  `);
}

function resetHtml(username: string, link: string): string {
  return baseHtml(`
    <h2>Reset your password</h2>
    <p>Hello <strong>${username}</strong>, click below to reset your password.</p>
    <a href="${link}"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;">
      RESET PASSWORD →
    </a>
    <p style="color:#666;font-size:12px;">This link expires in 1 hour.</p>
  `);
}

function supportReplyHtml(username: string, ticketId: string, message: string): string {
  return baseHtml(`
    <h2>Support Reply — Ticket #${ticketId}</h2>
    <p>Hello <strong>${username}</strong>,</p>
    <div style="background:#1a1a1a;border:1px solid #333;border-radius:4px;padding:20px;margin:20px 0;">
      ${message}
    </div>
    <a href="${APP_URL}/support"
       style="display:inline-block;background:#e63946;color:#fff;padding:12px 32px;border-radius:4px;text-decoration:none;font-weight:bold;">
      VIEW TICKET →
    </a>
  `);
}

export async function processPaymentWebhook(job: import("../queues/index").PaymentWebhookJob): Promise<void> {
  logger.info("💳 Payment webhook received", {
    eventId:   job.paymentEventId,
    eventType: job.paymentEventType,
  });
}

export const EmailService = {
  sendWelcome:         (opts: { to: string; username: string }) =>
    sendEmail({ type: "welcome", ...opts }),
  sendSecurityAlert:   (opts: { to: string; username: string; event: string; ip?: string }) =>
    sendEmail({ type: "security_alert", ...opts }),
  sendPurchaseConfirm: (opts: { to: string; username: string; points: number; packName: string; amountCents: number }) =>
    sendEmail({ type: "purchase_confirm", ...opts }),
};
