import { NextRequest, NextResponse } from "next/server";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { sendEmail } from "@/app/services/emailService";
import {
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { getURL } from "@/app/utils/siteUrl";

/**
 * Lead-magnet capture for the free guide ("Beat the ATS Honestly").
 *
 * Deliberately the SAME machinery as the free-audit lead funnel
 * (src/app/api/leads/free-audit/route.ts) — no parallel list, no second
 * email path:
 * - Subscribers are stored by the same `upsert_free_audit_lead` RPC into
 *   the same `internal.free_audit_leads` table, with source="lead-magnet".
 * - Delivery uses the same shared sendEmail service (Resend/Mailgun/SMTP).
 * - Double opt-in via an HMAC-signed confirmation token, purpose-scoped so
 *   a free-audit confirmation link cannot confirm a guide subscription
 *   and vice versa.
 * - Bot/abuse controls match the existing lead route: distributed rate
 *   limits per IP and per email hash, plus double opt-in. (Turnstile is
 *   the auth-route control in this codebase; lead capture has never used
 *   it — see the free-audit route.)
 */

export const runtime = "nodejs";
export const maxDuration = 20;

export const LEAD_MAGNET_SOURCE = "lead-magnet";
const TOKEN_PURPOSE = "lead-magnet-guide";
const GUIDE_PATH = "/guides/beat-the-ats-honestly.pdf";

const LeadSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(320),
  consent: z.literal(true, {
    message: "Please confirm you want to receive the guide by email.",
  }),
});

function getSigningSecret(): string {
  const secret = (process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!secret) throw new Error("Lead signing secret not configured");
  return secret;
}

function hashEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function signGuideConfirmationToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  const payload = Buffer.from(
    JSON.stringify({
      email: normalized,
      purpose: TOKEN_PURPOSE,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
  ).toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyGuideConfirmationToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: string;
      purpose?: string;
      exp?: number;
    };
    if (parsed.purpose !== TOKEN_PURPOSE) return null;
    if (!parsed.email || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, LeadSchema, { maxBytes: 8 * 1024 });
  if (!parsed.ok) return parsed.response;

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "lead-magnet",
    maxPerMinute: 6,
    maxPerHour: 20,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const emailHash = hashEmail(normalizedEmail);
  const emailRate = await enforceDistributedRateLimit({
    req,
    endpoint: "lead-magnet-email",
    userId: emailHash,
    maxPerMinute: 1,
    maxPerHour: 3,
    consumeGlobalBudget: false,
  });
  if (!emailRate.allowed) return emailRate.response;

  try {
    await supabaseAdmin.rpc("upsert_free_audit_lead", {
      p_email_hash: emailHash,
      p_email: normalizedEmail,
      p_source: LEAD_MAGNET_SOURCE,
      p_confirmed: false,
    });
  } catch (err) {
    console.warn("[LeadMagnet] lead persistence warning:", err);
  }

  const baseUrl = getURL().replace(/\/$/, "");
  const token = signGuideConfirmationToken(normalizedEmail);
  const confirmUrl = `${baseUrl}/api/leads/guide?confirm=${encodeURIComponent(token)}`;
  const guideUrl = `${baseUrl}${GUIDE_PATH}`;

  await sendEmail({
    to: normalizedEmail,
    subject: "Confirm your email to get “Beat the ATS Honestly” (free guide)",
    html: `<p>Thanks for requesting <strong>Beat the ATS Honestly</strong> — our free guide to raising your ATS match score without fabricating a single claim.</p>
<p><a href="${confirmUrl}" style="display:inline-block;padding:10px 18px;background:#C8224A;color:#ffffff;text-decoration:none;border-radius:999px;font-weight:bold;">Confirm Email &amp; Get the Guide</a></p>
<p>Confirming unlocks the PDF download and adds you to our occasional resume-tips email list — the same honest, no-stuffing advice as the guide. We never sell or share your email.</p>
<p style="font-size:12px;color:#6b7280;">If the button does not work, copy this link: ${confirmUrl}<br/>Direct link after confirming: ${guideUrl}</p>`,
    text: `Thanks for requesting "Beat the ATS Honestly", our free guide to raising your ATS match score without fabricating a single claim.\n\nConfirm your email to unlock the PDF download:\n${confirmUrl}\n\nConfirming also adds you to our occasional resume-tips email list. We never sell or share your email.`,
  }).catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      doubleOptIn: true,
      message:
        "Check your inbox to confirm your email — your download of “Beat the ATS Honestly” unlocks right after.",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("confirm") || "";
  const verifiedEmail = verifyGuideConfirmationToken(token);
  const baseUrl = getURL().replace(/\/$/, "");

  if (!verifiedEmail) {
    return NextResponse.redirect(`${baseUrl}/free-guide?confirmed=invalid`);
  }

  try {
    await supabaseAdmin.rpc("upsert_free_audit_lead", {
      p_email_hash: hashEmail(verifiedEmail),
      p_email: verifiedEmail,
      p_source: LEAD_MAGNET_SOURCE,
      p_confirmed: true,
    });
  } catch {
    // Non-fatal
  }

  return NextResponse.redirect(`${baseUrl}/free-guide?confirmed=1`);
}
