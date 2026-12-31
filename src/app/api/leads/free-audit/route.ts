import { NextRequest, NextResponse } from "next/server";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { sendEmail } from "@/app/services/emailService";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { getURL } from "@/app/utils/siteUrl";

export const runtime = "nodejs";
export const maxDuration = 20;

const LeadSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(320),
  source: z.string().max(64).optional().default("free-audit"),
  consent: z.literal(true, {
    message: "Please confirm you want to receive the checklist link by email.",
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

function signConfirmationToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  const payload = Buffer.from(
    JSON.stringify({ email: normalized, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
  ).toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyConfirmationToken(token: string): string | null {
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
      exp?: number;
    };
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
    endpoint: "free-audit-lead",
    maxPerMinute: 6,
    maxPerHour: 20,
    consumeGlobalBudget: false,
  });
  if (!rate.allowed) return rate.response;

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const emailHash = hashEmail(normalizedEmail);
  const emailRate = await enforceDistributedRateLimit({ req, endpoint: "free-audit-lead-email", userId: emailHash, maxPerMinute: 1, maxPerHour: 3, consumeGlobalBudget: false });
  if (!emailRate.allowed) return emailRate.response;

  try {
    await supabaseAdmin.rpc("upsert_free_audit_lead", {
      p_email_hash: emailHash,
      p_email: normalizedEmail,
      p_source: parsed.data.source || "free-audit",
      p_confirmed: false,
    });
  } catch (err) {
    console.warn("[FreeAuditLead] lead persistence warning:", err);
  }

  const baseUrl = getURL().replace(/\/$/, "");
  const token = signConfirmationToken(normalizedEmail);
  const confirmUrl = `${baseUrl}/api/leads/free-audit?confirm=${encodeURIComponent(token)}`;

  await sendEmail({
    to: normalizedEmail,
    subject: "Confirm your email for your Free ATS Resume Audit Checklist",
    html: `<p>Thanks for requesting the <strong>AI Resume Tailor 2026 ATS Checklist &amp; Audit Link</strong>.</p>
<p><a href="${confirmUrl}" style="display:inline-block;padding:10px 18px;background:#C8224A;color:#ffffff;text-decoration:none;border-radius:999px;font-weight:bold;">Confirm Email &amp; Unlock Checklist</a></p>
<p>Or jump straight back into your free audit here: <a href="${baseUrl}/#tailorResume">${baseUrl}/#tailorResume</a>.</p>
<p style="font-size:12px;color:#6b7280;">One-time checklist confirmation — zero spam, never shared.</p>`,
  }).catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      doubleOptIn: true,
      message:
        "Check your inbox to confirm your email and receive the ATS checklist + direct free audit link.",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("confirm") || "";
  const verifiedEmail = verifyConfirmationToken(token);
  const baseUrl = getURL().replace(/\/$/, "");

  if (!verifiedEmail) {
    return NextResponse.redirect(`${baseUrl}/free-audit?confirmed=invalid`);
  }

  try {
    await supabaseAdmin.rpc("upsert_free_audit_lead", {
      p_email_hash: hashEmail(verifiedEmail),
      p_email: verifiedEmail,
      p_source: "free-audit",
      p_confirmed: true,
    });
  } catch {
    // Non-fatal
  }

  return NextResponse.redirect(`${baseUrl}/free-audit?confirmed=1`);
}
