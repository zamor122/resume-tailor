import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  analyzeResumeForFutureproof,
  VALID_FUTUREPROOF_INDUSTRIES,
} from "@/app/services/futureproofAgent";
import type { IndustryCategory } from "@/app/config/domainTaxonomy";
import {
  apiErrorResponse,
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

export const runtime = "nodejs";
export const maxDuration = 45;

const AnalyzeFutureproofSchema = z.object({
  resumeText: z.string().min(1, "Resume text is required."),
  comfortLevel: z.enum(["everyday", "automator"]).optional().default("everyday"),
  industryOverride: z.string().max(64).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, AnalyzeFutureproofSchema);
  if (!parsed.ok) return parsed.response;

  const { resumeText: rawResume, comfortLevel, industryOverride } = parsed.data;
  const resumeText = rawResume.trim();

  if (resumeText.length < 80) {
    return apiErrorResponse({
      code: "INSUFFICIENT_INPUT",
      message:
        "Please paste or upload your resume (at least 80 characters) so we can match industry-standard AI tools to your real work history.",
      status: 400,
      fields: { resumeText: "Minimum 80 characters required." },
      requestId: parsed.requestId,
    });
  }

  const capError = validateTextFieldCaps({ resume: resumeText, requestId: parsed.requestId });
  if (capError) return capError;

  const likeness = checkResumeLikeness(resumeText);
  if (likeness.status === "reject") {
    return apiErrorResponse({
      code: "NON_RESUME_INPUT",
      message: likeness.reason || "That does not look like a resume.",
      status: 422,
      fields: { resumeText: likeness.reason || "Paste your resume text." },
      requestId: parsed.requestId,
    });
  }

  if (
    industryOverride &&
    !VALID_FUTUREPROOF_INDUSTRIES.has(industryOverride as IndustryCategory)
  ) {
    return apiErrorResponse({
      code: "INVALID_INDUSTRY",
      message: `Unknown industry override '${industryOverride}'.`,
      status: 400,
      fields: { industryOverride: `Unsupported industry '${industryOverride}'.` },
      requestId: parsed.requestId,
    });
  }

  const rate = await enforceDistributedRateLimit({
    req,
    endpoint: "futureproof-analyze",
    maxPerMinute: 20,
    maxPerHour: 100,
    estimatedTokens: 900,
  });
  if (!rate.allowed) return rate.response;

  try {
    const payload = await analyzeResumeForFutureproof({
      resumeText,
      comfortLevel,
      industryOverride: industryOverride as IndustryCategory | undefined,
    });

    // ART-067: accented names/text must never mojibake — declare UTF-8
    return NextResponse.json(payload, {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (error) {
    console.error("[futureproof/analyze] Error:", error);
    return apiErrorResponse({
      code: "ANALYZE_FAILED",
      message: "Failed to analyze resume for AI experience. Please try again.",
      status: 500,
      requestId: parsed.requestId,
    });
  }
}
