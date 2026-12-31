import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { extractAuthToken, getAuthenticatedUser } from "@/app/utils/auth";
import {
  apiErrorResponse,
  enforceDistributedRateLimit,
  methodNotAllowed,
  parseJsonBodyWithCap,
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
import { scoreResumeDeterministically } from "@/app/utils/deterministicScorer";
import { CerebrasProvider } from "@/app/services/providers/cerebras";
import {
  extractSourceFactSet,
  stripUnresolvedPlaceholders,
} from "@/app/utils/honestyGrounding";

export const runtime = "nodejs";
export const maxDuration = 35;

const LinkedInReviewSchema = z.object({
  headline: z.string().max(400).optional().default(""),
  about: z.string().max(8000).optional().default(""),
  experienceText: z.string().max(30000).optional().default(""),
  targetRole: z.string().max(300).optional().default(""),
});

const memoryReviewCache = new Map<
  string,
  {
    headlineSuggestions: string[];
    aboutFeedback: string[];
    keywordGaps: string[];
    score: number;
  }
>();

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBodyWithCap(req, LinkedInReviewSchema);
  if (!parsed.ok) return parsed.response;

  const { headline, about, experienceText, targetRole } = parsed.data;
  const combined = `${headline}\n${about}\n${experienceText}`.trim();

  if (/linkedin\.com\/in\//i.test(combined) && combined.length < 150) {
    return apiErrorResponse({
      code: "URL_PASTE_NOT_SUPPORTED",
      message:
        "We never scrape private LinkedIn URLs. Paste your Headline, About, and Experience text directly for an instant review.",
      status: 422,
      requestId: parsed.requestId,
    });
  }

  if (combined.length < 30) {
    return apiErrorResponse({
      code: "INPUT_TOO_SHORT",
      message: "Paste your LinkedIn Headline, About summary, or Experience text (at least 30 characters).",
      status: 422,
      requestId: parsed.requestId,
    });
  }

  const token = extractAuthToken(req);
  const user = token ? await getAuthenticatedUser(token) : null;

  const rl = await enforceDistributedRateLimit({
    req,
    endpoint: "linkedin-review",
    userId: user?.id,
    maxPerMinute: 6,
    maxPerHour: 24,
    estimatedTokens: 1500,
  });
  if (!rl.allowed) return rl.response;

  let isUnlocked = false;
  if (user) {
    const accessInfo = await getAccessInfoServer(user.id);
    if (accessInfo?.hasAccess && !accessInfo.isExpired) {
      isUnlocked = true;
    } else {
      const { data: grant } = await supabaseAdmin
        .from("access_grants")
        .select("id")
        .eq("user_id", user.id)
        .gt("expires_at", new Date().toISOString())
        .eq("includes_linkedin_review", true)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();
      if (grant) isUnlocked = true;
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
    .update(JSON.stringify({ headline, about, experienceText, targetRole }), "utf8")
    .digest("hex");

  let result = memoryReviewCache.get(cacheKey) || null;
  if (!result) {
    const jdTarget = targetRole.trim()
      ? `Target Role: ${targetRole.trim()}\nRequired clarity, quantified impact, domain keywords, leadership and outcomes.`
      : "Professional clarity, searchable role skills, measurable outcomes, and verified domain tools.";
    const det = scoreResumeDeterministically({
      resumeText: combined,
      jobDescription: jdTarget,
    });

    const sourceFacts = extractSourceFactSet(combined);
    let headlineSuggestions: string[] = [];
    let aboutFeedback: string[] = [
      headline.trim().length < 25
        ? "Expand your LinkedIn headline beyond just your current job title to include 2-3 verified specialties."
        : "Your headline length gives recruiters clear searchable keywords.",
      sourceFacts.numbers.size === 0
        ? "Add measurable scope or outcomes you personally achieved (zero fabricated metrics)."
        : "Good job backing claims with specific numbers or scope from your experience.",
      "Keep first 220 characters of your About section free of buzzwords so the 'See more' fold highlights real skills.",
    ];

    const provider = new CerebrasProvider();
    if (provider.isAvailable()) {
      try {
        const prompt = `Review this pasted LinkedIn profile text strictly without inventing unverified experience. Return JSON:
{"headlineSuggestions": ["...", "..."], "aboutFeedback": ["...", "...", "..."]}
Target role: ${targetRole || "General clarity & recruiter searchability"}
Headline: ${headline}
About: ${about.slice(0, 2500)}
Experience: ${experienceText.slice(0, 2500)}`;
        const llmRes = await provider.generateContent(prompt, {
          temperature: 0,
          seed: 42,
          maxTokens: 600,
        });
        const match = (llmRes.text || "").match(/\{[\s\S]*\}/);
        if (match) {
          const parsedJson = JSON.parse(match[0]);
          if (Array.isArray(parsedJson.headlineSuggestions)) {
            headlineSuggestions = parsedJson.headlineSuggestions
              .map((h: unknown) => stripUnresolvedPlaceholders(String(h || "").trim()).cleaned)
              .filter(Boolean)
              .slice(0, 3);
          }
          if (Array.isArray(parsedJson.aboutFeedback)) {
            const cleanedFeedback = parsedJson.aboutFeedback
              .map((f: unknown) => stripUnresolvedPlaceholders(String(f || "").trim()).cleaned)
              .filter(Boolean)
              .slice(0, 4);
            if (cleanedFeedback.length > 0) aboutFeedback = cleanedFeedback;
          }
        }
      } catch (err) {
        console.warn("[linkedin/review] Deterministic fallback used:", err);
      }
    }

    if (headlineSuggestions.length === 0) {
      const roleHint = targetRole.trim() || headline.trim() || "Specialist";
      headlineSuggestions = [
        `${roleHint} | Verified Delivery & Cross-Functional Execution`,
        `${roleHint} focused on measurable customer & operational outcomes`,
      ];
    }

    result = {
      score: det?.score ?? 65,
      headlineSuggestions,
      aboutFeedback,
      keywordGaps: det?.keywordPanel.missingKeywords.slice(0, 8) || [],
    };
    memoryReviewCache.set(cacheKey, result);
  }

  if (!isUnlocked) {
    return NextResponse.json({
      isUnlocked: false,
      score: result.score,
      headlineSuggestions: result.headlineSuggestions.slice(0, 1),
      aboutFeedback: result.aboutFeedback.slice(0, 1),
      keywordGaps: result.keywordGaps.slice(0, 3),
      lockedItemsCount:
        Math.max(0, result.headlineSuggestions.length - 1) +
        Math.max(0, result.aboutFeedback.length - 1),
    });
  }

  return NextResponse.json({
    isUnlocked: true,
    ...result,
  });
}
