import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  apiErrorResponse,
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
import {
  RUBRIC_VERSION,
  scoreResumeDeterministically,
} from "@/app/utils/deterministicScorer";

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 20;

const ScoreRequestSchema = z.object({
  resumeText: z.string().min(20, "Resume text is required"),
  jobDescription: z.string().min(20, "Job description is required"),
});

/**
 * Deterministic Change Studio live score & keyword recalculation endpoint (ART-044 / ART-042 / ART-041).
 * Same inputs + rubric version always yield identical score and keyword matches.
 */
export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, ScoreRequestSchema);
  if (!parsed.ok) return parsed.response;

  const { resumeText, jobDescription } = parsed.data;
  const capErr = validateTextFieldCaps({
    resume: resumeText,
    jobDescription,
    requestId: parsed.requestId,
  });
  if (capErr) return capErr;

  const breakdown = scoreResumeDeterministically({ resumeText, jobDescription });
  if (!breakdown) {
    return apiErrorResponse({
      code: "SCORE_FAILED",
      message: "Unable to score resume against job description.",
      status: 500,
      requestId: parsed.requestId,
    });
  }

  return NextResponse.json({
    score: breakdown.score,
    rubricVersion: RUBRIC_VERSION,
    ...(breakdown.keywordStuffingDetected
      ? {
          keywordStuffingDetected: true,
          stuffedKeywordWarning: breakdown.stuffedKeywordWarning,
        }
      : {}),
    breakdown: {
      keywordScore: breakdown.keywordScore,
      evidenceScore: breakdown.evidenceScore,
      structureScore: breakdown.structureScore,
      cleanlinessScore: breakdown.cleanlinessScore,
    },
    keywordGap: {
      foundInResume: breakdown.keywordPanel.foundInResume,
      missingKeywords: breakdown.keywordPanel.missingKeywords,
      totalKeywords: breakdown.keywordPanel.totalKeywords,
      matchedCount: breakdown.keywordPanel.matchedCount,
      matchPercent: breakdown.keywordPanel.matchPercent,
    },
  });
}
