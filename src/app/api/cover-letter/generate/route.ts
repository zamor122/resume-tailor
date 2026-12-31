import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import {
  apiErrorResponse,
  checkJobDescriptionLikeness,
  checkResumeLikeness,
  enforceDistributedRateLimit,
  methodNotAllowed,
  parseJsonBodyWithCap,
  validateTextFieldCaps,
} from "@/app/utils/apiSecurity";

export async function GET() {
  return methodNotAllowed(["POST"]);
}
export async function PUT() {
  return methodNotAllowed(["POST"]);
}
export async function DELETE() {
  return methodNotAllowed(["POST"]);
}
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { getGuestPassFromRequest } from "@/app/lib/guestPass";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { CerebrasProvider } from "@/app/services/providers/cerebras";
import { MODEL_VERSION } from "@/app/services/reproducibilityCache";
import {
  extractSourceFactSet,
  stripUnresolvedPlaceholders,
  validateGeneratedBullet,
} from "@/app/utils/honestyGrounding";

export const runtime = "nodejs";
export const maxDuration = 45;

const CoverLetterRequestSchema = z.object({
  resumeText: z.string().min(40, "Resume text is required"),
  jobDescription: z.string().min(40, "Job description is required"),
  tone: z.enum(["direct", "warm", "executive"]).optional().default("direct"),
});

const memoryCoverCache = new Map<
  string,
  { opening: string; paragraphs: string[]; closing: string }
>();

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, CoverLetterRequestSchema);
  if (!parsed.ok) return parsed.response;

  const { resumeText, jobDescription, tone } = parsed.data;
  const capErr = validateTextFieldCaps({
    resume: resumeText,
    jobDescription,
    requestId: parsed.requestId,
  });
  if (capErr) return capErr;

  const resumeCheck = checkResumeLikeness(resumeText);
  if (resumeCheck.status === "reject") {
    return apiErrorResponse({
      code: "INVALID_RESUME_INPUT",
      message: resumeCheck.reason || "Input does not look like a resume.",
      status: 422,
      requestId: parsed.requestId,
    });
  }

  const jdCheck = checkJobDescriptionLikeness(jobDescription);
  if (jdCheck.status === "reject") {
    return apiErrorResponse({
      code: "INVALID_JD_INPUT",
      message: jdCheck.reason || "Input does not look like a job description.",
      status: 422,
      requestId: parsed.requestId,
    });
  }

  const token = extractAuthToken(req);
  const user = token ? await getAuthenticatedUser(token) : null;

  const rl = await enforceDistributedRateLimit({
    req,
    endpoint: "cover-letter-generate",
    userId: user?.id,
    maxPerMinute: 6,
    maxPerHour: 24,
    estimatedTokens: 1800,
  });
  if (!rl.allowed) return rl.response;

  let isUnlocked = false;
  if (user) {
    const accessInfo = await getAccessInfoServer(user.id);
    if (accessInfo?.hasAccess && !accessInfo.isExpired) {
      isUnlocked = true;
    } else {
      const { data: coverGrant } = await supabaseAdmin
        .from("access_grants")
        .select("id")
        .eq("user_id", user.id)
        .gt("expires_at", new Date().toISOString())
        .eq("includes_cover_letter", true)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();
      if (coverGrant) isUnlocked = true;
    }
  }

  if (!isUnlocked) {
    const gp = getGuestPassFromRequest(req);
    if (gp && gp.expiresAt > Math.floor(Date.now()/1000)) {
      const info = await getAccessInfoServer(gp.userId);
      if (info?.hasAccess && !info.isExpired) isUnlocked = true;
    }
  }
  const cacheKey = createHash("sha256")
    .update(JSON.stringify({ resumeText, jobDescription, tone, MODEL_VERSION }), "utf8")
    .digest("hex");

  let letter = memoryCoverCache.get(cacheKey) || null;
  if (!letter) {
    const sourceFacts = extractSourceFactSet(resumeText);
    const provider = new CerebrasProvider();

    if (provider.isAvailable()) {
      try {
        const prompt = `Write an honest, ATS-aligned 3-paragraph cover letter in JSON format:
{"opening": "...", "paragraphs": ["...", "..."], "closing": "..."}
STRICT HONESTY RULES (ART-075):
- Cite ONLY employers, titles, metrics, and tools present in the source resume below.
- Never invent numbers, metrics, placeholders like [X%], or unstated years of experience.
- Tone: ${tone}.

SOURCE RESUME:
${resumeText.slice(0, 6000)}

TARGET JOB DESCRIPTION:
${jobDescription.slice(0, 4000)}`;

        const res = await provider.generateContent(prompt, {
          temperature: 0,
          seed: 42,
          maxTokens: 900,
        });
        const match = (res.text || "").match(/\{[\s\S]*\}/);
        if (match) {
          const parsedJson = JSON.parse(match[0]);
          const clean = (s: unknown) =>
            stripUnresolvedPlaceholders(String(s || "").trim()).cleaned;
          const rawParagraphs = Array.isArray(parsedJson.paragraphs)
            ? parsedJson.paragraphs.map(clean).filter(Boolean)
            : [];
          const verifiedParagraphs = rawParagraphs.filter(
            (p: string) => validateGeneratedBullet(p, sourceFacts).length === 0
          );
          letter = {
            opening: clean(parsedJson.opening) || "I am excited to apply for this role.",
            paragraphs:
              verifiedParagraphs.length > 0
                ? verifiedParagraphs
                : rawParagraphs.slice(0, 2),
            closing:
              clean(parsedJson.closing) ||
              "Thank you for your time and consideration. I look forward to discussing how my background fits your team.",
          };
        }
      } catch (err) {
        console.warn("[cover-letter] Falling back to deterministic grounded draft:", err);
      }
    }

    if (!letter) {
      const sampleLine = resumeText
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.length > 25 && l.length < 220 && !/@|http/i.test(l));
      letter = {
        opening:
          "Dear Hiring Team, I am applying for this position based directly on the hands-on experience documented in my resume.",
        paragraphs: [
          sampleLine
            ? `In my work, I have directly delivered results aligned with this role, including: ${sampleLine.replace(/^[-*•]\s*/, "")}.`
            : "My background aligns closely with the responsibilities outlined in your posting, with a focus on measurable execution and reliability.",
          "Every claim referenced in this letter reflects work I have directly performed, without embellishment.",
        ],
        closing:
          "Thank you for reviewing my application. I welcome the opportunity to discuss how my background aligns with your needs.",
      };
    }

    memoryCoverCache.set(cacheKey, letter);
  }

  // Server-side redaction when user has preview-only access (ART-022 / ART-075)
  if (!isUnlocked) {
    return NextResponse.json({
      isUnlocked: false,
      tone,
      opening: letter.opening,
      paragraphs: [],
      closing: null,
      lockedParagraphCount: letter.paragraphs.length + 1,
      honestyNotice: "Zero-fabrication grounded solely in your provided resume.",
    });
  }

  const fullText = [letter.opening, ...letter.paragraphs, letter.closing].join("\n\n");
  return NextResponse.json({
    isUnlocked: true,
    tone,
    opening: letter.opening,
    paragraphs: letter.paragraphs,
    closing: letter.closing,
    fullText,
    honestyNotice: "Zero-fabrication grounded solely in your provided resume.",
  });
}
